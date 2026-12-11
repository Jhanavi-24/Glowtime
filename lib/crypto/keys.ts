// Photo key management (docs/SYSTEM_DESIGN.md §6.1).
//
//   photo key  — random AES-256-GCM key, created in the browser, never sent unwrapped
//   KEK₁       — Argon2id(photo passcode, salt₁)  → wraps the photo key
//   KEK₂       — Argon2id(recovery code,  salt₂)  → wraps the same photo key
//
// The server stores only the two wrapped copies and the salts.

import { argon2id } from "hash-wasm";
import { concatBytes, randomBytes } from "./bytes";

export type KdfParams = {
  alg: "argon2id";
  memoryKiB: number;
  iterations: number;
  parallelism: number;
};

/** 64 MiB, 3 passes: slow enough to make guessing expensive, fine on phones. */
export const DEFAULT_KDF: KdfParams = {
  alg: "argon2id",
  memoryKiB: 64 * 1024,
  iterations: 3,
  parallelism: 1,
};

export type WrappedKeyRecord = {
  keyVersion: number;
  wrappedByPasscode: Uint8Array;
  passcodeSalt: Uint8Array;
  wrappedByRecovery: Uint8Array;
  recoverySalt: Uint8Array;
  kdfParams: KdfParams;
};

const IV_LENGTH = 12;
const SALT_LENGTH = 16;

export class WrongSecretError extends Error {
  constructor() {
    super("That passcode or recovery code doesn't match.");
    this.name = "WrongSecretError";
  }
}

// ---------------------------------------------------------------------------
// Passcode + recovery code rules
// ---------------------------------------------------------------------------

export const MIN_PASSCODE_LENGTH = 8;

const COMMON_PASSCODES = new Set([
  "password", "password1", "12345678", "123456789", "1234567890", "87654321",
  "qwertyui", "qwerty123", "iloveyou", "11111111", "00000000", "abcdefgh",
  "glowtime", "glowlog1", "skincare", "letmein1",
]);

/** Returns a user-facing problem with the passcode, or null if it's acceptable. */
export function passcodeProblem(passcode: string): string | null {
  if (passcode.length < MIN_PASSCODE_LENGTH) {
    return `Use at least ${MIN_PASSCODE_LENGTH} characters.`;
  }
  if (/^(.)\1+$/.test(passcode)) return "Don't repeat one character.";
  if (COMMON_PASSCODES.has(passcode.toLowerCase())) return "That one is too common. Try another.";
  return null;
}

// Crockford base32: no I, L, O or U, so codes are easy to read and type.
const RECOVERY_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const RECOVERY_GROUPS = 5;
const RECOVERY_GROUP_LENGTH = 5; // 25 chars × 5 bits = 125 bits of randomness

export function generateRecoveryCode(): string {
  const chars: string[] = [];
  const total = RECOVERY_GROUPS * RECOVERY_GROUP_LENGTH;
  while (chars.length < total) {
    // 256 is a multiple of 32, so `byte % 32` is unbiased.
    for (const byte of randomBytes(total)) {
      if (chars.length === total) break;
      chars.push(RECOVERY_ALPHABET[byte % 32]);
    }
  }
  const groups: string[] = [];
  for (let i = 0; i < total; i += RECOVERY_GROUP_LENGTH) {
    groups.push(chars.slice(i, i + RECOVERY_GROUP_LENGTH).join(""));
  }
  return groups.join("-");
}

/** Accepts the code however the user typed it (lowercase, spaces, O for 0, …). */
export function normalizeRecoveryCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
}

export function isWellFormedRecoveryCode(input: string): boolean {
  const n = normalizeRecoveryCode(input);
  return (
    n.length === RECOVERY_GROUPS * RECOVERY_GROUP_LENGTH &&
    [...n].every((c) => RECOVERY_ALPHABET.includes(c))
  );
}

// ---------------------------------------------------------------------------
// Key derivation + wrapping
// ---------------------------------------------------------------------------

async function deriveKek(secret: string, salt: Uint8Array, params: KdfParams): Promise<CryptoKey> {
  const raw = new Uint8Array(await argon2id({
    password: secret.normalize("NFKC"),
    salt,
    memorySize: params.memoryKiB,
    iterations: params.iterations,
    parallelism: params.parallelism,
    hashLength: 32,
    outputType: "binary",
  }));
  try {
    return await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["wrapKey", "unwrapKey"]);
  } finally {
    raw.fill(0);
  }
}

async function wrapWith(photoKey: CryptoKey, kek: CryptoKey): Promise<Uint8Array<ArrayBuffer>> {
  const iv = randomBytes(IV_LENGTH);
  const wrapped = await crypto.subtle.wrapKey("raw", photoKey, kek, { name: "AES-GCM", iv });
  return concatBytes(iv, new Uint8Array(wrapped));
}

async function unwrapWith(
  blob: Uint8Array,
  kek: CryptoKey,
  extractable: boolean,
): Promise<CryptoKey> {
  const iv = blob.slice(0, IV_LENGTH);
  const wrapped = blob.slice(IV_LENGTH);
  try {
    return await crypto.subtle.unwrapKey(
      "raw",
      wrapped,
      kek,
      { name: "AES-GCM", iv },
      { name: "AES-GCM", length: 256 },
      extractable,
      ["encrypt", "decrypt"],
    );
  } catch {
    // AES-GCM authentication failed: wrong secret (or tampered data).
    throw new WrongSecretError();
  }
}

/** Returns a non-extractable copy, which is what we keep on the device. */
async function toNonExtractable(key: CryptoKey): Promise<CryptoKey> {
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", key));
  try {
    return await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
  } finally {
    raw.fill(0);
  }
}

// ---------------------------------------------------------------------------
// Public operations
// ---------------------------------------------------------------------------

/** Onboarding: make a new photo key and wrap it with the passcode and the recovery code. */
export async function createKeyBundle(
  passcode: string,
  recoveryCode: string,
  kdfParams: KdfParams = DEFAULT_KDF,
  keyVersion = 1,
): Promise<{ photoKey: CryptoKey; record: WrappedKeyRecord }> {
  const problem = passcodeProblem(passcode);
  if (problem) throw new Error(problem);
  if (!isWellFormedRecoveryCode(recoveryCode)) throw new Error("Malformed recovery code");

  const extractableKey = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, [
    "encrypt",
    "decrypt",
  ]);
  const passcodeSalt = randomBytes(SALT_LENGTH);
  const recoverySalt = randomBytes(SALT_LENGTH);
  const [kek1, kek2] = await Promise.all([
    deriveKek(passcode, passcodeSalt, kdfParams),
    deriveKek(normalizeRecoveryCode(recoveryCode), recoverySalt, kdfParams),
  ]);
  const [wrappedByPasscode, wrappedByRecovery] = await Promise.all([
    wrapWith(extractableKey, kek1),
    wrapWith(extractableKey, kek2),
  ]);
  return {
    photoKey: await toNonExtractable(extractableKey),
    record: { keyVersion, wrappedByPasscode, passcodeSalt, wrappedByRecovery, recoverySalt, kdfParams },
  };
}

export async function unlockWithPasscode(
  record: WrappedKeyRecord,
  passcode: string,
  extractable = false,
): Promise<CryptoKey> {
  const kek = await deriveKek(passcode, record.passcodeSalt, record.kdfParams);
  return unwrapWith(record.wrappedByPasscode, kek, extractable);
}

export async function unlockWithRecoveryCode(
  record: WrappedKeyRecord,
  recoveryCode: string,
  extractable = false,
): Promise<CryptoKey> {
  const kek = await deriveKek(normalizeRecoveryCode(recoveryCode), record.recoverySalt, record.kdfParams);
  return unwrapWith(record.wrappedByRecovery, kek, extractable);
}

/**
 * Change the passcode. `current` is either the old passcode or the recovery code.
 * The photo key itself doesn't change, so no photo needs re-encrypting.
 */
export async function rewrapWithNewPasscode(
  record: WrappedKeyRecord,
  current: { passcode: string } | { recoveryCode: string },
  newPasscode: string,
): Promise<{ photoKey: CryptoKey; record: WrappedKeyRecord }> {
  const problem = passcodeProblem(newPasscode);
  if (problem) throw new Error(problem);
  const key =
    "passcode" in current
      ? await unlockWithPasscode(record, current.passcode, true)
      : await unlockWithRecoveryCode(record, current.recoveryCode, true);
  const passcodeSalt = randomBytes(SALT_LENGTH);
  const kek = await deriveKek(newPasscode, passcodeSalt, record.kdfParams);
  return {
    photoKey: await toNonExtractable(key),
    record: { ...record, passcodeSalt, wrappedByPasscode: await wrapWith(key, kek) },
  };
}

/** Replace the recovery code (the old one stops working). Requires the current passcode. */
export async function rewrapWithNewRecoveryCode(
  record: WrappedKeyRecord,
  passcode: string,
  newRecoveryCode: string,
): Promise<WrappedKeyRecord> {
  if (!isWellFormedRecoveryCode(newRecoveryCode)) throw new Error("Malformed recovery code");
  const key = await unlockWithPasscode(record, passcode, true);
  const recoverySalt = randomBytes(SALT_LENGTH);
  const kek = await deriveKek(normalizeRecoveryCode(newRecoveryCode), recoverySalt, record.kdfParams);
  return { ...record, recoverySalt, wrappedByRecovery: await wrapWith(key, kek) };
}
