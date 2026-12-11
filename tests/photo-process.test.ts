import { describe, expect, it } from "vitest";
import { centerCrop, outputSize, sniffImageType } from "@/lib/photos/process";

describe("centerCrop (4:5 portrait)", () => {
  it("trims the sides of a landscape webcam frame", () => {
    expect(centerCrop(1920, 1080)).toEqual({ x: 528, y: 0, width: 864, height: 1080 });
  });

  it("trims the top and bottom of a tall phone photo", () => {
    const crop = centerCrop(3000, 4000);
    expect(crop).toEqual({ x: 0, y: 125, width: 3000, height: 3750 });
  });

  it("leaves an exact 4:5 image alone", () => {
    expect(centerCrop(800, 1000)).toEqual({ x: 0, y: 0, width: 800, height: 1000 });
  });

  it("always produces a 4:5 rectangle inside the source", () => {
    for (const [w, h] of [[640, 480], [1080, 1920], [123, 457], [4000, 100]]) {
      const c = centerCrop(w, h);
      expect(c.width / c.height).toBeCloseTo(0.8, 6);
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.y).toBeGreaterThanOrEqual(0);
      expect(c.x + c.width).toBeLessThanOrEqual(w + 1e-9);
      expect(c.y + c.height).toBeLessThanOrEqual(h + 1e-9);
    }
  });
});

describe("outputSize", () => {
  it("scales large crops down to the max width", () => {
    expect(outputSize({ x: 0, y: 0, width: 3000, height: 3750 }, 1024)).toEqual({ width: 1024, height: 1280 });
  });

  it("never upscales small images", () => {
    expect(outputSize({ x: 0, y: 0, width: 400, height: 500 }, 1024)).toEqual({ width: 400, height: 500 });
  });
});

describe("sniffImageType", () => {
  const bytes = (...parts: (string | number[])[]) =>
    new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));

  it("recognises WebP, JPEG and PNG", () => {
    expect(sniffImageType(bytes("RIFF", [0, 0, 0, 0], "WEBPVP8 "))).toBe("image/webp");
    expect(sniffImageType(bytes([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffImageType(bytes([0x89], "PNG", [13, 10]))).toBe("image/png");
  });

  it("falls back for anything else", () => {
    expect(sniffImageType(bytes("hello world!"))).toBe("application/octet-stream");
    expect(sniffImageType(new Uint8Array())).toBe("application/octet-stream");
  });
});
