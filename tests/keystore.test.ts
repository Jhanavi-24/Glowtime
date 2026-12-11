import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";

async function freshKeystore() {
  vi.resetModules(); // drop the in-memory cache, as a page reload would
  return import("@/lib/crypto/keystore");
}

async function nonExtractableKey() {
  return crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

describe("keystore", () => {
  beforeEach(async () => {
    await (await freshKeystore()).clearKeys();
  });

  it("remembers a key across reloads when asked to", async () => {
    const ks = await freshKeystore();
    await ks.saveKey("user-a", 1, await nonExtractableKey(), true);

    const afterReload = await freshKeystore();
    const loaded = await afterReload.loadKey("user-a");
    expect(loaded?.keyVersion).toBe(1);
    expect(loaded?.key.extractable).toBe(false);
    expect(await afterReload.isRemembered("user-a")).toBe(true);
  });

  it("keeps the key in memory only when not remembered", async () => {
    const ks = await freshKeystore();
    await ks.saveKey("user-a", 1, await nonExtractableKey(), false);
    expect(await ks.loadKey("user-a")).not.toBeNull();
    expect(await ks.isRemembered("user-a")).toBe(false);

    const afterReload = await freshKeystore();
    expect(await afterReload.loadKey("user-a")).toBeNull();
  });

  it("refuses extractable keys", async () => {
    const ks = await freshKeystore();
    const extractable = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, [
      "encrypt",
    ]);
    await expect(ks.saveKey("user-a", 1, extractable, true)).rejects.toThrow(/extractable/);
  });

  it("forgets everything on sign-out", async () => {
    const ks = await freshKeystore();
    await ks.saveKey("user-a", 1, await nonExtractableKey(), true);
    await ks.saveKey("user-b", 1, await nonExtractableKey(), true);
    await ks.clearKeys();
    const afterReload = await freshKeystore();
    expect(await afterReload.loadKey("user-a")).toBeNull();
    expect(await afterReload.loadKey("user-b")).toBeNull();
  });
});
