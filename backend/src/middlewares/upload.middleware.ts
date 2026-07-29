import multer from "multer";
import path from "path";
import fs from "fs";

const storage = multer.diskStorage({
  destination: (req: any, file, cb) => {
    // 1. Get tenantId from request (added by your Auth middleware)
    const tenantId = req.tenantId || "unknown";
    
    // 2. Determine if it's a logo or a photo based on the fieldname
    // This makes the middleware reusable for employees too!
    const subFolder =
      file.fieldname === "logo"
        ? "logo"
        : file.fieldname === "document"
          ? "documents"
          : file.fieldname === "file" || file.fieldname === "photo"
            ? "photos"
            : "photos";

    // 3. Create a dynamic path: uploads/tenants/{id}/{subFolder}
    const tenantDir = path.join(process.cwd(), "uploads", "tenants", tenantId, subFolder);

    // 4. Create the folder recursively if it doesn't exist
    if (!fs.existsSync(tenantDir)) {
      fs.mkdirSync(tenantDir, { recursive: true });
    }

    cb(null, tenantDir);
  },
  filename: (req, file, cb) => {
    // Keep your unique naming logic
    const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
    cb(null, `${file.fieldname}-${uniqueSuffix}${path.extname(file.originalname)}`);
  },
});

const fileFilter = (req: any, file: any, cb: any) => {
  if (file.mimetype.startsWith("image/")) {
    cb(null, true);
  } else {
    cb(new Error("Only images are allowed!"), false);
  }
};

export const upload = multer({ 
  storage, 
  fileFilter,
  limits: { fileSize: 5 * 1024 * 1024 } 
});

const ALLOWED_DOCUMENT_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
]);

const documentFileFilter = (req: any, file: any, cb: any) => {
  if (ALLOWED_DOCUMENT_MIMES.has(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error("Only JPG, PNG, WEBP, or PDF files are allowed!"), false);
  }
};

export const documentUpload = multer({
  storage,
  fileFilter: documentFileFilter,
  limits: { fileSize: 10 * 1024 * 1024 },
});

/**
 * Memory storage for R2-backed DocumentService uploads.
 */
export const documentMemoryUpload = multer({
  storage: multer.memoryStorage(),
  fileFilter: documentFileFilter,
  limits: { fileSize: 10 * 1024 * 1024 },
});
