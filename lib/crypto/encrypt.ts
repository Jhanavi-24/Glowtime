// AES-256-GCM encryption of photo bytes and notes with the photo key.
// GCM also authenticates: any change to the ciphertext makes decryption fail.

import { randomBytes } from "./bytes";

export type Encrypted = { iv: Uint8Array<ArrayBuffer>; ciphertext: Uint8Array<ArrayBuffer> };

export async function encryptBytes(key: CryptoKey, data: Uint8Array<ArrayBuffer>): Promise<Encrypted> {
  const iv = randomBytes(12);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, data));
  return { iv, ciphertext };
}

export async function decryptBytes(
  key: CryptoKey,
  iv: Uint8Array<ArrayBuffer>,
  ciphertext: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext));
}

export async function encryptText(key: CryptoKey, text: string): Promise<Encrypted> {
  return encryptBytes(key, new TextEncoder().encode(text));
}

export async function decryptText(
  key: CryptoKey,
  iv: Uint8Array<ArrayBuffer>,
  ciphertext: Uint8Array<ArrayBuffer>,
): Promise<string> {
  return new TextDecoder().decode(await decryptBytes(key, iv, ciphertext));
}
