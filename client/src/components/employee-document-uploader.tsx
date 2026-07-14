import { useRef, useState } from "react";
import { Check, FileText, Upload, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import { uploadDocumentFile } from "@/lib/queryClient";

const MAX_DOCUMENT_SIZE_BYTES = 10 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const ALLOWED_DOCUMENT_TYPES = [...ALLOWED_IMAGE_TYPES, "application/pdf"];

type EmployeeDocumentUploaderProps = {
  value?: string | null;
  label: string;
  onChange: (value: string) => void;
  className?: string;
  /** @deprecated prefer row; kept for CNIC photo slots */
  variant?: "dashed" | "button" | "row";
  acceptImagesOnly?: boolean;
  hideHint?: boolean;
};

function resolveDocumentUrl(value: string): string {
  if (value.startsWith("http") || value.startsWith("/")) {
    return value;
  }
  return `/uploads/${value}`;
}

function getFileName(value: string): string {
  const parts = value.split("/");
  return parts[parts.length - 1] || "Uploaded document";
}

function isImageUrl(value: string): boolean {
  const lower = value.toLowerCase();
  return [".jpg", ".jpeg", ".png", ".webp"].some((ext) => lower.includes(ext));
}

export function EmployeeDocumentUploader({
  value,
  label,
  onChange,
  className,
  variant = "row",
  acceptImagesOnly = false,
  hideHint = false,
}: EmployeeDocumentUploaderProps) {
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  const allowedTypes = acceptImagesOnly ? ALLOWED_IMAGE_TYPES : ALLOWED_DOCUMENT_TYPES;
  const acceptHint = acceptImagesOnly
    ? "JPG, PNG, WEBP · Max 10MB"
    : "JPG, PNG, WEBP, or PDF · Max 10MB";

  const handleUploadClick = () => {
    if (!isUploading) {
      fileInputRef.current?.click();
    }
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    if (!allowedTypes.includes(file.type)) {
      setError(
        acceptImagesOnly
          ? "Only JPG, PNG, or WEBP images are supported."
          : "Only JPG, PNG, WEBP, or PDF files are supported.",
      );
      return;
    }

    if (file.size > MAX_DOCUMENT_SIZE_BYTES) {
      setError("File must be smaller than 10MB.");
      return;
    }

    setIsUploading(true);
    setError(null);

    try {
      const result = await uploadDocumentFile(file);
      onChange(result.filePath);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to upload document";
      setError(message);
      toast({
        title: "Upload failed",
        description: message,
        variant: "destructive",
      });
    } finally {
      setIsUploading(false);
    }
  };

  const handleRemove = (event: React.MouseEvent) => {
    event.stopPropagation();
    onChange("");
    setError(null);
  };

  const fileInput = (
    <input
      ref={fileInputRef}
      type="file"
      accept={allowedTypes.join(",")}
      className="hidden"
      onChange={handleFileChange}
    />
  );

  if (variant === "dashed") {
    const showImagePreview = value && isImageUrl(value);

    return (
      <div className={cn("flex flex-col gap-1.5", className)}>
        <button
          type="button"
          onClick={handleUploadClick}
          disabled={isUploading}
          className={cn(
            "relative flex min-h-[120px] w-full flex-col items-center justify-center rounded-[12px] border border-dashed px-3 py-4 transition-colors",
            "border-[rgba(178,76,255,0.35)] bg-[rgba(14,22,42,0.5)] hover:border-[rgba(178,76,255,0.65)]",
            "disabled:cursor-not-allowed disabled:opacity-50",
            showImagePreview && "p-2",
          )}
        >
          {isUploading ? (
            <p className="text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Uploading...
            </p>
          ) : showImagePreview ? (
            <div className="relative flex h-full w-full items-center justify-center">
              <img
                src={resolveDocumentUrl(value)}
                alt={label}
                className="max-h-[96px] w-full rounded-lg object-contain"
              />
              <button
                type="button"
                onClick={handleRemove}
                className="absolute -right-1 -top-1 flex h-6 w-6 items-center justify-center rounded-full bg-[rgba(8,13,31,0.9)] text-[#c3c8d9] hover:text-[#ff3e7a] transition-colors"
                aria-label={`Remove ${label}`}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <>
              <Upload className="mb-2 h-5 w-5 text-[#b24cff]" />
              <p
                className="text-xs font-medium text-[#f9faff] leading-4"
                style={{ fontFamily: "'Aeonik', sans-serif" }}
              >
                Add photo
              </p>
              {!hideHint && (
                <p
                  className="mt-1 text-center text-[10px] text-[#676d7f] leading-4"
                  style={{ fontFamily: "'Aeonik', sans-serif" }}
                >
                  {acceptHint}
                </p>
              )}
            </>
          )}
        </button>
        {fileInput}
        {error && (
          <p className="text-[11px] text-[#ff3e7a] leading-4" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            {error}
          </p>
        )}
      </div>
    );
  }

  // Compact row layout (default) — label left, action right
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <div
        className={cn(
          "flex items-center gap-3 rounded-[10px] px-3 py-2.5 transition-colors",
          value
            ? "bg-[rgba(178,76,255,0.08)] ring-1 ring-[rgba(178,76,255,0.25)]"
            : "bg-[rgba(14,22,42,0.55)]",
        )}
      >
        <div
          className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
            value ? "bg-[rgba(178,76,255,0.2)]" : "bg-[rgba(38,52,83,0.45)]",
          )}
        >
          {value ? (
            <Check className="h-4 w-4 text-[#b24cff]" />
          ) : (
            <FileText className="h-4 w-4 text-[#676d7f]" />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <p
            className="truncate text-xs font-medium text-[#f9faff] leading-4"
            style={{ fontFamily: "'Aeonik', sans-serif" }}
          >
            {label}
          </p>
          {value ? (
            <a
              href={resolveDocumentUrl(value)}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-0.5 block truncate text-[11px] text-[#c3c8d9] hover:text-[#f9faff]"
              style={{ fontFamily: "'Aeonik', sans-serif" }}
            >
              {getFileName(value)}
            </a>
          ) : (
            !hideHint && (
              <p
                className="mt-0.5 text-[10px] text-[#676d7f] leading-4"
                style={{ fontFamily: "'Aeonik', sans-serif" }}
              >
                Optional
              </p>
            )
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {value && (
            <button
              type="button"
              onClick={handleRemove}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[#676d7f] hover:bg-[rgba(255,62,122,0.12)] hover:text-[#ff3e7a] transition-colors"
              aria-label={`Remove ${label}`}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={handleUploadClick}
            disabled={isUploading}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[11px] font-medium transition-colors",
              "disabled:cursor-not-allowed disabled:opacity-50",
              value
                ? "bg-[rgba(14,22,42,0.8)] text-[#c3c8d9] hover:text-[#f9faff]"
                : "bg-[rgba(178,76,255,0.2)] text-[#f9faff] hover:bg-[rgba(178,76,255,0.32)]",
            )}
            style={{ fontFamily: "'Aeonik', sans-serif" }}
          >
            <Upload className="h-3.5 w-3.5" />
            {isUploading ? "..." : value ? "Replace" : "Upload"}
          </button>
        </div>
      </div>

      {fileInput}

      {error && (
        <p className="px-1 text-[11px] text-[#ff3e7a] leading-4" style={{ fontFamily: "'Aeonik', sans-serif" }}>
          {error}
        </p>
      )}
    </div>
  );
}
