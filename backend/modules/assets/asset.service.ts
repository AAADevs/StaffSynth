import { AssetAssignmentStatus, AssetStatus, Prisma } from "@prisma/client";
import { prisma } from "../../src/services/prisma.service";

export type AssetAllocationInput = {
  assetId?: string;
  name?: string;
  category?: string;
  serialNumber?: string;
  brand?: string;
  model?: string;
  condition?: string;
  notes?: string;
};

function emptyToNull(value: unknown): string | null {
  if (value == null) return null;
  const trimmed = String(value).trim();
  return trimmed ? trimmed : null;
}

const assetInclude = {
  assignments: {
    where: { status: AssetAssignmentStatus.ACTIVE },
    take: 1,
    include: {
      employee: {
        select: { id: true, firstName: true, lastName: true, employeeId: true },
      },
    },
  },
} as const;

export function mapAsset(
  asset: Prisma.AssetGetPayload<{ include: typeof assetInclude }>,
) {
  const active = asset.assignments[0];
  return {
    id: asset.id,
    name: asset.name,
    category: asset.category,
    serialNumber: asset.serialNumber,
    brand: asset.brand,
    model: asset.model,
    status: asset.status,
    notes: asset.notes,
    assignedTo: active
      ? {
          id: active.employee.id,
          employeeId: active.employee.employeeId,
          name: `${active.employee.firstName} ${active.employee.lastName}`.trim(),
        }
      : null,
    createdAt: asset.createdAt,
    updatedAt: asset.updatedAt,
  };
}

export function mapAssignment(
  assignment: Prisma.AssetAssignmentGetPayload<{
    include: {
      asset: true;
      employee: {
        select: { id: true; firstName: true; lastName: true; employeeId: true };
      };
    };
  }>,
) {
  return {
    id: assignment.id,
    assetId: assignment.assetId,
    employeeId: assignment.employeeId,
    status: assignment.status,
    condition: assignment.condition,
    notes: assignment.notes,
    assignedAt: assignment.assignedAt,
    returnedAt: assignment.returnedAt,
    asset: {
      id: assignment.asset.id,
      name: assignment.asset.name,
      category: assignment.asset.category,
      serialNumber: assignment.asset.serialNumber,
      brand: assignment.asset.brand,
      model: assignment.asset.model,
      status: assignment.asset.status,
    },
    employee: {
      id: assignment.employee.id,
      employeeId: assignment.employee.employeeId,
      name: `${assignment.employee.firstName} ${assignment.employee.lastName}`.trim(),
    },
  };
}

export type AssetHandoverInput = {
  assignmentId: string;
  /** RETURNED = back to inventory; LOST = written off; PENDING = still outstanding */
  disposition: "RETURNED" | "LOST" | "PENDING";
  condition?: string;
  notes?: string;
};

export class AssetService {
  async list(tenantId: string, filters?: { status?: string; category?: string }) {
    const where: Prisma.AssetWhereInput = {
      tenantId,
      archivedAt: null,
    };

    if (filters?.status) {
      where.status = filters.status.toUpperCase() as AssetStatus;
    }
    if (filters?.category) {
      where.category = filters.category;
    }

    const assets = await prisma.asset.findMany({
      where,
      include: assetInclude,
      orderBy: [{ category: "asc" }, { name: "asc" }],
    });

    return assets.map(mapAsset);
  }

  async create(
    tenantId: string,
    data: {
      name: string;
      category: string;
      serialNumber?: string;
      brand?: string;
      model?: string;
      notes?: string;
    },
  ) {
    const serialNumber = emptyToNull(data.serialNumber);

    if (serialNumber) {
      const existing = await prisma.asset.findFirst({
        where: { tenantId, serialNumber, archivedAt: null },
      });
      if (existing) {
        throw new Error("An asset with this serial number already exists.");
      }
    }

    const asset = await prisma.asset.create({
      data: {
        tenantId,
        name: data.name.trim(),
        category: data.category.trim(),
        serialNumber,
        brand: emptyToNull(data.brand),
        model: emptyToNull(data.model),
        notes: emptyToNull(data.notes),
        status: AssetStatus.AVAILABLE,
      },
      include: assetInclude,
    });

    return mapAsset(asset);
  }

  async listEmployeeAssignments(tenantId: string, employeeId: string) {
    const assignments = await prisma.assetAssignment.findMany({
      where: { tenantId, employeeId, status: AssetAssignmentStatus.ACTIVE },
      include: {
        asset: true,
        employee: {
          select: { id: true, firstName: true, lastName: true, employeeId: true },
        },
      },
      orderBy: { assignedAt: "desc" },
    });

    return assignments.map(mapAssignment);
  }

  /**
   * Assign assets during employee create/update.
   * - Existing assetId: assign if available (or already assigned to this employee)
   * - No assetId: create a new catalog asset and assign it
   * - On replace=true: return any active assignments not present in the incoming list
   */
  async syncEmployeeAllocations(
    tenantId: string,
    employeeId: string,
    allocations: AssetAllocationInput[],
    options?: { replace?: boolean; assignedBy?: string },
  ) {
    const replace = options?.replace === true;
    const assignedBy = emptyToNull(options?.assignedBy);

    const keptAssetIds = new Set<string>();

    for (const item of allocations) {
      const condition = emptyToNull(item.condition);
      const notes = emptyToNull(item.notes);
      let assetId = emptyToNull(item.assetId);

      if (assetId) {
        const asset = await prisma.asset.findFirst({
          where: { id: assetId, tenantId, archivedAt: null },
          include: {
            assignments: {
              where: { status: AssetAssignmentStatus.ACTIVE },
              take: 1,
            },
          },
        });

        if (!asset) {
          throw new Error(`Asset not found: ${assetId}`);
        }

        const active = asset.assignments[0];
        if (active && active.employeeId !== employeeId) {
          throw new Error(
            `Asset "${asset.name}" is already assigned to another employee.`,
          );
        }

        if (active && active.employeeId === employeeId) {
          await prisma.assetAssignment.update({
            where: { id: active.id },
            data: { condition, notes },
          });
          keptAssetIds.add(asset.id);
          continue;
        }

        await prisma.$transaction([
          prisma.assetAssignment.create({
            data: {
              tenantId,
              assetId: asset.id,
              employeeId,
              status: AssetAssignmentStatus.ACTIVE,
              condition,
              notes,
              assignedBy,
            },
          }),
          prisma.asset.update({
            where: { id: asset.id },
            data: { status: AssetStatus.ASSIGNED },
          }),
        ]);
        keptAssetIds.add(asset.id);
        continue;
      }

      const name = emptyToNull(item.name);
      const category = emptyToNull(item.category);
      if (!name || !category) {
        throw new Error("New assets require a name and category.");
      }

      const serialNumber = emptyToNull(item.serialNumber);
      if (serialNumber) {
        const existing = await prisma.asset.findFirst({
          where: { tenantId, serialNumber, archivedAt: null },
        });
        if (existing) {
          throw new Error(
            `An asset with serial number "${serialNumber}" already exists.`,
          );
        }
      }

      const created = await prisma.asset.create({
        data: {
          tenantId,
          name,
          category,
          serialNumber,
          brand: emptyToNull(item.brand),
          model: emptyToNull(item.model),
          status: AssetStatus.ASSIGNED,
        },
      });

      await prisma.assetAssignment.create({
        data: {
          tenantId,
          assetId: created.id,
          employeeId,
          status: AssetAssignmentStatus.ACTIVE,
          condition,
          notes,
          assignedBy,
        },
      });
      keptAssetIds.add(created.id);
    }

    if (replace) {
      const activeAssignments = await prisma.assetAssignment.findMany({
        where: {
          tenantId,
          employeeId,
          status: AssetAssignmentStatus.ACTIVE,
        },
      });

      for (const assignment of activeAssignments) {
        if (keptAssetIds.has(assignment.assetId)) continue;

        await prisma.$transaction([
          prisma.assetAssignment.update({
            where: { id: assignment.id },
            data: {
              status: AssetAssignmentStatus.RETURNED,
              returnedAt: new Date(),
            },
          }),
          prisma.asset.update({
            where: { id: assignment.assetId },
            data: { status: AssetStatus.AVAILABLE },
          }),
        ]);
      }
    }

    return this.listEmployeeAssignments(tenantId, employeeId);
  }

  /**
   * Exit / offboarding asset handover (AHR).
   * RETURNED → assignment closed, asset AVAILABLE
   * LOST → assignment closed, asset LOST
   * PENDING → left assigned (outstanding)
   */
  async processEmployeeHandovers(
    tenantId: string,
    employeeId: string,
    handovers: AssetHandoverInput[],
    db: Prisma.TransactionClient | typeof prisma = prisma,
  ) {
    if (!handovers.length) return [];

    const results = [];

    for (const item of handovers) {
      const disposition = String(item.disposition || "PENDING").toUpperCase();
      if (!["RETURNED", "LOST", "PENDING"].includes(disposition)) {
        throw new Error(`Invalid asset handover disposition: ${item.disposition}`);
      }

      if (disposition === "PENDING") continue;

      const assignment = await db.assetAssignment.findFirst({
        where: {
          id: item.assignmentId,
          tenantId,
          employeeId,
          status: AssetAssignmentStatus.ACTIVE,
        },
        include: { asset: true },
      });

      if (!assignment) {
        throw new Error(`Active asset assignment not found: ${item.assignmentId}`);
      }

      const condition = emptyToNull(item.condition) ?? assignment.condition;
      const notes = emptyToNull(item.notes) ?? assignment.notes;
      const assetStatus =
        disposition === "LOST" ? AssetStatus.LOST : AssetStatus.AVAILABLE;

      await db.assetAssignment.update({
        where: { id: assignment.id },
        data: {
          status: AssetAssignmentStatus.RETURNED,
          returnedAt: new Date(),
          condition,
          notes,
        },
      });

      await db.asset.update({
        where: { id: assignment.assetId },
        data: { status: assetStatus },
      });

      results.push({
        assignmentId: assignment.id,
        assetId: assignment.assetId,
        disposition,
        assetName: assignment.asset.name,
      });
    }

    return results;
  }
}

export const assetService = new AssetService();
