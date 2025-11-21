import { useEffect, useMemo, useRef, useState } from "react";
import { Upload, X, Crop } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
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
  type ImageDimensions,
} from "@/lib/image";
import { cn } from "@/lib/utils";

const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5MB
const MIN_DIMENSION = 256;
const MAX_DIMENSION = 512;
const CROP_VIEWPORT_SIZE = 320;
const EXPORT_SIZE = 512;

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
      return "Image must be smaller than 2MB.";
    }

    const dimensions = await getImageDimensionsFromFile(file);
    if (Math.min(dimensions.width, dimensions.height) < MIN_DIMENSION) {
      return `Image must be at least ${MIN_DIMENSION}px on the shorter side.`;
    }

    if (Math.max(dimensions.width, dimensions.height) > MAX_DIMENSION) {
      return `Image cannot exceed ${MAX_DIMENSION}px on the longest side.`;
    }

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

      const dataUrl = await fileToDataUrl(file);
      const baseScale =
        Math.min(1, CROP_VIEWPORT_SIZE / Math.max(validationResult.width, validationResult.height)) || 1;

      setCropSession({
        imageSrc: dataUrl,
        dimensions: validationResult,
        baseScale,
      });
      setZoom(1);
      setOffset({ x: 0, y: 0 });
      setIsCropping(true);
      setError(null);
    } catch (err) {
      console.error(err);
      setError(err instanceof Error ? err.message : "Failed to load image");
    }
  };

  const clampOffset = (candidate: { x: number; y: number }) => {
    if (!cropSession) return candidate;
    const scale = cropSession.baseScale * zoom;
    const displayWidth = cropSession.dimensions.width * scale;
    const displayHeight = cropSession.dimensions.height * scale;
    const maxX = Math.max(0, (displayWidth - CROP_VIEWPORT_SIZE) / 2);
    const maxY = Math.max(0, (displayHeight - CROP_VIEWPORT_SIZE) / 2);

    return {
      x: Math.min(maxX, Math.max(-maxX, candidate.x)),
      y: Math.min(maxY, Math.max(-maxY, candidate.y)),
    };
  };

  useEffect(() => {
    if (!cropSession) return;
    setOffset((current) => clampOffset(current));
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

    console.log("Crop region:", cropRegion);
    console.log("Image dimensions:", cropSession.dimensions);
    console.log("Image scale:", imageScale);
    console.log("Image origin:", imageOrigin);

    try {
      const croppedImage = await cropImageToSquare({
        imageSrc: cropSession.imageSrc,
        cropX: cropRegion.cropX,
        cropY: cropRegion.cropY,
        cropWidth: cropRegion.cropWidth,
        cropHeight: cropRegion.cropHeight,
        exportSize: EXPORT_SIZE,
      });
      onChange(croppedImage);
      setIsCropping(false);
    } catch (error) {
      console.error("Crop error:", error);
      setError("Failed to crop image. Please try again.");
    }
  };

  const handleRemove = () => {
    onChange("");
    setError(null);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-start gap-4 rounded-lg border bg-card/40 p-4">
        <Avatar className="h-16 w-16 min-h-16 min-w-16">
          {value ? (
            <AvatarImage src={value} alt="Employee photo" />
          ) : (
            <AvatarFallback>
              {fallbackLabel?.trim() || <Upload className="h-4 w-4" />}
            </AvatarFallback>
          )}
        </Avatar>

        <div className="flex-1 space-y-2">
          <div>
            <p className="text-sm font-semibold leading-none">Profile Photo</p>
            <p className="text-xs text-muted-foreground">
              Displayed across employee directory, attendance records, and reports.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={handleUploadClick}>
              <Upload className="mr-2 h-4 w-4" />
              {value ? "Change Photo" : "Upload Photo"}
            </Button>
            {value && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleRemove}
                className="text-red-600 hover:bg-red-50 dark:hover:bg-red-950"
              >
                <X className="mr-2 h-4 w-4" />
                Remove
              </Button>
            )}
          </div>

          <ul className="text-xs text-muted-foreground">
            <li>• JPG, PNG, or WEBP up to 5MB</li>
            <li>• Minimum {MIN_DIMENSION}px, maximum {MAX_DIMENSION}px</li>
            <li>• Crop to a square before saving</li>
          </ul>

          {error && <p className="text-xs text-destructive">{error}</p>}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept={ALLOWED_IMAGE_TYPES.join(",")}
          className="hidden"
          onChange={handleFileChange}
        />
      </div>

      <Dialog open={isCropping} onOpenChange={setIsCropping}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>Crop Photo</DialogTitle>
            <DialogDescription>
              Drag the image to re-center and use the zoom slider to adjust framing.
            </DialogDescription>
          </DialogHeader>

          <div
            className={cn(
              "mx-auto flex h-[320px] w-[320px] items-center justify-center overflow-hidden rounded-2xl border bg-muted",
              !cropSession && "animate-pulse",
            )}
          >
            {cropSession && (
              <div
                className="relative h-[320px] w-[320px] cursor-grab active:cursor-grabbing select-none"
                onPointerDown={handlePointerDown}
              >
                <img
                  src={cropSession.imageSrc}
                  alt="Photo being cropped"
                  draggable={false}
                  className="pointer-events-none select-none"
                  width={cropSession.dimensions.width}
                  height={cropSession.dimensions.height}
                  style={{
                    transform: `translate(${imageOrigin.x}px, ${imageOrigin.y}px) scale(${imageScale})`,
                    transformOrigin: 'top left',
                  }}
                />
                <div className="pointer-events-none absolute inset-0 rounded-2xl border-2 border-white/60 shadow-[inset_0_0_0_999px_rgba(0,0,0,0.3)]" />
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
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
            <Button type="button" variant="outline" size="sm" onClick={() => setIsCropping(false)}>
              Cancel
            </Button>
            <Button type="button" size="sm" onClick={handleCropConfirm}>
              <Crop className="mr-2 h-4 w-4" />
              Save Crop
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

