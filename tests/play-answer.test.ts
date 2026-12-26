import { beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  clips: new Set<string>(),
  speak: vi.fn((_text: string, options: { onComplete?: () => void }) => {
    options.onComplete?.();
    return Promise.resolve();
  }),
}));
vi.mock("../src/audio", () => ({
  hasSayoClip: (text: string) => state.clips.has(text),
  browserSpeech: { speak: state.speak },
}));
vi.mock("../src/audio-catalog", () => ({ audioCatalog: () => ({}), loadAudioCatalog: () => Promise.resolve({}) }));
vi.mock("../src/hanzi", () => ({ characterSpeech: (text: string) => text }));
vi.mock("../src/sfx", () => ({ sfx: { tap: vi.fn() } }));
import { playAnswer } from "../src/answer-voice";

const profile = { quiet: false, readChoices: true, voiceURI: "local:clear" };
beforeEach(() => {
  vi.clearAllMocks();
  state.clips = new Set(["三", "你好"]);
});

it("a recorded answer plays in Sayo's voice only and reports when it ends", async () => {
  await expect(playAnswer("三", profile)).resolves.toBe("ended");
  expect(state.speak).toHaveBeenCalledWith("三", expect.objectContaining({ voiceURI: "local:clear", allowDeviceFallback: false }));
});

it("quiet mode, answers not read aloud, English and unrecorded answers have no clip", async () => {
  await expect(playAnswer("三", { ...profile, quiet: true })).resolves.toBe("none");
  await expect(playAnswer("三", { ...profile, readChoices: false })).resolves.toBe("none");
  await expect(playAnswer("three", profile)).resolves.toBe("none");
  await expect(playAnswer("四", profile)).resolves.toBe("none");
  await expect(playAnswer(undefined, profile)).resolves.toBe("none");
  expect(state.speak).not.toHaveBeenCalled();
});

it("a clip that fails or is stopped counts as no clip", async () => {
  state.speak.mockImplementationOnce(() => Promise.reject(new Error("blocked")));
  await expect(playAnswer("你好", profile)).resolves.toBe("none");
  state.speak.mockImplementationOnce(() => Promise.resolve());
  await expect(playAnswer("你好", profile)).resolves.toBe("none");
  const stopped = new AbortController();
  stopped.abort();
  await expect(playAnswer("你好", profile, stopped.signal)).resolves.toBe("none");
});
