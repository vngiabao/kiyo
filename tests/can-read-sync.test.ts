import "fake-indexeddb/auto";
import Dexie from "dexie";
import { describe, expect, it } from "vitest";
import { characters } from "../src/hanzi";
import {
  CAN_READ_FROZEN_ID,
  cutoverAt,
  deriveFrozen,
  frozenCanReadIds,
  isAnswerFrom002,
  nextFrozen,
  statusFor,
} from "../src/can-read";
import { mergeSnapshots, rowsOf, type LearningSnapshot, type SyncRow } from "../src/sync-model";
import type { CloudSnapshot, SyncTransport } from "../src/sync-transport";
import type { Account, Attempt, Memory } from "../src/types";

// The frozen "Can read" set lives in a meta row that is not synced. A fresh
// device that pulls an old record must still show at least the count the original
// device shows. A synthetic long-time record (never a real profile), on databases
// that start empty.
const DAY = 86_400_000;
const now = Date.now();
const start = now - 90 * DAY;
const canRead = (s: string) => s === "recognised" || s === "secure";
const empty = (): LearningSnapshot => ({ attempts: [], sessions: [], memories: [], mistakes: [] });
let n = 0;
function answer(phraseId: string, at: number, extra: Partial<Attempt> = {}): Attempt {
  return {
    id: `t-${n++}`,
    phraseId,
    modality: "reading",
    correct: true,
    answer: "x",
    expected: "x",
    at,
    latencyMs: 1200,
    support: "none",
    // A step from before the change: pick the character for its meaning.
    context: `read-1-${phraseId}-pick`,
    ...extra,
  };
}
/** 240 characters answered before the change, in the old app's steps only. */
function longTimeAnswers(): Attempt[] {
  const out: Attempt[] = [];
  characters.slice(0, 240).forEach((c, i) => {
    const at = start + i * 60_000,
      kind = i % 8;
    if (kind < 4) out.push(answer(c.id, at));
    else if (kind === 4) for (let d = 0; d < 5; d++) out.push(answer(c.id, at + d * 6 * DAY));
    else if (kind === 5) {
      for (let d = 0; d < 4; d++) out.push(answer(c.id, at + d * 6 * DAY));
      out.push(answer(c.id, at + 30 * DAY, { correct: false }));
    } else if (kind === 6) out.push(answer(c.id, at, { correct: false }));
    else out.push(answer(c.id, at), answer(c.id, at + 1000, { modality: "listening", context: `read-1-${c.id}-choice` }));
  });
  return out;
}
function countOf(memories: Memory[], frozen: Set<string>, ids: string[]) {
  const reading = new Map(memories.filter((m) => m.modality === "reading").map((m) => [m.phraseId, m]));
  const listening = new Map(memories.filter((m) => m.modality === "listening").map((m) => [m.phraseId, m]));
  return ids.filter((id) => canRead(statusFor(reading.get(id), listening.get(id), true, frozen.has(id)))).length;
}
class FakeCloud implements SyncTransport {
  data: CloudSnapshot = { revision: 1, epoch: "initial", deleted: false, schema_version: 1, rows: [] };
  async pull(knownRevision?: number) {
    return knownRevision === this.data.revision && !this.data.deleted
      ? { ...structuredClone(this.data), rows: [], unchanged: true }
      : structuredClone(this.data);
  }
  async push(_state: CloudSnapshot, rows: SyncRow[]) {
    const values = new Map(this.data.rows.map((r) => [`${r.kind}:${r.id}`, r]));
    for (const row of rows) values.set(`${row.kind}:${row.id}`, structuredClone(row));
    this.data = { ...this.data, rows: [...values.values()], revision: this.data.revision + 1 };
    return this.data;
  }
  async remove() {
    return this.data;
  }
}
const user: Account = { id: "test-learner", email: "learner@example.test", name: "Test", provider: "email" };

describe("the cutover marker", () => {
  it("only steps that are new since the change mark it", () => {
    for (const context of ["read-2-c:八-meaning", "read-2-c:八-pinyin", "read-2-c:八-build", "read-2-c:八-pick-again", "read-2-c:八-meaning-again"])
      expect(isAnswerFrom002({ phraseId: "c:八", context })).toBe(true);
    expect(isAnswerFrom002({ phraseId: "w:你好", context: "words-1-w:你好-incontext" })).toBe(true);
    // The old app's steps, the grammar build, scenarios and media never do.
    for (const [phraseId, context] of [
      ["c:八", "read-2-c:八-pick"],
      ["c:八", "read-2-c:八-glyph"],
      ["c:八", "read-2-c:八-count"],
      ["c:八", "read-2-c:八-spot"],
      ["c:八", "read-2-c:九-meaning"],
      ["shi-ex", "grammar-1-shi-build"],
      ["w:你好", "words-1-w:你好-read"],
      ["w:你好", "scenario:cafe:2"],
      ["w:你好", "media:coffee:pass1"],
    ])
      expect(isAnswerFrom002({ phraseId, context })).toBe(false);
    expect(cutoverAt([], 123)).toBe(123);
    expect(cutoverAt([{ phraseId: "c:八", context: "read-2-c:八-pick", at: 5 }], 123)).toBe(123);
    expect(
      cutoverAt(
        [
          { phraseId: "c:八", context: "read-2-c:八-meaning", at: 90 },
          { phraseId: "c:八", context: "read-2-c:八-pinyin", at: 40 },
          { phraseId: "c:八", context: "read-2-c:八-pick", at: 10 },
        ],
        123,
      ),
    ).toBe(40);
  });
  it("only right, unaided reading answers before the cutover count", () => {
    const a = [
      answer("c:一", 10),
      answer("c:二", 10, { support: "pinyin" }),
      answer("c:三", 10, { correct: false }),
      answer("c:四", 10, { modality: "listening" }),
      answer("c:五", 50),
      answer("w:你好", 10),
    ];
    const memories = mergeSnapshots({ ...empty(), attempts: a }, empty()).memories;
    expect(deriveFrozen(a, memories, 20)).toEqual(["c:一"]);
    expect(deriveFrozen(a, memories, 60)).toEqual(["c:一", "c:五"]);
    // No reading memory with a success (a memory reset or lost): not frozen.
    expect(deriveFrozen(a, [], 60)).toEqual([]);
    expect(nextFrozen(["c:九"], a, memories, 20)).toEqual(["c:一", "c:九"]);
  });
});

describe("the frozen “Can read” set on a synced device", () => {
  it("a fresh device that pulls a long-time record shows at least the original count, and the set never shrinks", async () => {
    const old = longTimeAnswers();
    const oldMemories = mergeSnapshots({ ...empty(), attempts: old }, empty()).memories;
    const ids = characters.slice(0, 240).map((c) => c.id);

    // Original device: the old app's database (schema 4) holding the record.
    const before = new Dexie("tingjian-v1");
    before.version(1).stores({ profiles: "id", attempts: "id,phraseId,modality,at", memories: "id,phraseId,modality,due", mistakes: "id,modality,at", sessions: "id,lessonId,completedAt", drafts: "id" });
    before.version(2).stores({ syncState: "id" });
    before.version(3).stores({ savedLines: "id,at", watchLog: "id,at" });
    before.version(4).stores({ personalWords: "id,at", readingSpeed: "id,at" });
    await before.table("attempts").bulkPut(old);
    await before.table("memories").bulkPut(oldMemories);
    before.close();

    const { db, saveAttempt } = await import("../src/db");
    const { acceptAccount, setSyncTransportForTests, syncNow } = await import("../src/sync");
    const originalRow = (await db.meta.get(CAN_READ_FROZEN_ID))!;
    expect(originalRow.phraseIds).toEqual(expect.arrayContaining(frozenCanReadIds(oldMemories)));
    const original = countOf(await db.memories.toArray(), new Set(originalRow.phraseIds), ids);
    expect(original).toBeGreaterThanOrEqual(120);
    // The new rule alone would lower it, so the test can tell.
    expect(countOf(oldMemories, new Set(), ids)).toBeLessThan(original);

    // He answers on the new steps: a typed meaning (the cutover), then learns another character later.
    const typed = characters[300].id,
      later = characters[301].id;
    const cutover = now - 2 * DAY;
    await saveAttempt({ ...answer(typed, cutover, { context: `read-9-${typed}-meaning` }), id: "typed-002" });
    await saveAttempt({ ...answer(later, now - DAY, { context: `read-9-${later}-pick` }), id: "later-002" });
    const originalAfter = countOf(await db.memories.toArray(), new Set(originalRow.phraseIds), ids);
    expect(originalAfter).toBe(original);

    // His record as the cloud holds it (no meta row: it isn't synced).
    const cloud = new FakeCloud();
    cloud.data.rows = rowsOf(mergeSnapshots({ ...empty(), attempts: await db.attempts.toArray() }, empty()));
    expect(cloud.data.rows.some((r) => (r.kind as string) === "meta")).toBe(false);

    // A fresh device: an empty database, made at the new version (no upgrade runs).
    db.close();
    await db.delete();
    await db.open();
    expect(await db.attempts.count()).toBe(0);
    expect(await db.memories.count()).toBe(0);
    expect((await db.meta.get(CAN_READ_FROZEN_ID))?.phraseIds).toEqual([]);

    // He signs in and turns sync on: the pull fills the database.
    Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
    setSyncTransportForTests(() => cloud);
    await acceptAccount(user);
    await syncNow();
    expect(await db.attempts.count()).toBe(old.length + 2);
    const pulledRow = (await db.meta.get(CAN_READ_FROZEN_ID))!;
    const pulledMemories = await db.memories.toArray();
    const fresh = countOf(pulledMemories, new Set(pulledRow.phraseIds), ids);
    console.log(`"Can read" + "Know well" (240 old characters): original device ${original}, fresh device after the pull ${fresh}`);
    expect(fresh).toBeGreaterThanOrEqual(original);
    expect(pulledRow.phraseIds).toEqual(expect.arrayContaining(frozenCanReadIds(oldMemories)));

    // After his first answer on a new step, characters still follow the new rule: one first-time success shows "Met".
    expect(pulledRow.phraseIds).not.toContain(typed);
    expect(pulledRow.phraseIds).not.toContain(later);
    const reading = new Map(pulledMemories.filter((m) => m.modality === "reading").map((m) => [m.phraseId, m]));
    for (const id of [typed, later]) {
      expect(reading.get(id)?.successes).toBe(1);
      expect(statusFor(reading.get(id), undefined, true, false)).toBe("met");
    }

    // A second pull brings another device's answer on a new step from earlier than the first one.
    // The cutover moves back and the derived set alone would shrink; the stored set doesn't.
    const early = answer(characters[302].id, start + 30_000, { context: `read-9-${characters[302].id}-pinyin`, modality: "listening", id: "early-002" });
    cloud.data = {
      ...cloud.data,
      revision: cloud.data.revision + 1,
      rows: [...cloud.data.rows, { kind: "attempts", id: early.id, schema_version: 1, payload: early }],
    };
    await syncNow();
    expect(await db.attempts.get(early.id)).toBeDefined();
    const all = await db.attempts.toArray();
    expect(cutoverAt(all)).toBe(early.at);
    expect(deriveFrozen(all, await db.memories.toArray(), cutoverAt(all)).length).toBeLessThan(pulledRow.phraseIds.length);
    const secondRow = (await db.meta.get(CAN_READ_FROZEN_ID))!;
    expect(secondRow.phraseIds).toEqual(expect.arrayContaining(pulledRow.phraseIds));
    const second = countOf(await db.memories.toArray(), new Set(secondRow.phraseIds), ids);
    console.log(`"Can read" + "Know well" after a second pull: ${second}`);
    expect(second).toBeGreaterThanOrEqual(fresh);
  });
});
