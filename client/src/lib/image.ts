export type ImageDimensions = {
  width: number;
  height: number;
};

export const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

export async function getImageDimensionsFromFile(file: File): Promise<ImageDimensions> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objectUrl);
    return { width: img.naturalWidth, height: img.naturalHeight };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Unable to read file"));
      }
    };
    reader.onerror = () => reject(reader.error || new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Failed to load image"));
    image.src = src;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType = "image/jpeg",
  quality = 0.9,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
          return;
        }
        reject(new Error("Failed to export image"));
      },
      mimeType,
      quality,
    );
  });
}

export async function resizeImageToSquare(options: {
  imageSrc: string;
  size: number;
  mimeType?: string;
  quality?: number;
}): Promise<string> {
  const {
    imageSrc,
    size = 512,
    mimeType = "image/jpeg",
    quality = 0.9,
  } = options;

  const image = await loadImage(imageSrc);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Failed to create drawing context");
  }

  // Calculate the crop region to center the image
  const sourceSize = Math.min(image.width, image.height);
  const sourceX = (image.width - sourceSize) / 2;
  const sourceY = (image.height - sourceSize) / 2;

  // Draw the image centered and cropped to square, then resized
  ctx.drawImage(
    image,
    sourceX,
    sourceY,
    sourceSize,
    sourceSize,
    0,
    0,
    canvas.width,
    canvas.height,
  );

  return canvas.toDataURL(mimeType, quality);
}

export async function resizeImageToSquareBlob(options: {
  imageSrc: string;
  size: number;
  mimeType?: string;
  quality?: number;
}): Promise<Blob> {
  const {
    imageSrc,
    size = 512,
    mimeType = "image/jpeg",
    quality = 0.9,
  } = options;

  const image = await loadImage(imageSrc);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Failed to create drawing context");
  }

  const sourceSize = Math.min(image.width, image.height);
  const sourceX = (image.width - sourceSize) / 2;
  const sourceY = (image.height - sourceSize) / 2;

  ctx.drawImage(
    image,
    sourceX,
    sourceY,
    sourceSize,
    sourceSize,
    0,
    0,
    canvas.width,
    canvas.height,
  );

  return canvasToBlob(canvas, mimeType, quality);
}

export async function cropImageToSquare(options: {
  imageSrc: string;
  cropX: number;
  cropY: number;
  cropWidth: number;
  cropHeight: number;
  exportSize?: number;
  mimeType?: string;
  quality?: number;
}): Promise<string> {
  const {
    imageSrc,
    cropX,
    cropY,
    cropWidth,
    cropHeight,
    exportSize = 512,
    mimeType = "image/jpeg",
    quality = 0.9,
  } = options;

  const image = await loadImage(imageSrc);
  const canvas = document.createElement("canvas");
  canvas.width = exportSize;
  canvas.height = exportSize;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Failed to create drawing context");
  }

  ctx.drawImage(
    image,
    cropX,
    cropY,
    cropWidth,
    cropHeight,
    0,
    0,
    canvas.width,
    canvas.height,
  );

  return canvas.toDataURL(mimeType, quality);
}

export async function cropImageToSquareBlob(options: {
  imageSrc: string;
  cropX: number;
  cropY: number;
  cropWidth: number;
  cropHeight: number;
  exportSize?: number;
  mimeType?: string;
  quality?: number;
}): Promise<Blob> {
  const {
    imageSrc,
    cropX,
    cropY,
    cropWidth,
    cropHeight,
    exportSize = 512,
    mimeType = "image/jpeg",
    quality = 0.9,
  } = options;

  const image = await loadImage(imageSrc);
  const canvas = document.createElement("canvas");
  canvas.width = exportSize;
  canvas.height = exportSize;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Failed to create drawing context");
  }

  ctx.drawImage(
    image,
    cropX,
    cropY,
    cropWidth,
    cropHeight,
    0,
    0,
    canvas.width,
    canvas.height,
  );

  return canvasToBlob(canvas, mimeType, quality);
}
