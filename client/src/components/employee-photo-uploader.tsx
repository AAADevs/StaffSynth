import { useEffect, useMemo, useRef, useState } from "react";
import { Upload, Crop } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Slider } from "@/components/ui/slider";
import {
  ALLOWED_IMAGE_TYPES,
  cropImageToSquare,
  fileToDataUrl,
  getImageDimensionsFromFile,
  resizeImageToSquare,
  type ImageDimensions,
} from "@/lib/image";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";

const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5MB
const MIN_DIMENSION = 256;
const MAX_DIMENSION = 512;
const CROP_VIEWPORT_SIZE = 320;
const EXPORT_SIZE = 512;
const TARGET_SIZE = 512; // Target size for auto-resize

type CropSession = {
  imageSrc: string;
  dimensions: ImageDimensions;
  baseScale: number;
};

type EmployeePhotoUploaderProps = {
  value?: string | null;
  fallbackLabel?: string;
  onChange: (value: string) => void;
};

export function EmployeePhotoUploader({
  value,
  fallbackLabel,
  onChange,
}: EmployeePhotoUploaderProps) {
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [isCropping, setIsCropping] = useState(false);
  const [cropSession, setCropSession] = useState<CropSession | null>(null);
  const [zoom, setZoom] = useState(1.2);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef({ x: 0, y: 0 });
  const offsetStartRef = useRef({ x: 0, y: 0 });

  const handleUploadClick = () => {
    fileInputRef.current?.click();
  };

  const validateFile = async (file: File): Promise<ImageDimensions | string> => {
    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      return "Only JPG, PNG, or WEBP images are supported.";
    }

    if (file.size > MAX_IMAGE_SIZE_BYTES) {
      return "Image must be smaller than 5MB.";
    }

    const dimensions = await getImageDimensionsFromFile(file);
    if (Math.min(dimensions.width, dimensions.height) < MIN_DIMENSION) {
      return `Image must be at least ${MIN_DIMENSION}px on the shorter side.`;
    }

    // Allow larger images - we'll resize them automatically
    return dimensions;
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    try {
      const validationResult = await validateFile(file);
      if (typeof validationResult === "string") {
        setError(validationResult);
        return;
      }

      // Check if image is larger than target size (512x512)
      const maxDimension = Math.max(validationResult.width, validationResult.height);
      const minDimension = Math.min(validationResult.width, validationResult.height);
      
      // If image is larger than 512px on any side, auto-resize it
      if (maxDimension > TARGET_SIZE || minDimension > TARGET_SIZE) {
        const dataUrl = await fileToDataUrl(file);
        const resizedDataUrl = await resizeImageToSquare({
          imageSrc: dataUrl,
          size: TARGET_SIZE,
        });

        // Convert resized data URL to Blob and upload
        const response = await fetch(resizedDataUrl);
        const blob = await response.blob();
        const resizedFile = new File([blob], "photo.jpg", { type: "image/jpeg" });

        // Upload to server
        const formData = new FormData();
        formData.append("file", resizedFile);

        const uploadResponse = await fetch("/api/photos/upload", {
          method: "POST",
          body: formData,
        });

        if (!uploadResponse.ok) {
          const errorData = await uploadResponse.json().catch(() => ({ error: "Upload failed" }));
          throw new Error(errorData.error || "Failed to upload photo");
        }

        const result = await uploadResponse.json();
        onChange(result.filePath || result.url);
        setError(null);
        return;
      }

      // If image is 512x512 or smaller, proceed with normal crop flow
      const dataUrl = await fileToDataUrl(file);
      const baseScale =
        Math.min(1, CROP_VIEWPORT_SIZE / Math.max(validationResult.width, validationResult.height)) || 1;

      setCropSession({
        imageSrc: dataUrl,
        dimensions: validationResult,
        baseScale,
      });
      setZoom(1);
      // Reset offset to (0,0) - useEffect will center it when cropSession is set
      setOffset({ x: 0, y: 0 });
      setIsCropping(true);
      setError(null);
    } catch (err) {
      console.error(err);
      const message = err instanceof Error ? err.message : "Failed to load image";
      setError(message);
      toast({
        title: "Failed to save profile image",
        description: message,
        variant: "destructive",
      });
    }
  };

  const clampOffset = (candidate: { x: number; y: number }) => {
    if (!cropSession) return candidate;
    const scale = cropSession.baseScale * zoom;
    const displayWidth = cropSession.dimensions.width * scale;
    const displayHeight = cropSession.dimensions.height * scale;
    
    // If image is smaller than viewport, offset should be 0 (image stays centered via imageOrigin calculation)
    if (displayWidth <= CROP_VIEWPORT_SIZE && displayHeight <= CROP_VIEWPORT_SIZE) {
      return { x: 0, y: 0 };
    }
    
    // If image is larger, allow dragging but clamp to bounds
    // The offset can move from -maxOffset to +maxOffset (0 means centered)
    const maxOffsetX = (displayWidth - CROP_VIEWPORT_SIZE) / 2;
    const maxOffsetY = (displayHeight - CROP_VIEWPORT_SIZE) / 2;
    
    // Clamp the offset
    return {
      x: Math.min(maxOffsetX, Math.max(-maxOffsetX, candidate.x)),
      y: Math.min(maxOffsetY, Math.max(-maxOffsetY, candidate.y)),
    };
  };

  useEffect(() => {
    if (!cropSession) return;
    // When crop session is first created, ensure image is centered
    // Check if this is the initial load (offset is 0,0)
    setOffset((current) => {
      // If offset is exactly (0,0), it means it's the initial state - keep it centered
      if (current.x === 0 && current.y === 0) {
        return { x: 0, y: 0 }; // Keep centered
      }
      // Otherwise, clamp the current offset to keep it within bounds
      return clampOffset(current);
    });
  }, [zoom, cropSession]);

  const imageScale = useMemo(() => {
    if (!cropSession) return 1;
    return cropSession.baseScale * zoom;
  }, [cropSession, zoom]);

  const displaySize = useMemo(() => {
    if (!cropSession) return { width: 0, height: 0 };
    return {
      width: cropSession.dimensions.width * imageScale,
      height: cropSession.dimensions.height * imageScale,
    };
  }, [cropSession, imageScale]);

  const imageOrigin = useMemo(() => {
    if (!cropSession) return { x: 0, y: 0 };
    return {
      x: (CROP_VIEWPORT_SIZE - displaySize.width) / 2 + offset.x,
      y: (CROP_VIEWPORT_SIZE - displaySize.height) / 2 + offset.y,
    };
  }, [cropSession, displaySize.height, displaySize.width, offset.x, offset.y]);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(true);
    dragStartRef.current = { x: event.clientX, y: event.clientY };
    offsetStartRef.current = offset;
  };

  useEffect(() => {
    if (!isDragging) return;

    const handleMove = (event: PointerEvent) => {
      const deltaX = event.clientX - dragStartRef.current.x;
      const deltaY = event.clientY - dragStartRef.current.y;
      setOffset(clampOffset({
        x: offsetStartRef.current.x + deltaX,
        y: offsetStartRef.current.y + deltaY,
      }));
    };

    const handleUp = () => {
      setIsDragging(false);
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", handleUp);

    return () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", handleUp);
    };
  }, [isDragging]);

  const computeCropRegion = () => {
    if (!cropSession) return null;
    const scale = imageScale;
    
    // The viewport shows a square of CROP_VIEWPORT_SIZE pixels
    // In the original image space, this is CROP_VIEWPORT_SIZE / scale
    const cropSizeInOriginal = CROP_VIEWPORT_SIZE / scale;
    
    // Find the center of the viewport in viewport coordinates
    const viewportCenterX = CROP_VIEWPORT_SIZE / 2;
    const viewportCenterY = CROP_VIEWPORT_SIZE / 2;
    
    // Find where the viewport center is in the scaled image coordinate space
    // The image's top-left is at imageOrigin, so the viewport center relative to image is:
    const imageCenterX = viewportCenterX - imageOrigin.x;
    const imageCenterY = viewportCenterY - imageOrigin.y;
    
    // Convert to original image coordinate space
    const originalCenterX = imageCenterX / scale;
    const originalCenterY = imageCenterY / scale;
    
    // Calculate crop region centered at this point
    let cropX = originalCenterX - cropSizeInOriginal / 2;
    let cropY = originalCenterY - cropSizeInOriginal / 2;
    
    // Clamp to image bounds
    cropX = Math.max(0, Math.min(cropX, cropSession.dimensions.width - cropSizeInOriginal));
    cropY = Math.max(0, Math.min(cropY, cropSession.dimensions.height - cropSizeInOriginal));
    
    // Ensure we have a valid square crop region
    const availableWidth = cropSession.dimensions.width - cropX;
    const availableHeight = cropSession.dimensions.height - cropY;
    const finalCropSize = Math.min(cropSizeInOriginal, availableWidth, availableHeight);
    
    return {
      cropX,
      cropY,
      cropWidth: finalCropSize,
      cropHeight: finalCropSize,
    };
  };

  const handleCropConfirm = async () => {
    if (!cropSession) return;
    const cropRegion = computeCropRegion();
    if (!cropRegion) return;

    try {
      const croppedImageDataUrl = await cropImageToSquare({
        imageSrc: cropSession.imageSrc,
        cropX: cropRegion.cropX,
        cropY: cropRegion.cropY,
        cropWidth: cropRegion.cropWidth,
        cropHeight: cropRegion.cropHeight,
        exportSize: EXPORT_SIZE,
      });

      // Convert data URL to Blob and upload to server
      const response = await fetch(croppedImageDataUrl);
      const blob = await response.blob();
      const file = new File([blob], "photo.jpg", { type: "image/jpeg" });

      // Upload to server
      const formData = new FormData();
      formData.append("file", file);

      const uploadResponse = await fetch("/api/photos/upload", {
        method: "POST",
        body: formData,
      });

      if (!uploadResponse.ok) {
        const errorData = await uploadResponse.json().catch(() => ({ error: "Upload failed" }));
        throw new Error(errorData.error || "Failed to upload photo");
      }

      const result = await uploadResponse.json();
      // Use the file path from server instead of base64
      onChange(result.filePath || result.url);
      setIsCropping(false);
    } catch (error) {
      console.error("Crop/upload error:", error);
      const message = error instanceof Error ? error.message : "Failed to crop and upload image. Please try again.";
      setError(message);
      toast({
        title: "Failed to save profile image",
        description: message,
        variant: "destructive",
      });
    }
  };

  const handleRemove = () => {
    onChange("");
    setError(null);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleUploadClick}
        className="relative h-[36px] w-[190px] bg-transparent rounded-[10px] overflow-hidden hover:opacity-80 transition-opacity shadow-[inset_0_0_10px_rgba(255,255,255,0.1)]"
      >
        {/* Liquid-button border effect */}
        <div 
          className="absolute inset-0 rounded-[10px] z-0"
          style={{
            padding: '1px',
            background: 'linear-gradient(-45deg, rgba(255,255,255,0.4) 0%, rgba(255,255,255,0.15) 25%, rgba(255,255,255,0.05) 50%, rgba(255,255,255,0.15) 75%, rgba(255,255,255,0.4) 100%)',
            WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
            WebkitMaskComposite: 'xor',
            mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
            maskComposite: 'exclude',
            pointerEvents: 'none'
          }}
        />
        <div className="absolute inset-0 bg-[rgba(8,13,31,0.6)] rounded-[10px] z-0" />
        <div className="absolute inset-0 bg-gradient-to-b from-[#b24cff] to-[#ff3fbf] opacity-10 rounded-[10px] z-0" />
        <div className="relative flex items-center justify-center gap-2 h-full z-10">
          <Upload className="w-4 h-4 text-[#c3c8d9]" />
          <span className="text-sm text-[#c3c8d9] leading-5" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            Upload Profile Picture
          </span>
        </div>
      </button>
      <input
        ref={fileInputRef}
        type="file"
        accept={ALLOWED_IMAGE_TYPES.join(",")}
        className="hidden"
        onChange={handleFileChange}
      />

      <Dialog open={isCropping} onOpenChange={setIsCropping}>
        <DialogContent className="sm:max-w-[460px] bg-[rgba(8,13,31,0.95)] border-[rgba(38,52,83,0.6)] text-[#f9faff]">
          <DialogHeader>
            <DialogTitle className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>Crop Photo</DialogTitle>
            <DialogDescription className="text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              Drag the image to re-center and use the zoom slider to adjust framing.
            </DialogDescription>
          </DialogHeader>

          <div
            className={cn(
              "mx-auto relative h-[320px] w-[320px] overflow-hidden rounded-2xl border border-[rgba(38,52,83,0.6)] bg-[rgba(5,8,20,0.8)]",
              !cropSession && "animate-pulse",
            )}
          >
            {cropSession && (
              <div
                className="absolute inset-0 cursor-grab active:cursor-grabbing select-none"
                onPointerDown={handlePointerDown}
              >
                <img
                  src={cropSession.imageSrc}
                  alt="Photo being cropped"
                  draggable={false}
                  className="pointer-events-none select-none absolute"
                  width={cropSession.dimensions.width}
                  height={cropSession.dimensions.height}
                  style={{
                    transform: `translate(${imageOrigin.x}px, ${imageOrigin.y}px) scale(${imageScale})`,
                    transformOrigin: 'top left',
                    willChange: 'transform',
                  }}
                />
                <div className="pointer-events-none absolute inset-0 rounded-2xl border-2 border-[rgba(178,76,255,0.7)] shadow-[inset_0_0_0_999px_rgba(0,0,0,0.35)]" />
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-medium text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
              <span>Zoom</span>
              <span>{zoom.toFixed(2)}x</span>
            </div>
            <Slider
              value={[zoom]}
              min={1}
              max={4}
              step={0.05}
              onValueChange={(value) => setZoom(value[0] ?? 1)}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setIsCropping(false)} className="text-[#c3c8d9] hover:text-[#f9faff]">
              Cancel
            </Button>
            <PurpleLiquidButton
              type="button"
              height={32}
              borderRadius={10}
              onClick={handleCropConfirm}
              icon={Crop}
              iconSize={14}
            >
              Save Crop
            </PurpleLiquidButton>
          </div>
        </DialogContent>
      </Dialog>

      {error && (
        <p className="mt-2 text-xs text-[#ff3e7a]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
          {error}
        </p>
      )}
    </>
  );
}

