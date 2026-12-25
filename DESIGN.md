---
name: Kiyo 清
description: The Night Press. A night-time Chinese type workshop where each lesson is set in type and printed into your record, with Sayo at the bench.
colors:
  ground: "#10151d"
  walnut: "#3a2a1e"
  walnut-2: "#4a3626"
  well: "#20160f"
  stock: "#ece5d6"
  paper: "#f3ede1"
  paper-2: "#e6dccb"
  paper-3: "#d3c8b2"
  field: "#fbf8f1"
  ink: "#1c2633"
  ink-2: "#3b4656"
  hue: "#234d94"
  hue-soft: "#dfe7f5"
  hue-face-2: "#c9d6ee"
  hue-shoulder: "#9fb2d6"
  hue-side: "#6f84ad"
  hue-edge: "#16336a"
  on-hue: "#f4f0e6"
  focus: "#8fb1ff"
  sound: "#8a4e0c"
  good: "#11634d"
  good-soft: "#dcefe7"
  good-face-2: "#c4e2d5"
  miss-ink: "#7c2430"
  miss-face: "#f7e9e4"
  miss-face-2: "#ecd4cc"
  miss-wash: "#f6ecd9"
  seal: "#a8323e"
  seal-soft: "#f0a7ae"
  type-face: "#f1ebdf"
  type-face-2: "#ddd3c0"
  type-shoulder: "#b9ad96"
  type-side: "#8f8470"
  tag-wash: "#f4e3c8"
  tag-ink: "#6e3708"
  highlight: "#fbf9f4"
  shadow: "#06080c"
typography:
  display:
    fontFamily: "'Besley', 'Noto Serif SC', Georgia, serif"
    fontSize: "calc(36 * var(--u))"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "-0.02em"
  question:
    fontFamily: "'Besley', 'Noto Serif SC', Georgia, serif"
    fontSize: "calc(40 * var(--u))"
    fontWeight: 700
    lineHeight: 1.1
  reading:
    fontFamily: "'Besley', 'Noto Serif SC', Georgia, serif"
    fontSize: "20px"
    fontWeight: 400
    lineHeight: 1.45
  pinyin:
    fontFamily: "'Instrument Sans Variable', 'Noto Serif SC', sans-serif"
    fontSize: "22px"
    fontWeight: 600
  han:
    fontFamily: "'Noto Serif SC', serif"
    fontWeight: 600
  label:
    fontFamily: "'Besley', 'Noto Serif SC', Georgia, serif"
    fontSize: "16px"
    fontWeight: 600
rounded:
  proof: "3px"
  control: "4px"
  block: "6px"
  case: "10px"
  bubble: "12px"
spacing:
  unit: "clamp(0.78px, 0.0625vw, 1.6px)"
  gutter-desktop: "48px"
  gutter-phone: "12px"
components:
  button-primary:
    backgroundColor: "{colors.hue}"
    textColor: "{colors.on-hue}"
    rounded: "{rounded.control}"
    padding: "0 26px"
    height: "56px"
  button-quiet:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "0 26px"
  answer-slug:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "0 18px"
    height: "76px"
  type-block:
    backgroundColor: "{colors.type-face}"
    textColor: "{colors.ink}"
    rounded: "{rounded.block}"
  proof-sheet:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.proof}"
  bubble:
    backgroundColor: "{colors.stock}"
    textColor: "{colors.ink}"
    rounded: "{rounded.bubble}"
---

<!-- v3 (The Night Press), 24 Dec 2026. -->

# Design System: Kiyo 清

## Overview

**Creative North Star: "The Night Press"**

Kiyo is a Chinese type workshop at night. Today is a proof sheet laid on a walnut bench in front of the type racks. A lesson takes the next character out of the type case, sets it in the composing stick, tests it, and prints it into your record with a 清 seal. Sayo works the bench beside you.

The reference for every value in this file is the v3 prototype.

Key characteristics:
- Chinese leads, pinyin follows and English supports. Every character on a type block is drawn from stroke data, never set as a font glyph.
- Two surfaces. The night (ground, walnut, the painted bench) holds the world. The paper (proof, slugs, the desk sheet) holds the work.
- One action colour per section (KEEP K6: "for all" pages). Press blue (`hue`) for Today, Read, the library, Progress, Search and Settings. Amber for Listen and Media. Violet (her hair) for Speak, HSK, Practice and Review. Green means right, the miss reds mean a wrong choice, and the seal red marks what is printed. Each colour has one job.
- Real progress only. The tray, seals, recap and "comes back tomorrow" come from saved evidence, never from sample numbers.

What carries forward from v2 unchanged: the learning rules, Sayo's approved art and recorded voice, the evening note's behaviour, cloud sync, the signature and icon art, and the storage names `tingjian-v1` and `tingjian-*`.

## Colors

- **Night** (`ground`, `walnut`, `walnut-2`, `well`): the page ground, the bench furniture (the lesson header, the composing stick, the type case) and the empty cell wells.
- **Paper** (`paper`, `paper-2`, `paper-3`, `field`, `stock`): proof sheets, the desk sheet, the pinyin field and Sayo's bubble.
- **Ink** (`ink`, `ink-2`): reading text and secondary text on paper. Use `stock` for text on the night.
- **Section hue** (`hue` family): the action colour. It covers primary buttons, the raised next block, the selected answer, links, the progress fill and today's character. Blue is the default and is the value set here. Each route maps its own hue the way `src/night.css` does today (`data-route`): amber for Listen and Media, violet for Speak, HSK, Practice and Review. Each section hue builds the same 6-step metal ramp (soft, face-2, shoulder, side, edge, on-hue), and every step must keep the text on top at 4.5:1. Teal and the miss reds are never section hues.
- **Sound** (`sound`): pinyin, everywhere. It is never used for actions.
- **Verdicts**: right is `good` on `good-soft`. A wrong pick is `miss-ink` on the `miss-face` gradient. The miss explanation sits on `miss-wash`. A verdict always carries words, and colour alone never decides it.
- **Seal** (`seal`, `seal-soft`): printed and met marks, the 清 seal, the 明 "tomorrow" tags, and the bench stamps.
- **Type metal** (`type-*`): the faces, shoulders and sides of unlearned and met blocks.

The meaningful colour rule from v2 stands: state colour always comes with text, and a Sayo reaction is never evidence.

## Typography

- **Besley** (roman only, never italic) for all Latin: greeting, questions, buttons, reading text and labels. Load weights 400 to 700.
- **Noto Serif SC** for Chinese. **Pinyin** never uses Besley: Besley's tone-marked vowels are wrong: its ī draws the macron off to the side, and it lacks ǐ and ǚ. Pinyin is set in **Instrument Sans** (installed, from v2). It was the one face that drew every tone mark correctly in the app; the self-hosted Noto subset offset the macron too. The `py` stack is `"Instrument Sans Variable", "Noto Serif SC", sans-serif`. Tone colours stay where the learner has them on, as a learning setting carried from v2, darkened for paper.
- **Type blocks** draw characters from hanzi-writer stroke paths (`strokes.js` in the prototype, the same data as `src/hanzi.ts`). This includes the prompt tile, answer choices, the tray, the comparison tiles and the print.
- **Sizes**: reading text is at least 20px on desktop and 18px on phone. Secondary text and buttons are at least 16px, and labels at least 14px. Fluid sizes use the `--u` unit and clamp at the floor, so a scaled label is written as `max(14px, calc(15 * var(--u)))`.
- **Headings** use `text-wrap: balance`. Phrases that must stay together use `.nw` (nowrap), for example "lesson 1 of 8", "5 strokes" and "五 wǔ, five.".
- **No eyebrow labels** above headings. Lesson meta sits under the title.

## Layout

- **Unit.** `--u: clamp(0.78px, 0.0625vw, 1.6px)` scales the world with the window. Phones set `--u: 1px`.
- **Today, desktop.** A three-column bench: the proof sheet on the left (calc(620u)), the type case in the middle, tilted on a 34° rotateX, and Sayo's slot on the right. The art backdrop is `bench.jpg`, cover, fixed.
- **Today, phone.** The proof sheet, then the case, then Sayo's line in the page flow, then the Met / 明 legend. The tab bar is solid (`ground`), and nothing sits under it at 390×844.
- **The lesson.** A sticky walnut header holds "Save & exit", the progress bar and "n / 4". Below it, the composing stick and the proof card are top-aligned at desktop sizes, with Sayo in the right gutter. On phone they stack, Sayo sits beside the stick, and her line sits in the flow below the card.
- **The finish.** One proof card holds the print, the 清 seal anchored on the glyph, the step recap (2×2 on desktop, one column on phone) and "Back to Today". On phone, Sayo takes the bottom-right corner and the button sits on the left.
- **Nav.** Today, Read, Listen, Speak, More, the same on desktop and phone. More opens "Your study desk", a modal sheet of 10 tiles in two columns (one on phone).
- **Short screens.** After a verdict, the page scrolls just enough to show Continue. The header stays sticky.

## Elevation & depth

Depth is physical, from the type metal. Blocks and slugs have an inset shoulder at the bottom and a side band below (`0 -3px 0 shoulder inset, 0 6px 0 side`). Proof sheets cast one soft drop shadow. There is no glow, no glass and no gradient text. The only gradients are the paper's own soft radial falloff and the metal faces.

## Components

- **Primary button.** Press blue, 56px tall, 18px Besley 700, nowrap. It scales to 0.97 on press (160ms). On fine pointers, hover deepens the shadow.
- **Quiet button.** Transparent, with a 1.5px ink rule. Disabled: dashed rule, ink-2 text and a status label ("Pinyin shown"). It is hidden once it no longer applies.
- **Answer slug.** 76px rows (56px on phone) with a key badge 1 to 4. States:
  - selected: press blue, lifted 4px (it snaps when chosen by keyboard)
  - right: good
  - wrong pick: miss
  - others after a verdict: faded to 0.3
- **Verdict.** It prints on the proof.
  - Right: a two-stroke tick and the meaning, then "Read without help.", "Counted without help." or "With pinyin this time.".
  - Miss: an explanation written for that step, then a "Your choice" / "The answer" pair as equal 96px type blocks with pinyin and meaning, then "Replay 二".
- **The All characters wall (Read).** Its 1,078 cells use the Chinese face (Noto Serif SC), not stroke data. Drawing every cell would fetch 1,078 stroke files on one screen, so the stroke drawing starts when a cell is opened (the character sheet). This is the one place a block is set as a font glyph.
- **Type case.** 5×2 cells on walnut. States:
  - met: a seal dot
  - raised: the next block, in blue, lifted
  - next: ghosted
  - sealed: tomorrow's character under a 明 seal
  - again: a 明 corner tag on a character missed today
- **Sayo's bubble.** Chinese line (24px, 20px on phone), then pinyin (18px), then English (18px), then "Hear Sayo". On desktop it floats above her. On phone it sits in the page flow.
- **Desk sheet.** A native `<dialog>` on paper. Tiles carry a Chinese mark plus the word. Esc closes it and focus returns to More.
- **Browser surfaces.** Text selection uses `hue-face-2` with ink. The caret is press blue. Scrollbars are walnut on ground.

## Motion

The motion contract below was checked against an emil-style motion review.

- Two eases: E is `cubic-bezier(0.23, 1, 0.32, 1)` for arrivals, and M is `cubic-bezier(0.77, 0, 0.175, 1)` for travel. Use transforms and opacity only.
- Timings:
  - Today arrival: proof 240ms, raised block 280ms, bubble 180ms.
  - 四 flight from case to stick: 280ms with M, a FLIP shared element.
  - Step change: dim to 0.35, swap, rise back over 110ms out and 180ms in. The stage never empties. Input waits until the step lands.
  - Verdict: 180ms. Tick strokes: 140ms each.
  - Wrong-answer block travel: 220ms with M.
  - Print and seal: about 600ms in total.
- Keyboard picks never animate.
- Sayo:
  - She crossfades between whole poses in 160ms.
  - She follows the caret while you type (atan2: x cos·6, y sin·3, rotation cos·2.5, over 1s), and recentres 100ms after the field blurs.
  - She leans toward the pointer with the live app's numbers (≤5°, ≤6px, lerp 0.12) on fine pointers only.
  - After 45s idle she rests. The first input brings a noticing beat.
- Reduced motion: every element lands in its final state with no tween. Colour and shadow fades stay. Sayo doesn't move.
- The page reveals only once the bench art and fonts have loaded, so the first frame is the finished scene.

## Sayo

Unchanged from v2: her approved art in `public/mascot/`, her one recorded voice and lines (`src/sayo-lines.ts`), her persona (brief, exact, never shaming), and the Show Sayo and Animate Sayo settings. In v3 her reactions map to the lesson as follows:
- start: 从这儿开始
- meet: 看清楚
- thinking and the miss: 想一想
- pinyin shown: 这次有帮手, then 下次不看提示 after a supported right answer
- right: 对了
- finish and after: 这一课拿下了

A layered Sayo (head, eyes and hands as separate pieces) plays the watch and peek poses; the other poses move whole.

**K8 charm, kept.** Sayo leans toward the pointer. Clicking empty bench (never a control, text or the lesson) stamps a seal with a character you've already met.

## Do and don't

**Do**
- Draw characters from stroke data.
- Keep one action colour per section (K6).
- Show what was missed and when it comes back.
- Keep every feature in a home (see the parity table in `specs/001-v3-night-press/spec.md`).
- Respect reduced motion and the keyboard.

**Don't**
- No italic, no eyebrows, no glow, no glass, no gradient text and no confetti.
- No sample numbers presented as real.
- Never put text under the tab bar or Sayo over a control.
- Never rename `tingjian-v1` or the `tingjian-*` keys, and never show "Tingjian" or "Ado" in the app.
- Never change Sayo's approved design or voice without the owner.
