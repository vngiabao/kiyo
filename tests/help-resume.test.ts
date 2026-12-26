// Help across a resume: help shown on a step before Save & exit or a reload stays
// shown, and the answer then saves as supported, never as "none".
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db";
import { HELPED_ID_MAX, HELPED_MAX, helpShownFor, keptHelp, supportAfterHelp, withHelpShown } from "../src/player-rules";
import type { Draft } from "../src/types";

beforeEach(async () => {
  await db.drafts.clear();
});

describe("help kept across a resume", () => {
  it("reveal, draft, resume: the answer saves with support, not none", async () => {
    const stepId = "count-to-ten-c:三-typemeaning";
    // The learner shows pinyin on the step, then leaves (Save & exit).
    const helped = withHelpShown(undefined, stepId);
    const draft: Draft = { id: "lesson:count-to-ten", step: 4, stepId, outcomes: {}, helped, updatedAt: Date.now() };
    await db.drafts.put(draft);
    // A fresh sitting reads the draft back.
    const resumed = await db.drafts.get("lesson:count-to-ten");
    const revealed = helpShownFor(resumed, stepId);
    expect(revealed).toBe(true);
    // The answer is typed with no new help; the shown pinyin still counts.
    expect(supportAfterHelp(revealed, "none", "pinyin")).toBe("pinyin");
    expect(supportAfterHelp(revealed, "none", "pinyin")).not.toBe("none");
  });

  it("a step without help resumes unaided", () => {
    const draft = { helped: withHelpShown(undefined, "a") };
    expect(helpShownFor(draft, "b")).toBe(false);
    expect(supportAfterHelp(helpShownFor(draft, "b"), "none", "transcript")).toBe("none");
  });

  it("old drafts without the field load as no help", () => {
    expect(helpShownFor({}, "x")).toBe(false);
    expect(helpShownFor(undefined, "x")).toBe(false);
    expect(keptHelp(undefined)).toEqual([]);
    expect(keptHelp("not a list")).toEqual([]);
  });

  it("marks each step once, within the limits", () => {
    expect(withHelpShown(["a"], "a")).toEqual(["a"]);
    expect(withHelpShown(["a"], "")).toEqual(["a"]);
    expect(withHelpShown([], "x".repeat(HELPED_ID_MAX + 1))).toEqual([]);
    expect(keptHelp(["ok", 3, "", "y".repeat(HELPED_ID_MAX + 1)])).toEqual(["ok"]);
    const full = Array.from({ length: HELPED_MAX }, (_, i) => `s${i}`);
    const next = withHelpShown(full, "new");
    expect(next).toHaveLength(HELPED_MAX);
    expect(next.at(-1)).toBe("new");
    expect(next[0]).toBe("s1");
  });

  it("a given support is never overwritten by shown help", () => {
    expect(supportAfterHelp(true, "self-report", "pinyin")).toBe("self-report");
  });
});
