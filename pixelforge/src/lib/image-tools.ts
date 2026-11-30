export type Unit = "px" | "in" | "cm" | "mm";

export function toPx(value: number, unit: Unit, dpi: number): number {
  if (unit === "px") return value;
  if (unit === "in") return value * dpi;
  if (unit === "cm") return (value / 2.54) * dpi;
  return (value / 25.4) * dpi;
}

export function fromPx(px: number, unit: Unit, dpi: number): number {
  if (unit === "px") return px;
  if (unit === "in") return px / dpi;
  if (unit === "cm") return (px / dpi) * 2.54;
  return (px / dpi) * 25.4;
}

/** Writes DPI into a JPEG's JFIF header (inserting one if missing). */
export async function setJpegDpi(blob: Blob, dpi: number): Promise<Blob> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return blob;
  const d = Math.max(1, Math.min(65535, Math.round(dpi)));
  if (buf[2] === 0xff && buf[3] === 0xe0 && buf[6] === 0x4a && buf[7] === 0x46) {
    buf[13] = 1;
    buf[14] = d >> 8; buf[15] = d & 0xff;
    buf[16] = d >> 8; buf[17] = d & 0xff;
    return new Blob([buf], { type: "image/jpeg" });
  }
  const app0 = new Uint8Array([0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 1, d >> 8, d & 0xff, d >> 8, d & 0xff, 0, 0]);
  const out = new Uint8Array(buf.length + app0.length);
  out.set(buf.subarray(0, 2), 0);
  out.set(app0, 2);
  out.set(buf.subarray(2), 2 + app0.length);
  return new Blob([out], { type: "image/jpeg" });
}

export function canvasToBlob(c: HTMLCanvasElement, type: string, q?: number): Promise<Blob> {
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Export failed"))), type, q));
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}
