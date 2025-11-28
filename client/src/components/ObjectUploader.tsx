import { useState, useRef } from "react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";

interface ObjectUploaderProps {
  buttonClassName?: string;
  children: ReactNode;
  variant?: "default" | "outline" | "secondary" | "ghost";
  maxNumberOfFiles?: number;
  maxFileSize?: number;
  onGetUploadParameters?: () => Promise<{ method: "PUT"; url: string }>;
  onComplete?: (result: { successful: Array<{ uploadURL: string }> }) => void;
  acceptedFileTypes?: string[];
}

export function ObjectUploader({
  buttonClassName,
  children,
  variant = "default",
  maxNumberOfFiles = 1,
  maxFileSize = 5242880, // 5MB default
  onGetUploadParameters,
  onComplete,
  acceptedFileTypes = ["image/jpeg", "image/png", "image/svg+xml", "image/webp"],
}: ObjectUploaderProps) {
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();

  const handleFileSelect = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    // Reset input
    event.target.value = "";

    // Validate file type
    if (!acceptedFileTypes.includes(file.type)) {
      toast({
        title: "Invalid file type",
        description: `Please select an image file (${acceptedFileTypes.map(t => t.split("/")[1]).join(", ").toUpperCase()})`,
        variant: "destructive",
      });
      return;
    }

    // Validate file size
    if (file.size > maxFileSize) {
      toast({
        title: "File too large",
        description: `File size must be less than ${Math.round(maxFileSize / 1024 / 1024)}MB`,
        variant: "destructive",
      });
      return;
    }

    setIsUploading(true);

    try {
      // Upload file directly using FormData
      const formData = new FormData();
      formData.append("file", file);

      const uploadResponse = await fetch("/api/objects/upload", {
        method: "POST",
        body: formData,
      });

      if (!uploadResponse.ok) {
        const errorData = await uploadResponse.json().catch(() => ({ error: "Upload failed" }));
        throw new Error(errorData.error || `Upload failed: ${uploadResponse.statusText}`);
      }

      const result = await uploadResponse.json();
      
      // Call onComplete with the object path
      if (onComplete) {
        onComplete({
          successful: [{ uploadURL: result.objectPath }],
        });
      }
    } catch (error: any) {
      console.error("Upload error:", error);
      toast({
        title: "Upload failed",
        description: error.message || "Failed to upload file. Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept={acceptedFileTypes.join(",")}
        onChange={handleFileSelect}
        className="hidden"
        disabled={isUploading}
      />
      <Button
        type="button"
        onClick={() => fileInputRef.current?.click()}
        className={buttonClassName}
        variant={variant}
        disabled={isUploading}
      >
        {isUploading ? "Uploading..." : children}
      </Button>
    </>
  );
}
