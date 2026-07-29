import { NextFunction, Request, Response, Router } from "express";
import multer from "multer";
import { DocumentController } from "./document.controller";
import { validateRequest } from "../../src/middlewares/validation.middleware";
import { documentMemoryUpload } from "../../src/middlewares/upload.middleware";
import {
  employeeDocumentUploadBodySchema,
  employeeIdDocumentsParamSchema,
  getDocumentMaxFileSizeBytes,
} from "./document.validation";
import { documentValidationError } from "./document.errors";
import {
  attachDocumentActor,
  requireDocumentApiAccess,
  requireDocumentUploadApiAccess,
  requirePayrollDocumentUploadApiAccess,
} from "./document.middleware";

const router = Router({ mergeParams: true });
const controller = new DocumentController();

function parseDocumentMultipart(req: Request, res: Response, next: NextFunction) {
  documentMemoryUpload.single("file")(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        return next(
          documentValidationError(
            `File exceeds maximum size of ${getDocumentMaxFileSizeBytes()} bytes`,
          ),
        );
      }
      return next(documentValidationError(err.message));
    }
    if (err) {
      const message = err instanceof Error ? err.message : "File upload failed";
      return next(documentValidationError(message));
    }
    next();
  });
}

router.use(attachDocumentActor);

// PHASE 6 — Employee documents
router.get(
  "/:employeeId/documents",
  requireDocumentApiAccess,
  validateRequest(employeeIdDocumentsParamSchema, "params"),
  (req, res, next) => controller.listEmployeeDocuments(req, res, next),
);

router.post(
  "/:employeeId/documents",
  requireDocumentUploadApiAccess,
  validateRequest(employeeIdDocumentsParamSchema, "params"),
  parseDocumentMultipart,
  validateRequest(employeeDocumentUploadBodySchema),
  (req, res, next) => controller.uploadEmployeeDocument(req, res, next),
);

// PHASE 7 — Onboarding documents (still keyed by Employee.id)
router.get(
  "/:employeeId/onboarding-documents",
  requireDocumentApiAccess,
  validateRequest(employeeIdDocumentsParamSchema, "params"),
  (req, res, next) => controller.listOnboardingDocuments(req, res, next),
);

router.post(
  "/:employeeId/onboarding-documents",
  requireDocumentUploadApiAccess,
  validateRequest(employeeIdDocumentsParamSchema, "params"),
  parseDocumentMultipart,
  validateRequest(employeeDocumentUploadBodySchema),
  (req, res, next) => controller.uploadOnboardingDocument(req, res, next),
);

// PHASE 8 — Payroll documents (stricter upload authz)
router.get(
  "/:employeeId/payroll-documents",
  requireDocumentApiAccess,
  validateRequest(employeeIdDocumentsParamSchema, "params"),
  (req, res, next) => controller.listPayrollDocuments(req, res, next),
);

router.post(
  "/:employeeId/payroll-documents",
  requirePayrollDocumentUploadApiAccess,
  validateRequest(employeeIdDocumentsParamSchema, "params"),
  parseDocumentMultipart,
  validateRequest(employeeDocumentUploadBodySchema),
  (req, res, next) => controller.uploadPayrollDocument(req, res, next),
);

export default router;
