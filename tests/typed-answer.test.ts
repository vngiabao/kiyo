import { describe, expect, it } from "vitest";
import { baseCharacters, characters, readingLessons } from "../src/hanzi";
import { meaningKeys } from "../src/content";
import {
  acceptedMeanings,
  applyTone,
  checkMeaning,
  checkPinyin,
  foldAnswer,
  isTypeableMeaning,
  parsePinyin,
  stripTones,
} from "../src/typed-answer";

const lessonOf = (hanzi: string) => readingLessons.find((l) => l.phrases.includes(`c:${hanzi}`))!.id;
/** The senses a learner might type, read straight from the course's gloss. */
const sensesOf = (meaning: string) => {
  const out = [meaning, ...meaning.replace(/\([^()]*\)/g, " ").split(/[;,/]/)];
  for (const [, inside] of meaning.matchAll(/\(([^()]*)\)/g)) {
    if (inside.includes("=")) out.push(inside.slice(inside.indexOf("=") + 1));
    else if (inside.includes(",")) out.push(...inside.split(","));
    else out.push(...meaning.replace(`(${inside})`, inside).split(/[;,/]/));
  }
  return out.map((s) => s.trim()).filter(Boolean);
};

describe("typed meanings", () => {
  it("covers all 66 course characters", () => {
    expect(baseCharacters).toHaveLength(66);
    expect(readingLessons.flatMap((l) => l.phrases)).toHaveLength(66);
  });
  it("accepts every listed sense of every course character, with its lesson's reject list", () => {
    let checked = 0;
    const wrong: string[] = [];
    for (const c of baseCharacters) {
      if (!isTypeableMeaning(c.meaning)) continue;
      const { accept, reject } = meaningKeys(c.hanzi, lessonOf(c.hanzi));
      for (const sense of sensesOf(c.meaning))
        for (const typed of [sense, sense.toUpperCase(), `  ${sense}  `, sense.replace(/^(to|be|a|an|the) /i, "")]) {
          checked++;
          if (!checkMeaning(typed, accept, reject)) wrong.push(`${c.hanzi}: "${typed}"`);
        }
    }
    expect(wrong).toEqual([]);
    expect(checked).toBeGreaterThan(400);
  });
  it("only particles and grammar words are left untyped", () => {
    const untyped = baseCharacters.filter((c) => !isTypeableMeaning(c.meaning)).map((c) => c.hanzi);
    expect(untyped.sort()).toEqual(["了", "们", "吗", "的"].sort());
  });
  it("takes a digit for 一 to 十, exactly", () => {
    "一二三四五六七八九十".split("").forEach((h, i) => {
      const { accept, reject } = meaningKeys(h, "read-1");
      expect(checkMeaning(String(i + 1), accept, reject), h).toBe(true);
      expect(checkMeaning(String(i + 2), accept, reject), h).toBe(false);
    });
  });
  it("forgives a small typo, never on short words, never towards another taught meaning", () => {
    const keys = (h: string) => meaningKeys(h, lessonOf(h));
    expect(checkMeaning("mountian", keys("山").accept, keys("山").reject)).toBe(true);
    expect(checkMeaning("woood", keys("木").accept, keys("木").reject)).toBe(true);
    // "tre" is one edit from "tree", but also from "are" (是), so it isn't guessed.
    expect(checkMeaning("tre", keys("木").accept, keys("木").reject)).toBe(false);
    expect(checkMeaning("sum", keys("日").accept, keys("日").reject)).toBe(false);
    // 来 "come" and 家 "home" are one edit apart: each is wrong for the other.
    expect(checkMeaning("home", keys("来").accept, keys("来").reject)).toBe(false);
    expect(checkMeaning("come", keys("家").accept, keys("家").reject)).toBe(false);
    expect(checkMeaning("water", keys("火").accept, keys("火").reject)).toBe(false);
    expect(checkMeaning("", keys("火").accept, keys("火").reject)).toBe(false);
  });
  it("reads parentheses the way the course writes them", () => {
    expect(acceptedMeanings("to be (am, is, are)")).toEqual(expect.arrayContaining(["to be", "be", "am", "is", "are"]));
    expect(acceptedMeanings("at; in; (be) doing")).toEqual(expect.arrayContaining(["at", "in", "doing", "be doing"]));
    expect(acceptedMeanings("companion (朋友 = friend)")).toEqual(expect.arrayContaining(["companion", "friend"]));
    expect(acceptedMeanings("woods; Lin (surname)")).toEqual(expect.arrayContaining(["woods", "lin"]));
    expect(acceptedMeanings("mouth; opening")).toEqual(expect.arrayContaining(["mouths", "openings", "mouth opening"]));
  });
  it("folds case, quotes, punctuation and spaces", () => {
    expect(foldAnswer("  Good,  WELL! ")).toBe("good well");
    expect(foldAnswer("don’t")).toBe("dont");
  });
  it("robustness: every listed sense of all characters is accepted by its own keys", () => {
    expect(characters.length).toBeGreaterThan(1000);
    const wrong: string[] = [];
    for (const c of characters) {
      if (!isTypeableMeaning(c.meaning)) continue;
      const accept = acceptedMeanings(c.meaning, c.hanzi);
      for (const sense of sensesOf(c.meaning)) if (foldAnswer(sense) && !checkMeaning(sense, accept)) wrong.push(`${c.hanzi}: ${sense}`);
    }
    expect(wrong).toEqual([]);
  });
});

describe("typed pinyin", () => {
  it("takes marks, digits, keyboard diacritics and any case", () => {
    for (const v of ["shí", "shi2", "SHÍ", "shi\u0301", " shí "]) expect(checkPinyin(v, "shí"), v).toBe("right");
  });
  it("right letters with a wrong or missing tone is a tone miss", () => {
    expect(checkPinyin("shi", "shí")).toBe("tone");
    expect(checkPinyin("shi4", "shí")).toBe("tone");
    expect(checkPinyin("shì", "shí")).toBe("tone");
    expect(checkPinyin("si2", "shí")).toBe("wrong");
    expect(checkPinyin("", "shí")).toBe("wrong");
  });
  it("reads v and u: as ü, and keeps nu apart from nü", () => {
    for (const v of ["nǚ", "nv3", "nu:3", "nü3"]) expect(checkPinyin(v, "nǚ"), v).toBe("right");
    expect(checkPinyin("nu3", "nǚ")).toBe("wrong");
  });
  it("a neutral tone takes no mark, or 5 or 0", () => {
    for (const v of ["ma", "ma5", "ma0"]) expect(checkPinyin(v, "ma"), v).toBe("right");
    expect(checkPinyin("mā", "ma")).toBe("tone");
  });
  it("places tone marks by the rules", () => {
    expect(applyTone("ma", 1)).toBe("mā");
    expect(applyTone("hao", 3)).toBe("hǎo");
    expect(applyTone("gou", 3)).toBe("gǒu");
    expect(applyTone("liu", 4)).toBe("liù");
    expect(applyTone("gui", 4)).toBe("guì");
    expect(applyTone("nü", 3)).toBe("nǚ");
    expect(applyTone("lv", 4)).toBe("lǜ");
    expect(applyTone("shí", 4)).toBe("shì");
    expect(applyTone("ma", 5)).toBe("ma");
    expect(applyTone("ni hao", 3)).toBe("ni hǎo");
    expect(stripTones("nǚ hǎo")).toBe("nü hao");
    expect(parsePinyin("Lǜ")).toEqual({ letters: "lü", tones: [4] });
  });
  it("the tone keys can type every course character's pinyin", () => {
    for (const c of baseCharacters) {
      const typed = applyTone(stripTones(c.pinyin), c.tones[0]);
      expect(typed, c.hanzi).toBe(c.pinyin);
      expect(checkPinyin(typed, c.pinyin), c.hanzi).toBe("right");
    }
  });
});
