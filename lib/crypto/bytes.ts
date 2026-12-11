// Byte helpers shared by the crypto code and the database layer.

export function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  return crypto.getRandomValues(new Uint8Array(length));
}

export function concatBytes(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function fromHex(hex: string): Uint8Array<ArrayBuffer> {
  if (hex.length % 2 !== 0 || /[^0-9a-f]/i.test(hex)) {
    throw new Error("Invalid hex string");
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/** Postgres `bytea` values travel through the Supabase API as `\x`-prefixed hex strings. */
export function toPgBytea(bytes: Uint8Array): string {
  return `\\x${toHex(bytes)}`;
}

export function fromPgBytea(value: string): Uint8Array<ArrayBuffer> {
  if (!value.startsWith("\\x")) throw new Error("Expected bytea hex value");
  return fromHex(value.slice(2));
}
