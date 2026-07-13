import { prisma } from "../../src/services/prisma.service";
import type { LeavePolicy, Prisma } from "@prisma/client";
import {
  computeBalanceEntitlement,
  computeCarryForwardAmount,
  getInitialBalanceForPolicy,
  resolveSyncedAllocation,
} from "./leave-accrual.engine";
import type { AccrualPolicyInput, LeaveBalanceView } from "./leave-accrual.types";

type TxClient = Prisma.TransactionClient;

function toPolicyInput(policy: LeavePolicy): AccrualPolicyInput {
  return {
    isAccrued: policy.isAccrued,
    accrualPerMonth: Number(policy.accrualPerMonth || 0),
    maxDaysPerYear: Number(policy.maxDaysPerYear || 0),
    carryForwardPercent: Number(policy.carryForwardPercent || 0),
  };
}

export class LeaveAccrualService {
  async computeCarryForward(
    tenantId: string,
    employeeId: string,
    leavePolicyId: string,
    year: number,
    policy: AccrualPolicyInput,
  ): Promise<{ carriedOver: number; forfeited: number }> {
    if (year <= 1970 || policy.carryForwardPercent <= 0) {
      return { carriedOver: 0, forfeited: 0 };
    }

    const previous = await prisma.leaveBalance.findUnique({
      where: {
        employeeId_leavePolicyId_year: {
          employeeId,
          leavePolicyId,
          year: year - 1,
        },
      },
    });

    if (!previous) {
      return { carriedOver: 0, forfeited: 0 };
    }

    return computeCarryForwardAmount(
      Number(previous.available || 0),
      policy.carryForwardPercent,
      policy.maxDaysPerYear,
    );
  }

  async syncPolicyBalance(
    tenantId: string,
    employeeId: string,
    policy: LeavePolicy,
    year: number,
    employeeName: string,
    asOf: Date = new Date(),
    tx?: TxClient,
  ): Promise<LeaveBalanceView> {
    const db = tx ?? prisma;
    const policyInput = toPolicyInput(policy);

    const employee = await db.employee.findFirst({
      where: { id: employeeId, tenantId, deletedAt: null },
      select: { hireDate: true, inactiveAt: true },
    });

    const carry = await this.computeCarryForward(
      tenantId,
      employeeId,
      policy.id,
      year,
      policyInput,
    );

    const computation = computeBalanceEntitlement(
      policyInput,
      {
        hireDate: employee?.hireDate ?? null,
        inactiveAt: employee?.inactiveAt ?? null,
      },
      year,
      carry.carriedOver,
      asOf,
    );

    const existing = await db.leaveBalance.findUnique({
      where: {
        employeeId_leavePolicyId_year: {
          employeeId,
          leavePolicyId: policy.id,
          year,
        },
      },
    });

    let balance = existing;
    if (!balance) {
      const initial = getInitialBalanceForPolicy(policyInput);
      balance = await db.leaveBalance.create({
        data: {
          tenantId,
          employeeId,
          leavePolicyId: policy.id,
          year,
          totalAllocated: initial.totalAllocated,
          used: initial.used,
          available: initial.available,
        },
      });
    }

    const synced = resolveSyncedAllocation({
      policy: policyInput,
      computation,
      currentAllocated: Number(balance.totalAllocated),
      used: Number(balance.used),
    });

    if (
      synced.totalAllocated !== Number(balance.totalAllocated) ||
      synced.available !== Number(balance.available)
    ) {
      balance = await db.leaveBalance.update({
        where: { id: balance.id },
        data: {
          totalAllocated: synced.totalAllocated,
          available: synced.available,
        },
      });
    }

    return {
      id: balance.id,
      entitlement: synced.totalAllocated,
      policyId: policy.id,
      policyName: policy.name,
      remaining: Number(balance.available),
      used: Number(balance.used),
      year,
      employeeId,
      employeeName,
      accrued: computation.totalAccrued,
      frontLoaded: computation.frontLoaded,
      carriedOver: computation.carriedOver,
      adjustment: synced.adjustment,
      forfeited: carry.forfeited,
    };
  }

  async syncEmployeeYearBalances(
    tenantId: string,
    employeeId: string,
    year: number,
    employeeName: string,
    asOf: Date = new Date(),
  ): Promise<LeaveBalanceView[]> {
    const policies = await prisma.leavePolicy.findMany({
      where: { tenantId, isActive: true },
    });

    return Promise.all(
      policies.map((policy) =>
        this.syncPolicyBalance(tenantId, employeeId, policy, year, employeeName, asOf),
      ),
    );
  }

  async syncTenantAccruals(
    tenantId: string,
    year: number = new Date().getFullYear(),
    asOf: Date = new Date(),
  ): Promise<{ employeesProcessed: number; balancesSynced: number }> {
    const employees = await prisma.employee.findMany({
      where: { tenantId, status: "active", deletedAt: null },
      select: { id: true, firstName: true, lastName: true },
    });

    let balancesSynced = 0;
    for (const employee of employees) {
      const balances = await this.syncEmployeeYearBalances(
        tenantId,
        employee.id,
        year,
        `${employee.firstName} ${employee.lastName}`,
        asOf,
      );
      balancesSynced += balances.length;
    }

    return { employeesProcessed: employees.length, balancesSynced };
  }

  async syncAllTenants(
    year: number = new Date().getFullYear(),
    asOf: Date = new Date(),
  ): Promise<{ tenantsProcessed: number; balancesSynced: number }> {
    const tenants = await prisma.tenant.findMany({
      select: { id: true },
    });

    let balancesSynced = 0;
    for (const tenant of tenants) {
      const result = await this.syncTenantAccruals(tenant.id, year, asOf);
      balancesSynced += result.balancesSynced;
    }

    return { tenantsProcessed: tenants.length, balancesSynced };
  }

  getInitialBalanceForPolicy(policy: LeavePolicy) {
    return getInitialBalanceForPolicy(toPolicyInput(policy));
  }
}

export const leaveAccrualService = new LeaveAccrualService();
