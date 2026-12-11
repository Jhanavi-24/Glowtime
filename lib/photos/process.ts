// Turns a camera frame or an uploaded file into the two images we store:
// a full photo and a small thumbnail, both cropped to the same 4:5 portrait frame
// so every day lines up when compared.
//
// Drawing onto a canvas and re-encoding throws away everything except pixels, so
// EXIF data (GPS location, device model, capture time) never leaves the device.

export const PHOTO_ASPECT = 4 / 5;
export const FULL_WIDTH = 1024;
export const THUMB_WIDTH = 256;

export type ProcessedPhoto = {
  full: Uint8Array<ArrayBuffer>;
  thumb: Uint8Array<ArrayBuffer>;
  width: number;
  height: number;
  mimeType: string;
};

export type Rect = { x: number; y: number; width: number; height: number };

/** The largest centred rectangle of the given aspect ratio (width / height) that fits the source. */
export function centerCrop(srcWidth: number, srcHeight: number, aspect = PHOTO_ASPECT): Rect {
  if (srcWidth / srcHeight > aspect) {
    const width = srcHeight * aspect;
    return { x: (srcWidth - width) / 2, y: 0, width, height: srcHeight };
  }
  const height = srcWidth / aspect;
  return { x: 0, y: (srcHeight - height) / 2, width: srcWidth, height };
}

/** Output size for a crop: never upscaled, never wider than maxWidth. */
export function outputSize(crop: Rect, maxWidth: number): { width: number; height: number } {
  const scale = Math.min(1, maxWidth / crop.width);
  return { width: Math.max(1, Math.round(crop.width * scale)), height: Math.max(1, Math.round(crop.height * scale)) };
}

/** Works out the image type from its first bytes, so a decrypted photo can be displayed. */
export function sniffImageType(bytes: Uint8Array): string {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 4 && bytes[0] === 0x89 && ascii(1, 4) === "PNG") return "image/png";
  return "application/octet-stream";
}

function makeCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Your browser can't process images.");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  return { canvas, ctx };
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/** WebP where the browser can encode it (smaller), JPEG otherwise (older Safari). */
async function encode(canvas: HTMLCanvasElement): Promise<{ bytes: Uint8Array<ArrayBuffer>; mimeType: string }> {
  let blob = await toBlob(canvas, "image/webp", 0.85);
  if (!blob || blob.type !== "image/webp") blob = await toBlob(canvas, "image/jpeg", 0.88);
  if (!blob) throw new Error("Couldn't process this photo.");
  return { bytes: new Uint8Array(await blob.arrayBuffer()), mimeType: blob.type };
}

/** Crop, resize and re-encode any drawable source (a video frame or a decoded file). */
export async function processSource(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
): Promise<ProcessedPhoto> {
  if (!srcWidth || !srcHeight) throw new Error("The camera isn't ready yet. Try again in a moment.");
  const crop = centerCrop(srcWidth, srcHeight);

  const size = outputSize(crop, FULL_WIDTH);
  const full = makeCanvas(size.width, size.height);
  full.ctx.drawImage(source, crop.x, crop.y, crop.width, crop.height, 0, 0, size.width, size.height);

  const thumbSize = outputSize({ x: 0, y: 0, ...size }, THUMB_WIDTH);
  const thumb = makeCanvas(thumbSize.width, thumbSize.height);
  thumb.ctx.drawImage(full.canvas, 0, 0, thumbSize.width, thumbSize.height);

  const [fullEncoded, thumbEncoded] = await Promise.all([encode(full.canvas), encode(thumb.canvas)]);
  return {
    full: fullEncoded.bytes,
    thumb: thumbEncoded.bytes,
    width: size.width,
    height: size.height,
    mimeType: fullEncoded.mimeType,
  };
}

/** Decode an uploaded file (respecting its rotation) and process it. */
export async function processFile(file: File): Promise<ProcessedPhoto> {
  if (!file.type.startsWith("image/") && file.type !== "") {
    throw new Error("That file isn't an image.");
  }
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => null);
  if (bitmap) {
    try {
      return await processSource(bitmap, bitmap.width, bitmap.height);
    } finally {
      bitmap.close();
    }
  }

  // Some browsers can't decode certain formats with createImageBitmap; an <img> often can.
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    const decoded = await img.decode().then(() => true, () => false);
    if (!decoded) throw new Error("Couldn't read this image. Try a JPEG or PNG photo.");
    return await processSource(img, img.naturalWidth, img.naturalHeight);
  } finally {
    URL.revokeObjectURL(url);
  }
}
