import type { Document as PrismaDocument } from "@prisma/client";
import { prisma } from "../../src/services/prisma.service";
import logger from "../../src/common/logger";
import {
  buildStorageKey,
  getStorageService,
  type StorageService,
} from "../../src/services/storage";
import {
  assertCanDeleteDocument,
  assertCanUploadDocument,
  assertCanViewDocument,
  assertDocumentReadable,
} from "./document.authz";
import {
  DocumentError,
  documentEntityNotFoundError,
  documentNotFoundError,
} from "./document.errors";
import type {
  DocumentAccessContext,
  DocumentDownloadResult,
  DocumentDto,
  DocumentEntityType,
  DocumentUploadInput,
} from "./document.types";
import { STORAGE_NAMESPACE_BY_ENTITY } from "./document.types";
import {
  assertDocumentEntityType,
  assertDocumentFile,
  assertDocumentTypeForEntity,
  assertEntityId,
} from "./document.validation";

function mapDocument(row: PrismaDocument): DocumentDto {
  return {
    id: row.id,
    tenantId: row.tenantId,
    entityType: row.entityType as DocumentEntityType,
    entityId: row.entityId,
    documentType: row.documentType,
    originalFileName: row.originalFileName,
    storageKey: row.storageKey,
    mimeType: row.mimeType,
    fileSize: row.fileSize,
    uploadedBy: row.uploadedBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function resolveDefaultSignedUrlExpiresIn(): number {
  const parsed = Number.parseInt(process.env.STORAGE_SIGNED_URL_EXPIRES_IN || "300", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 300;
}

/**
 * Reusable document metadata + object-storage orchestration.
 */
export class DocumentService {
  constructor(private readonly storage?: StorageService) {}

  private getStorage(): StorageService {
    return this.storage ?? getStorageService();
  }

  /**
   * Upload a file to R2 and persist Document metadata.
   */
  async upload(input: DocumentUploadInput): Promise<DocumentDto> {
    const entityType = assertDocumentEntityType(input.entityType);
    const entityId = assertEntityId(input.entityId);
    const documentType = assertDocumentTypeForEntity(entityType, input.documentType);
    const file = assertDocumentFile(input.file, documentType);

    if (input.actor.tenantId !== input.tenantId) {
      throw documentNotFoundError();
    }

    assertCanUploadDocument(input.actor, entityType, entityId);
    await this.assertEmployeeEntityExists(input.tenantId, entityId);

    const storageKey = buildStorageKey({
      namespace: STORAGE_NAMESPACE_BY_ENTITY[entityType],
      segments:
        entityType === "EMPLOYEE"
          ? [entityId, "documents", documentType]
          : [entityId, documentType],
      originalFileName: file.originalFileName,
    });

    const storage = this.getStorage();

    try {
      await storage.upload({
        key: storageKey,
        body: file.buffer,
        contentType: file.mimeType,
        metadata: {
          originalFileName: file.originalFileName,
          tenantId: input.tenantId,
          entityType,
          entityId,
          documentType,
        },
      });
    } catch (error) {
      logger.error("document.upload.storage_failed", {
        tenantId: input.tenantId,
        entityType,
        entityId,
        documentType,
        storageKey,
        message: error instanceof Error ? error.message : "unknown",
      });
      throw new DocumentError(
        "Failed to upload document to storage",
        502,
        "DOCUMENT_UPLOAD_FAILED",
        { storageKey },
      );
    }

    try {
      const created = await prisma.document.create({
        data: {
          tenantId: input.tenantId,
          entityType,
          entityId,
          documentType,
          originalFileName: file.originalFileName,
          storageKey,
          mimeType: file.mimeType,
          fileSize: file.size,
          uploadedBy: input.actor.userId,
        },
      });

      logger.info("document.upload.success", {
        documentId: created.id,
        tenantId: input.tenantId,
        entityType,
        entityId,
        documentType,
        storageKey,
      });

      return mapDocument(created);
    } catch (error) {
      logger.error("document.upload.db_failed_after_storage", {
        tenantId: input.tenantId,
        storageKey,
        message: error instanceof Error ? error.message : "unknown",
      });

      try {
        await storage.delete(storageKey);
      } catch (cleanupError) {
        logger.error("document.upload.storage_cleanup_failed", {
          storageKey,
          message:
            cleanupError instanceof Error ? cleanupError.message : "unknown",
        });
      }

      throw new DocumentError(
        "Failed to save document metadata",
        500,
        "DOCUMENT_UPLOAD_FAILED",
        { storageKey },
      );
    }
  }

  async getById(
    tenantId: string,
    documentId: string,
    actor: DocumentAccessContext,
  ): Promise<DocumentDto> {
    const document = await prisma.document.findFirst({
      where: { id: documentId, tenantId },
    });
    assertDocumentReadable(actor, document);
    return mapDocument(document);
  }

  async listByEntity(
    tenantId: string,
    entityType: DocumentEntityType,
    entityId: string,
    actor: DocumentAccessContext,
  ): Promise<DocumentDto[]> {
    const normalizedType = assertDocumentEntityType(entityType);
    const normalizedEntityId = assertEntityId(entityId);
    assertCanViewDocument(actor, normalizedType, normalizedEntityId);

    const rows = await prisma.document.findMany({
      where: {
        tenantId,
        entityType: normalizedType,
        entityId: normalizedEntityId,
      },
      orderBy: { createdAt: "desc" },
    });

    return rows.map(mapDocument);
  }

  /**
   * Authorization runs before any signed URL is generated.
   */
  async getDownloadUrl(
    tenantId: string,
    documentId: string,
    actor: DocumentAccessContext,
    options?: { expiresInSeconds?: number },
  ): Promise<DocumentDownloadResult> {
    const document = await prisma.document.findFirst({
      where: { id: documentId, tenantId },
    });
    assertDocumentReadable(actor, document);

    const expiresInSeconds = options?.expiresInSeconds;
    const url = await this.getStorage().getSignedDownloadUrl(document.storageKey, {
      expiresInSeconds,
    });

    logger.info("document.download_url.success", {
      documentId: document.id,
      tenantId,
      storageKey: document.storageKey,
      expiresInSeconds: expiresInSeconds ?? null,
    });

    return {
      document: mapDocument(document),
      url,
      expiresInSeconds: expiresInSeconds ?? resolveDefaultSignedUrlExpiresIn(),
    };
  }

  async delete(
    tenantId: string,
    documentId: string,
    actor: DocumentAccessContext,
  ): Promise<void> {
    const document = await prisma.document.findFirst({
      where: { id: documentId, tenantId },
    });

    if (!document || document.tenantId !== tenantId) {
      throw documentNotFoundError();
    }

    assertCanDeleteDocument(
      actor,
      document.entityType as DocumentEntityType,
      document.entityId,
    );

    const storage = this.getStorage();

    try {
      await storage.delete(document.storageKey);
    } catch (error) {
      logger.error("document.delete.storage_failed", {
        documentId: document.id,
        tenantId,
        storageKey: document.storageKey,
        message: error instanceof Error ? error.message : "unknown",
      });
      throw new DocumentError(
        "Failed to delete document from storage",
        502,
        "DOCUMENT_DELETE_FAILED",
        { documentId: document.id, storageKey: document.storageKey },
      );
    }

    try {
      await prisma.document.delete({
        where: { id: document.id },
      });

      logger.info("document.delete.success", {
        documentId: document.id,
        tenantId,
        storageKey: document.storageKey,
      });
    } catch (error) {
      logger.error("document.delete.db_failed_after_storage", {
        documentId: document.id,
        tenantId,
        storageKey: document.storageKey,
        message: error instanceof Error ? error.message : "unknown",
      });
      throw new DocumentError(
        "Document was removed from storage but metadata deletion failed",
        500,
        "DOCUMENT_DELETE_FAILED",
        { documentId: document.id, storageKey: document.storageKey },
      );
    }
  }

  private async assertEmployeeEntityExists(
    tenantId: string,
    employeeId: string,
  ): Promise<void> {
    const employee = await prisma.employee.findFirst({
      where: { id: employeeId, tenantId },
      select: { id: true },
    });
    if (!employee) {
      throw documentEntityNotFoundError("Employee not found");
    }
  }
}

export const documentService = new DocumentService();
