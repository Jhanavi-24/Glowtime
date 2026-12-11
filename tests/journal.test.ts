import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { fromPgBytea } from "@/lib/crypto/bytes";
import { decryptText } from "@/lib/crypto/encrypt";
import { MAX_NOTE_LENGTH, saveNote, validItemName } from "@/lib/journal";

function newKey() {
  return crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

/** A stand-in for the Supabase client that records what would be sent to the server. */
function recordingClient() {
  const sent: { table: string; update: Record<string, unknown>; id: unknown }[] = [];
  const sb = {
    from: (table: string) => ({
      update: (update: Record<string, unknown>) => ({
        eq: async (_column: string, id: unknown) => {
          sent.push({ table, update, id });
          return { error: null };
        },
      }),
    }),
  } as unknown as SupabaseClient;
  return { sb, sent };
}

describe("saveNote", () => {
  it("sends only ciphertext, which the user's key can read back", async () => {
    const key = await newKey();
    const { sb, sent } = recordingClient();
    await saveNote(sb, { entryId: "entry-1", key, text: "  A little dry around the nose.  " });

    expect(sent).toHaveLength(1);
    const { table, update, id } = sent[0];
    expect(table).toBe("daily_entries");
    expect(id).toBe("entry-1");
    expect(JSON.stringify(update)).not.toContain("dry");

    const text = await decryptText(key, fromPgBytea(update.note_iv as string), fromPgBytea(update.note_enc as string));
    expect(text).toBe("A little dry around the nose.");
  });

  it("can't be read with a different key", async () => {
    const { sb, sent } = recordingClient();
    await saveNote(sb, { entryId: "e", key: await newKey(), text: "private" });
    const { note_iv, note_enc } = sent[0].update as { note_iv: string; note_enc: string };
    await expect(decryptText(await newKey(), fromPgBytea(note_iv), fromPgBytea(note_enc))).rejects.toThrow();
  });

  it("clears the note when saved empty", async () => {
    const { sb, sent } = recordingClient();
    await saveNote(sb, { entryId: "e", key: await newKey(), text: "   " });
    expect(sent[0].update).toEqual({ note_enc: null, note_iv: null });
  });

  it("fits the database limit even for the longest note of 4-byte characters", async () => {
    const { sb, sent } = recordingClient();
    await saveNote(sb, { entryId: "e", key: await newKey(), text: "😊".repeat(MAX_NOTE_LENGTH / 2) });
    expect(fromPgBytea(sent[0].update.note_enc as string).length).toBeLessThanOrEqual(8192);
  });

  it("rejects notes over the limit without sending anything", async () => {
    const { sb, sent } = recordingClient();
    await expect(saveNote(sb, { entryId: "e", key: await newKey(), text: "a".repeat(MAX_NOTE_LENGTH + 1) })).rejects.toThrow();
    expect(sent).toHaveLength(0);
  });
});

describe("validItemName", () => {
  it("tidies spacing", () => {
    expect(validItemName("  Vitamin   C  serum ")).toBe("Vitamin C serum");
  });

  it("rejects empty and over-long names", () => {
    expect(() => validItemName("   ")).toThrow();
    expect(() => validItemName("x".repeat(81))).toThrow();
  });
});
