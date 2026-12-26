// Typed answers in lessons: a meaning in English, or pinyin with its tone.
// Pure functions, shared with the phone app by `npm run sync`.

/** Lowercase, straight quotes, letters, digits and single spaces only. */
export function foldAnswer(raw: string): string {
  return raw
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[‘’ʼ`´]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/'/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const DIGITS: Record<string, string> = {
  一: "1", 二: "2", 三: "3", 四: "4", 五: "5", 六: "6", 七: "7", 八: "8", 九: "9", 十: "10",
};

/** Expand the first parenthesis group in a form, recursively. */
function expandGroups(text: string): string[] {
  const m = /\(([^()]*)\)/.exec(text);
  if (!m) return [text];
  const inside = m[1].trim();
  const removed = text.slice(0, m.index) + " " + text.slice(m.index + m[0].length);
  const unwrapped = text.slice(0, m.index) + " " + inside + " " + text.slice(m.index + m[0].length);
  const out = expandGroups(removed);
  if (inside.includes("=")) out.push(inside.slice(inside.indexOf("=") + 1));
  else if (inside.includes(",")) out.push(...inside.split(","));
  else out.push(...expandGroups(unwrapped));
  return out;
}

/** Split on ; , and / outside parentheses. */
function splitTop(text: string): string[] {
  const out: string[] = [];
  let depth = 0,
    cur = "";
  for (const ch of text) {
    if (ch === "(") depth++;
    if (ch === ")") depth = Math.max(0, depth - 1);
    if (!depth && /[;,/]/.test(ch)) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

const LEADING = /^(to|be|a|an|the) /;

/**
 * Every folded answer that counts for a meaning: each sense, the inside of a
 * parenthesis as the course writes it, without a leading to/be/a/the, plus a
 * plural -s, and the digit for 一 to 十.
 */
export function acceptedMeanings(meaning: string, hanzi?: string): string[] {
  const forms = new Set<string>();
  const add = (f: string) => {
    const x = foldAnswer(f);
    if (!x) return;
    forms.add(x);
    forms.add(`${x}s`);
    let bare = x;
    for (let k = 0; k < 2 && LEADING.test(bare); k++) {
      bare = bare.replace(LEADING, "");
      if (bare) {
        forms.add(bare);
        forms.add(`${bare}s`);
      }
    }
  };
  // The whole gloss as written counts too ("good; well", "to be am is are").
  add(meaning);
  add(meaning.replace(/\([^()]*\)/g, " "));
  for (const piece of splitTop(meaning))
    for (const form of expandGroups(piece)) for (const part of form.split(/[;,/]/)) add(part);
  if (hanzi && DIGITS[hanzi]) forms.add(DIGITS[hanzi]);
  return [...forms];
}

/** Particles and grammar words have no meaning to type; they're asked another way. */
export function isTypeableMeaning(meaning: string): boolean {
  return !/particle|plural/i.test(meaning) && !meaning.trim().startsWith("(in ");
}

/** Damerau distance (optimal string alignment). */
export function editDistance(a: string, b: string): number {
  const x = Array.from(a),
    y = Array.from(b);
  const d = Array.from({ length: x.length + 1 }, (_, i) =>
    Array.from({ length: y.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i <= x.length; i++)
    for (let j = 1; j <= y.length; j++) {
      const cost = x[i - 1] === y[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && x[i - 1] === y[j - 2] && x[i - 2] === y[j - 1])
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[x.length][y.length];
}

const typoAllowance = (form: string) => {
  const n = form.replace(/ /g, "").length;
  if (/^\d+$/.test(form) || n <= 3) return 0;
  return n <= 8 ? 1 : 2;
};

/**
 * A typed meaning is right when it matches an accepted form, or is a small typo
 * of one (1 edit for 4–8 letters, 2 for 9+). An exact other taught meaning is
 * wrong, and so is a typo that sits as close to another taught meaning.
 * Digits must be exact.
 */
export function checkMeaning(value: string, accept: string[], reject: string[] = []): boolean {
  const v = foldAnswer(value);
  if (!v) return false;
  if (accept.includes(v)) return true;
  if (reject.includes(v) || /^\d+$/.test(v)) return false;
  let best = Infinity;
  for (const a of accept) {
    const allow = typoAllowance(a);
    if (!allow) continue;
    const dist = editDistance(v, a);
    if (dist <= allow) best = Math.min(best, dist);
  }
  if (best === Infinity) return false;
  return !reject.some((r) => editDistance(v, r) <= best);
}

// ---- Pinyin ----

const MARK_TONE: Record<string, number> = { "\u0304": 1, "\u0301": 2, "\u030c": 3, "\u0300": 4 };

/**
 * Letters without tone marks (ü kept; v and u: read as ü) and the tones found,
 * from marks or digits. 5 or 0 is the neutral tone.
 */
export function parsePinyin(raw: string): { letters: string; tones: number[] } {
  const text = raw.toLowerCase().replace(/u:/g, "ü").replace(/v/g, "ü").normalize("NFD");
  let letters = "";
  const tones: number[] = [];
  for (const ch of text) {
    if (MARK_TONE[ch]) tones.push(MARK_TONE[ch]);
    else if (/[1-5]/.test(ch)) tones.push(+ch);
    else if (ch === "0") tones.push(5);
    else if (/[a-z\u0308]/.test(ch)) letters += ch;
  }
  return { letters: letters.normalize("NFC"), tones };
}

const toned = (tones: number[]) => tones.filter((t) => t !== 5);

/**
 * "right" when letters and tone match; "tone" when only the tone is wrong or
 * missing; "wrong" otherwise. A neutral-tone target takes no mark (or 5/0).
 */
export function checkPinyin(value: string, target: string): "right" | "tone" | "wrong" {
  const v = parsePinyin(value),
    t = parsePinyin(target);
  if (!v.letters || v.letters !== t.letters) return "wrong";
  const a = toned(v.tones),
    b = toned(t.tones);
  return a.length === b.length && a.every((x, i) => x === b[i]) ? "right" : "tone";
}

const MARKS: Record<string, string[]> = {
  a: ["ā", "á", "ǎ", "à"],
  e: ["ē", "é", "ě", "è"],
  i: ["ī", "í", "ǐ", "ì"],
  o: ["ō", "ó", "ǒ", "ò"],
  u: ["ū", "ú", "ǔ", "ù"],
  ü: ["ǖ", "ǘ", "ǚ", "ǜ"],
};

/** Remove tone marks, keeping ü. */
export function stripTones(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300\u0301\u0304\u030c]/g, "")
    .normalize("NFC");
}

/**
 * Put tone n on the last syllable typed: on a or e first, on the o of "ou",
 * otherwise on the last vowel. 5 or 0 leaves it unmarked (neutral).
 */
export function applyTone(text: string, n: number): string {
  const plain = stripTones(text).replace(/v/g, "ü").replace(/u:/g, "ü");
  const at = Math.max(plain.lastIndexOf(" "), plain.lastIndexOf("'")) + 1;
  const head = plain.slice(0, at),
    syl = plain.slice(at);
  if (n < 1 || n > 4) return head + syl;
  const lower = syl.toLowerCase();
  let i = lower.search(/[ae]/);
  if (i < 0) i = lower.indexOf("ou");
  if (i < 0) {
    for (let k = lower.length - 1; k >= 0; k--)
      if ("aeiouü".includes(lower[k])) {
        i = k;
        break;
      }
  }
  if (i < 0) return head + syl;
  const mark = MARKS[lower[i]][n - 1];
  const out = syl.slice(0, i) + (syl[i] === lower[i] ? mark : mark.toUpperCase()) + syl.slice(i + 1);
  return head + out;
}
