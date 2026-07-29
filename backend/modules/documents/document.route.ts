import { NextFunction, Request, Response, Router } from "express";
import multer from "multer";
import { DocumentController } from "./document.controller";
import { validateRequest } from "../../src/middlewares/validation.middleware";
import { documentMemoryUpload } from "../../src/middlewares/upload.middleware";
import {
  documentIdParamSchema,
  documentUploadBodySchema,
  getDocumentMaxFileSizeBytes,
} from "./document.validation";
import { documentValidationError } from "./document.errors";
import {
  attachDocumentActor,
  requireDocumentApiAccess,
  requireDocumentDeleteApiAccess,
  requireDocumentUploadApiAccess,
} from "./document.middleware";

const router = Router();
const controller = new DocumentController();

/**
 * Parse multipart upload and map multer errors to DocumentError (400).
 * Field name: "file".
 */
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

// Resolve actor once for all document routes 
router.use(attachDocumentActor);

router.post(
  "/",
  requireDocumentUploadApiAccess,
  parseDocumentMultipart,
  validateRequest(documentUploadBodySchema),
  (req, res, next) => controller.upload(req, res, next),
);

router.get(
  "/:id/download",
  requireDocumentApiAccess,
  validateRequest(documentIdParamSchema, "params"),
  (req, res, next) => controller.download(req, res, next),
);

router.get(
  "/:id",
  requireDocumentApiAccess,
  validateRequest(documentIdParamSchema, "params"),
  (req, res, next) => controller.getById(req, res, next),
);

router.delete(
  "/:id",
  requireDocumentDeleteApiAccess,
  validateRequest(documentIdParamSchema, "params"),
  (req, res, next) => controller.delete(req, res, next),
);

export default router;
