import { describe, expect, it } from "vitest";
import { fromPgBytea, toPgBytea } from "@/lib/crypto/bytes";
import { decryptBytes, decryptText, encryptBytes, encryptText } from "@/lib/crypto/encrypt";
import {
  createKeyBundle,
  generateRecoveryCode,
  isWellFormedRecoveryCode,
  normalizeRecoveryCode,
  passcodeProblem,
  rewrapWithNewPasscode,
  rewrapWithNewRecoveryCode,
  unlockWithPasscode,
  unlockWithRecoveryCode,
  WrongSecretError,
  type KdfParams,
} from "@/lib/crypto/keys";

// Cheap parameters so the suite runs fast; production uses DEFAULT_KDF.
const FAST: KdfParams = { alg: "argon2id", memoryKiB: 1024, iterations: 1, parallelism: 1 };
const PASSCODE = "rosewater-42";

async function roundTrips(a: CryptoKey, b: CryptoKey) {
  const { iv, ciphertext } = await encryptText(a, "less redness today");
  return (await decryptText(b, iv, ciphertext)) === "less redness today";
}

describe("recovery codes", () => {
  it("are 5 groups of 5 readable characters", () => {
    const code = generateRecoveryCode();
    expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{5}-){4}[0-9A-HJKMNP-TV-Z]{5}$/);
    expect(isWellFormedRecoveryCode(code)).toBe(true);
  });

  it("are different every time", () => {
    const codes = new Set(Array.from({ length: 50 }, generateRecoveryCode));
    expect(codes.size).toBe(50);
  });

  it("forgive case, spacing and look-alike letters", () => {
    expect(normalizeRecoveryCode("abcde-0o1il fghjk")).toBe("ABCDE00111FGHJK");
    expect(isWellFormedRecoveryCode("not a code")).toBe(false);
  });
});

describe("passcode rules", () => {
  it("rejects short, repeated and common passcodes", () => {
    expect(passcodeProblem("short")).toMatch(/at least 8/);
    expect(passcodeProblem("aaaaaaaaaa")).toMatch(/repeat/);
    expect(passcodeProblem("Password")).toMatch(/common/);
    expect(passcodeProblem(PASSCODE)).toBeNull();
  });
});

describe("photo key bundle", () => {
  it("unlocks with the passcode and with the recovery code, to the same key", async () => {
    const recovery = generateRecoveryCode();
    const { photoKey, record } = await createKeyBundle(PASSCODE, recovery, FAST);

    expect(photoKey.extractable).toBe(false);
    expect(record.passcodeSalt).not.toEqual(record.recoverySalt);

    const viaPasscode = await unlockWithPasscode(record, PASSCODE);
    const viaRecovery = await unlockWithRecoveryCode(record, recovery.toLowerCase());
    expect(await roundTrips(photoKey, viaPasscode)).toBe(true);
    expect(await roundTrips(viaRecovery, photoKey)).toBe(true);
  });

  it("rejects a wrong passcode or recovery code", async () => {
    const { record } = await createKeyBundle(PASSCODE, generateRecoveryCode(), FAST);
    await expect(unlockWithPasscode(record, "rosewater-43")).rejects.toBeInstanceOf(WrongSecretError);
    await expect(unlockWithRecoveryCode(record, generateRecoveryCode())).rejects.toBeInstanceOf(
      WrongSecretError,
    );
  });

  it("refuses weak passcodes at setup", async () => {
    await expect(createKeyBundle("1234", generateRecoveryCode(), FAST)).rejects.toThrow();
  });

  it("changes the passcode without changing the photo key", async () => {
    const recovery = generateRecoveryCode();
    const { photoKey, record } = await createKeyBundle(PASSCODE, recovery, FAST);

    const changed = await rewrapWithNewPasscode(record, { passcode: PASSCODE }, "new-passcode-9");
    await expect(unlockWithPasscode(changed.record, PASSCODE)).rejects.toBeInstanceOf(WrongSecretError);
    expect(await roundTrips(photoKey, await unlockWithPasscode(changed.record, "new-passcode-9"))).toBe(true);
    // recovery code still works after a passcode change
    expect(await roundTrips(photoKey, await unlockWithRecoveryCode(changed.record, recovery))).toBe(true);
  });

  it("resets a forgotten passcode using the recovery code", async () => {
    const recovery = generateRecoveryCode();
    const { photoKey, record } = await createKeyBundle(PASSCODE, recovery, FAST);
    const reset = await rewrapWithNewPasscode(record, { recoveryCode: recovery }, "fresh-start-7");
    expect(await roundTrips(photoKey, await unlockWithPasscode(reset.record, "fresh-start-7"))).toBe(true);
  });

  it("replaces the recovery code, and the old one stops working", async () => {
    const oldCode = generateRecoveryCode();
    const newCode = generateRecoveryCode();
    const { photoKey, record } = await createKeyBundle(PASSCODE, oldCode, FAST);
    const updated = await rewrapWithNewRecoveryCode(record, PASSCODE, newCode);
    await expect(unlockWithRecoveryCode(updated, oldCode)).rejects.toBeInstanceOf(WrongSecretError);
    expect(await roundTrips(photoKey, await unlockWithRecoveryCode(updated, newCode))).toBe(true);
  });

  it("survives a trip through Postgres bytea encoding", async () => {
    const { photoKey, record } = await createKeyBundle(PASSCODE, generateRecoveryCode(), FAST);
    const restored = {
      ...record,
      wrappedByPasscode: fromPgBytea(toPgBytea(record.wrappedByPasscode)),
      passcodeSalt: fromPgBytea(toPgBytea(record.passcodeSalt)),
    };
    expect(await roundTrips(photoKey, await unlockWithPasscode(restored, PASSCODE))).toBe(true);
  });
});

describe("encryption", () => {
  it("round-trips bytes and detects tampering", async () => {
    const { photoKey } = await createKeyBundle(PASSCODE, generateRecoveryCode(), FAST);
    const image = crypto.getRandomValues(new Uint8Array(4096));
    const { iv, ciphertext } = await encryptBytes(photoKey, image);

    expect(ciphertext).not.toEqual(image);
    expect(await decryptBytes(photoKey, iv, ciphertext)).toEqual(image);

    const tampered = ciphertext.slice();
    tampered[10] ^= 0xff;
    await expect(decryptBytes(photoKey, iv, tampered)).rejects.toThrow();
  });

  it("uses a fresh IV every time", async () => {
    const { photoKey } = await createKeyBundle(PASSCODE, generateRecoveryCode(), FAST);
    const a = await encryptText(photoKey, "same note");
    const b = await encryptText(photoKey, "same note");
    expect(a.iv).not.toEqual(b.iv);
    expect(a.ciphertext).not.toEqual(b.ciphertext);
  });

  it("can't be decrypted with another user's key", async () => {
    const mine = await createKeyBundle(PASSCODE, generateRecoveryCode(), FAST);
    const theirs = await createKeyBundle(PASSCODE, generateRecoveryCode(), FAST);
    await expect(roundTrips(mine.photoKey, theirs.photoKey)).rejects.toThrow();
  });
});
