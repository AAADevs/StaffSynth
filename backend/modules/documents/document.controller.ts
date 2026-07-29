import { NextFunction, Response } from "express";
import { documentService } from "./document.service";
import { documentForbiddenError, documentValidationError } from "./document.errors";
import type { DocumentEntityType } from "./document.types";
import type { DocumentAuthRequest } from "./document.middleware";

function requireDocumentActor(req: DocumentAuthRequest) {
  if (!req.documentActor) {
    throw documentForbiddenError("Document access context is missing");
  }
  return req.documentActor;
}

function pickUploadedFile(req: DocumentAuthRequest): Express.Multer.File | undefined {
  return req.file;
}

async function uploadForEntity(
  req: DocumentAuthRequest,
  entityType: DocumentEntityType,
  entityId: string,
) {
  const file = pickUploadedFile(req);
  if (!file) {
    throw documentValidationError(
      'File is required. Upload multipart field "file" (PDF or image).',
    );
  }

  return documentService.upload({
    tenantId: req.tenantId!,
    actor: requireDocumentActor(req),
    entityType,
    entityId,
    documentType: req.body.documentType,
    file: {
      buffer: file.buffer,
      originalFileName: file.originalname,
      mimeType: file.mimetype,
      size: file.size,
    },
  });
}

export class DocumentController {
  async upload(req: DocumentAuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId!;
      const actor = requireDocumentActor(req);
      const file = pickUploadedFile(req);

      if (!file) {
        throw documentValidationError(
          'File is required. Upload multipart field "file" (PDF or image).',
        );
      }

      const document = await documentService.upload({
        tenantId,
        actor,
        entityType: req.body.entityType as DocumentEntityType,
        entityId: req.body.entityId,
        documentType: req.body.documentType,
        file: {
          buffer: file.buffer,
          originalFileName: file.originalname,
          mimeType: file.mimetype,
          size: file.size,
        },
      });

      res.status(201).json(document);
    } catch (error) {
      next(error);
    }
  }

  async getById(req: DocumentAuthRequest, res: Response, next: NextFunction) {
    try {
      const actor = requireDocumentActor(req);
      const document = await documentService.getById(
        req.tenantId!,
        req.params.id as string,
        actor,
      );
      res.json(document);
    } catch (error) {
      next(error);
    }
  }

  async download(req: DocumentAuthRequest, res: Response, next: NextFunction) {
    try {
      const actor = requireDocumentActor(req);
      const result = await documentService.getDownloadUrl(
        req.tenantId!,
        req.params.id as string,
        actor,
      );
      res.json({
        url: result.url,
        expiresInSeconds: result.expiresInSeconds,
        document: result.document,
      });
    } catch (error) {
      next(error);
    }
  }

  async delete(req: DocumentAuthRequest, res: Response, next: NextFunction) {
    try {
      const actor = requireDocumentActor(req);
      await documentService.delete(req.tenantId!, req.params.id as string, actor);
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  }

  // --- PHASE 6: Employee documents ---

  async listEmployeeDocuments(req: DocumentAuthRequest, res: Response, next: NextFunction) {
    try {
      const documents = await documentService.listByEntity(
        req.tenantId!,
        "EMPLOYEE",
        req.params.employeeId as string,
        requireDocumentActor(req),
      );
      res.json(documents);
    } catch (error) {
      next(error);
    }
  }

  async uploadEmployeeDocument(req: DocumentAuthRequest, res: Response, next: NextFunction) {
    try {
      const document = await uploadForEntity(
        req,
        "EMPLOYEE",
        req.params.employeeId as string,
      );
      res.status(201).json(document);
    } catch (error) {
      next(error);
    }
  }

  // --- PHASE 7: Onboarding documents (entityId = Employee.id) ---

  async listOnboardingDocuments(req: DocumentAuthRequest, res: Response, next: NextFunction) {
    try {
      const documents = await documentService.listByEntity(
        req.tenantId!,
        "ONBOARDING",
        req.params.employeeId as string,
        requireDocumentActor(req),
      );
      res.json(documents);
    } catch (error) {
      next(error);
    }
  }

  async uploadOnboardingDocument(req: DocumentAuthRequest, res: Response, next: NextFunction) {
    try {
      const document = await uploadForEntity(
        req,
        "ONBOARDING",
        req.params.employeeId as string,
      );
      res.status(201).json(document);
    } catch (error) {
      next(error);
    }
  }

  // --- PHASE 8: Payroll documents ---

  async listPayrollDocuments(req: DocumentAuthRequest, res: Response, next: NextFunction) {
    try {
      const documents = await documentService.listByEntity(
        req.tenantId!,
        "PAYROLL",
        req.params.employeeId as string,
        requireDocumentActor(req),
      );
      res.json(documents);
    } catch (error) {
      next(error);
    }
  }

  async uploadPayrollDocument(req: DocumentAuthRequest, res: Response, next: NextFunction) {
    try {
      const document = await uploadForEntity(
        req,
        "PAYROLL",
        req.params.employeeId as string,
      );
      res.status(201).json(document);
    } catch (error) {
      next(error);
    }
  }
}
