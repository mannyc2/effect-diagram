/**
 * Text set as runs of fonts: words of a label in their own font and colour, a family that stands in for what another
 * lacks, lines filled as a browser fills them, cut to one line or to a number of lines, and what is never cut.
 *
 * Every width is worked out by hand from a made face: at 10 px a letter is 10 px wide, a space 5 and an ellipsis 10.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Look from "effect-diagram/Look"
import * as Scene from "effect-diagram/Scene"
import * as Svg from "effect-diagram/Svg"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Predicate from "effect/Predicate"
import * as String from "effect/String"

/** A face of letters `wide` tenths of an em, spaces of half an em, that has the characters `has` says (all unless given). */
const face = (wide = 10, has?: (cp: number) => boolean): Text.Table => ({
  unitsPerEm: 10,
  ascent: 8,
  descent: -2,
  advance: (cp) => (cp === 0x20 ? 5 : wide),
  has
})

/** Latin letters and digits, and the punctuation of ASCII. */
const ascii = (cp: number): boolean => cp < 0x7f
/** A family with a bold of its own, 12 tenths wide. */
const own: Text.Table = { ...face(10, ascii), cut: (weight) => face(weight > 500 ? 12 : 10, ascii) }
const tables = new Map([
  ["Own", own],
  ["Han", face(20, (cp) => cp >= 0x4e00 && cp < 0xa000)],
  ["Marks", face(15, (cp) => cp === 0x2764)],
  ["Hebrew", face(10, (cp) => cp >= 0x590 && cp < 0x600)],
  ["Emoji", face(30, (cp) => cp >= 0x1f300 || cp === 0x2764)]
])
const measure = Text.fromTables(tables)
const font: Text.Font = { family: "Own", size: 10, lineHeight: 1.5 }
const linesOf = (text: Text.Run["text"], maxWidth: number, how: Partial<Text.Run> = {}) =>
  measure({ text, font, maxWidth, ...how }).lines

describe("where a line ends", () => {
  it("evens a label's lines, and fills a paragraph's one after another", () => {
    // Filled at 75: aaaa b c is 40 + 5 + 10 + 5 + 10 = 70. Evened, both lines are 55.
    expect(linesOf("aaaa b c dddd", 75)).toEqual(["aaaa b", "c dddd"])
    expect(linesOf("aaaa b c dddd", 75, { wrap: "fill" })).toEqual(["aaaa b c", "dddd"])
  })

  // Each `|` is a place where Chrome ends a line, a space's own place after it.
  for (
    const marked of [
      "a |cat, |on |a |mat.",
      "two  |spaces",
      "a sun-|lit, |wide-|angle |shot",
      "cfg |-1, |not |3-|4",
      "file_name/of.safetensors",
      "why?|because",
      "hair|\u{2014}|red",
      "10\u{2013}|20 |steps\u{2026}|done",
      "f(x) |and |(a),|(b)",
      "\u{4e00}|\u{53ea}|\u{732b}\u{ff0c}|\u{5750}|\u{7740}\u{3002}",
      "\u{300c}\u{732b}\u{300d}|cat",
      // Half-width: ｶﾞ|ｲ|ﾄﾞ, a voiced sign with its letter.
      "\u{ff76}\u{ff9e}|\u{ff72}|\u{ff84}\u{ff9e}"
    ]
  ) {
    it(`fills lines as Chrome does: ${marked}`, () => {
      const text = String.replaceAll(marked, "|", "")
      const pieces = String.split(String.replaceAll(marked, / (?!\|| )/gu, " |"), "|")
      /** Each start of the text that ends where a line may, without the spaces it ends in. */
      const starts = Array.map(pieces, (_, i) => String.trimEnd(Array.join(Array.take(pieces, i + 1), "")))
      const widest = Number.ReducerMax.combineAll(Array.map(pieces, (p) => String.trimEnd(p).length))
      for (let room = widest; room <= text.length; room++) {
        const [first] = Text.wrap({ text, font, maxWidth: room, wrap: "fill" }, String.length)
        const most = Array.findLast(starts, (s) => s.length <= room)
        expect(first, `${room} characters wide`).toBe(Predicate.isTagged(most, "Some") ? most.value : undefined)
      }
    })
  }

  it("cuts a word too wide for a paragraph's line anywhere, with no hyphen", () => {
    expect(linesOf("one incomprehensible", 70, { wrap: "fill" })).toEqual(["one", "incompr", "ehensib", "le"])
    expect(linesOf("one\n\ntwo", 70, { wrap: "fill" })).toEqual(["one", "", "two"])
  })

  it("cuts a label's word three characters from its ends at least, an emoji of several code points among them", () => {
    const emoji = [
      // A rainbow flag, a family of three, and three of one: 14, 14 and 42 px of the bundled face, which has none.
      ["\u{1f3f3}\u{fe0f}\u{200d}\u{1f308}", 10],
      ["\u{1f468}\u{200d}\u{1f469}\u{200d}\u{1f467}", 10],
      ["\u{1f389}\u{1f389}\u{1f389}", 30]
    ] as const
    for (const [text, maxWidth] of emoji) {
      expect(Text.measureBuiltin({ text, font: { family: "Geist ED", size: 14 }, maxWidth }).lines).toEqual([text])
    }
    // Six may be cut in the middle, and there alone.
    const three = "\u{1f389}\u{1f389}\u{1f389}"
    expect(linesOf(three + three, 45)).toEqual([`${three}-`, three])
  })

  it("cuts no character in two that is several code points: a letter and its marks, an emoji, a flag", () => {
    const family = "\u{1f468}\u{200d}\u{1f469}\u{200d}\u{1f467}"
    const accented = "e\u{301}"
    const french = "\u{1f1eb}\u{1f1f7}"
    const german = "\u{1f1e9}\u{1f1ea}"
    // Beside them a thumb with a skin's tone, and a heart told to be an emoji.
    for (const one of [family, accented, french, "\u{1f44d}\u{1f3fd}", "\u{2764}\u{fe0f}"]) {
      // A paragraph's line has one at least, however narrow.
      expect(linesOf(one + one, 1, { wrap: "fill" })).toEqual([one, one])
      // A label's has three on either side: six are cut in the middle where three and a hyphen fit, and five never.
      const three = String.repeat(one, 3)
      const { width } = measure({ text: `${three}-`, font })
      expect(linesOf(three + three, width)).toEqual([`${three}-`, three])
      expect(linesOf(String.repeat(one, 5), width)).toEqual([String.repeat(one, 5)])
    }
    expect(linesOf(french + german + french, 1, { wrap: "fill" })).toEqual([french, german, french])
    // At 80 px, seven letters and a hyphen would fit; three stay on the second line.
    expect(linesOf(`aaaaa${accented}bc`, 75)).toEqual(["aaaaa-", `${accented}bc`])
  })

  it("puts one character on each line of a paragraph that is narrower than any", () => {
    expect(linesOf("ab c", 0, { wrap: "fill" })).toEqual(["a", "b", "c"])
  })

  it("makes no line of the spaces a paragraph starts with, and keeps them where a word fits beside them", () => {
    // Two spaces are 10 px, and four letters 40.
    expect(linesOf("  abcd", 45, { wrap: "fill" })).toEqual(["abcd"])
    expect(linesOf("  abcd", 50, { wrap: "fill" })).toEqual(["  abcd"])
  })

  it("cuts a label of half-width katakana between any two, with no hyphen, and keeps a Korean word whole", () => {
    // ﾊﾝｶｸｶﾀｶﾅﾃｽﾄ: eleven letters of 10 px, four a line.
    expect(linesOf("ﾊﾝｶｸｶﾀｶﾅﾃｽﾄ", 45)).toEqual(["ﾊﾝｶｸ", "ｶﾀｶﾅ", "ﾃｽﾄ"])
    // 재밌다ㅋㅋ: five letters, too few to be cut in two.
    expect(linesOf("재밌다ㅋㅋ", 45)).toEqual(["재밌다ㅋㅋ"])
  })

  it("starts no line with an ideographic space or a half-width closing sign, in a label or a paragraph", () => {
    for (const wrap of ["balance", "fill"] as const) {
      // 東京 + space + 太郎 at two characters a line: the space stays with 京, so 東 has a line to itself.
      expect(linesOf("東京\u{3000}太郎", 20, { wrap })).toEqual(["東", "京\u{3000}", "太郎"])
      // ｱ｢ｲ｣､ｳ｡ at four: ｲ with all three of its signs, and ｳ with its full stop.
      expect(linesOf("ｱ｢ｲ｣､ｳ｡", 40, { wrap })).toEqual(["ｱ", "｢ｲ｣､", "ｳ｡"])
    }
  })

  it("starts no line of a paragraph with a mark on the character before it, which takes no room", () => {
    const text = "か\u{3099}き\u{3099}"
    // Counted as characters, marks too, three a line: か and its mark, and き only with its own.
    expect(Text.wrap({ text, font, maxWidth: 3, wrap: "fill" }, String.length)).toEqual(["か\u{3099}", "き\u{3099}"])
    // In a font, two letters of 10 px.
    expect(measure({ text, font }).width).toBe(20)
  })

  it("keeps the spaces typed inside a line, and leaves out those at its end", () => {
    // Two spaces are 10 px: a  b is 30, and with c 45.
    const box = measure({ text: "a  b  c", font, maxWidth: 40, wrap: "fill" })
    expect(box.lines).toEqual(["a  b", "c"])
    expect(box.widths).toEqual([30, 10])
  })

  it("measures a long word by its length in a paragraph too, and only as much as three lines take", () => {
    const measured = (n: number, how: Partial<Text.Run>): number => {
      let total = 0
      Text.wrap({ text: String.repeat("a", n), font, maxWidth: 30, ...how }, (s) => {
        total += s.length
        return s.length
      })
      return total
    }
    expect(measured(8000, { wrap: "fill" }) / measured(1000, { wrap: "fill" })).toBeLessThan(12)
    // The whole is measured a few times over, never once a line.
    expect(measured(8000, { wrap: "fill", maxLines: 3 })).toBeLessThan(5 * 8000)
  })
})

describe("what is left out", () => {
  it("cuts a single line where it and the ellipsis fit, and says so", () => {
    // portrai… is 80 px, portrait… 90.
    expect(measure({ text: "portrait of a fox", font, maxWidth: 80, wrap: "none" }))
      .toMatchObject({ lines: ["portrai…"], widths: [80], truncated: true })
    expect(measure({ text: "portrait", font, maxWidth: 80, wrap: "none" }))
      .toMatchObject({ lines: ["portrait"], widths: [80], truncated: false })
  })

  it("writes what it is told to where words are left out, also nothing", () => {
    expect(linesOf("portrait of a fox", 80, { wrap: "none", ellipsis: "..." })).toEqual(["portr..."])
    expect(linesOf("portrait of a fox", 80, { wrap: "none", ellipsis: "" })).toEqual(["portrait"])
  })

  it("fills the last line that is kept, and says that words are missing", () => {
    // one two is 65, and three would make it 120. three f… is 75, three fo… 85.
    expect(measure({ text: "one two three four five", font, maxWidth: 80, maxLines: 2 }))
      .toMatchObject({ lines: ["one two", "three f…"], widths: [65, 75], truncated: true })
    expect(measure({ text: "one two three", font, maxWidth: 80, maxLines: 2 }).truncated).toBe(false)
    expect(measure({ text: "one", font, maxLines: 0 })).toMatchObject({ lines: [], height: 0, truncated: true })
  })

  it("cuts no word, or no piece of one, that it is told to keep", () => {
    expect(linesOf("a incomprehensible b", 45)[1]).toBe("inc-")
    const words = measure({ text: "a incomprehensible b", font, maxWidth: 45, keep: "words" })
    expect(words).toMatchObject({ lines: ["a", "incomprehensible", "b"], width: 160 })
    const pieces = measure({ text: "a well-known b", font, maxWidth: 20, keep: "pieces" })
    // The widest piece, well- or known, is 50: a line of 50 has no room for a word beside either.
    expect(pieces).toMatchObject({ lines: ["a", "well-", "known", "b"], width: 50 })
    // Two words with a no-break space between them are one: seven characters of 10 px.
    expect(measure({ text: "a one\u{a0}two", font, maxWidth: 45, keep: "words" }))
      .toMatchObject({ lines: ["a", "one\u{a0}two"], width: 70 })
    // Neither is wider than the room: it changes nothing.
    expect(linesOf("aa bb cc", 45, { keep: "words" })).toEqual(linesOf("aa bb cc", 45))
  })

  it("fills a line it cuts as far as the widest word it keeps", () => {
    // incomprehensible is 160 px: fifteen of its letters and the ellipsis are too.
    expect(linesOf("a incomprehensible b", 45, { keep: "words", maxLines: 2 })).toEqual(["a", "incomprehensibl…"])
    expect(linesOf("incomprehensible b", 45, { keep: "words", wrap: "none" })).toEqual(["incomprehensibl…"])
  })
})

describe("words set their own way", () => {
  const bold = { weight: 700 }

  it("measures each in its own font, and gives the pieces of the line back", () => {
    const box = measure({
      text: [{ text: "See " }, { text: "bold", font: bold, fill: "accent" }, { text: " words" }],
      font
    })
    expect(box.lines).toEqual(["See bold words"])
    // 30 + 5, 4 × 12, 5 + 50.
    expect(box.widths).toEqual([138])
    expect(box.pieces).toStrictEqual([[
      { text: "See ", width: 35, pad: [0, 0], span: 0 },
      { text: "bold", width: 48, pad: [0, 0], span: 1, font: bold, fill: "accent" },
      { text: " words", width: 55, pad: [0, 0], span: 2 }
    ]])
  })

  it("breaks lines inside a word's run and between two, a line's pieces its own", () => {
    const text = [{ text: "a bold" }, { text: "er word", font: bold }]
    // bold and er are one word of 40 + 24: at 80 it stands with a (79), and word (48) goes on the next line.
    const box = measure({ text, font, maxWidth: 80, wrap: "fill" })
    expect(box.lines).toEqual(["a bolder", "word"])
    expect(Array.map(box.pieces ?? [], (line) => Array.map(line, (p) => [p.text, p.width, p.span]))).toEqual([
      [["a bold", 55, 0], ["er", 24, 1]],
      [["word", 48, 1]]
    ])
    expect(box.widths).toEqual([79, 48])
  })

  it("leaves room at both ends of a run, once however many lines it takes", () => {
    const text = [{ text: "run " }, { text: "bun test", pad: 4 }]
    expect(measure({ text, font })).toMatchObject({ widths: [35 + 4 + 75 + 4] })
    const box = measure({ text, font, maxWidth: 75, wrap: "fill" })
    expect(box.lines).toEqual(["run bun", "test"])
    expect(Array.map(box.pieces ?? [], (line) => Array.map(line, (p) => p.pad))).toEqual([[[0, 0], [4, 0]], [[0, 4]]])
    expect(box.widths).toEqual([35 + 4 + 30, 40 + 4])
  })

  it("makes a line as tall as the tallest of its words, as much over and under them as their own size has", () => {
    const text = [{ text: "aaa " }, { text: "BB", font: { size: 20 } }, { text: " cc" }]
    // A line of 10 px is 15 tall, its baseline 10.5 down; one of 20 px is 30. In 45 px each word has its own.
    expect(measure({ text, font, maxWidth: 45, wrap: "fill" })).toMatchObject({
      lines: ["aaa", "BB", "cc"],
      height: 15 + 30 + 15,
      ascent: 10.5
    })
    // Letters have their middle 0.35 of their size up: 15 px reach 11 over the baseline and 4 under it, 30 px 22 and 8.
    expect(measure({ text, font })).toMatchObject({ height: 30, ascent: 10.5 + 11 })
    // A word whose own lines are 14 px tall reaches 14 over and none under: the 4 of the small ones stay, 18 in all.
    const close = [{ text: "aaa " }, { text: "BB", font: { size: 20, lineHeight: 0.7 } }]
    const box = measure({ text: close, font })
    expect(box.height).toBeCloseTo(18, 10)
    expect(box.ascent).toBeCloseTo(10.5 + 3, 10)
    // What is set smaller changes nothing.
    expect(measure({ text: [{ text: "a", font: { size: 5 } }], font })).toMatchObject({ height: 15, ascent: 10.5 })
  })

  it("says nothing of pieces for a label that is all set one way", () => {
    expect(measure({ text: "cat", font })).not.toHaveProperty("pieces")
    expect(measure({ text: "cat", font: { ...font, fallback: ["Han"] } })).not.toHaveProperty("pieces")
  })
})

describe("a family that stands in for another", () => {
  const pieces = (text: string, fallback: ReadonlyArray<string>) =>
    Array.map(
      measure({ text, font: { ...font, fallback } }).pieces?.[0] ?? [],
      (p) => [p.text, p.font?.family, p.width]
    )

  it("draws the characters the first lacks, in the first of its fallbacks that has them", () => {
    expect(pieces("cat 猫 cat", ["Emoji", "Han"])).toEqual([["cat ", undefined, 35], ["猫", "Han", 20], [
      " cat",
      undefined,
      35
    ]])
    // None has it: it stays in the text's own.
    expect(pieces("cat 猫", ["Marks"])).toEqual([])
  })

  it("draws an emoji in the first family that has emoji, and the same sign as text in the first that has the sign", () => {
    expect(pieces("a❤", ["Marks", "Emoji"])).toEqual([["a", undefined, 10], ["❤", "Marks", 15]])
    expect(pieces("a❤\u{fe0f}", ["Marks", "Emoji"])).toEqual([["a", undefined, 10], ["❤\u{fe0f}", "Emoji", 30]])
    // None has emoji: the first that has the sign.
    expect(pieces("a❤\u{fe0f}", ["Han", "Marks"])).toEqual([["a", undefined, 10], ["❤\u{fe0f}", "Marks", 15]])
  })

  it("sets an ellipsis after its words in the text's own font, which has one", () => {
    const cut = (text: string, maxWidth: number) =>
      Array.map(
        measure({ text, font: { ...font, fallback: ["Emoji"] }, maxWidth, wrap: "none" }).pieces?.[0] ?? [],
        (p) => [p.text, p.font?.family, p.width]
      )
    // 25 + 30 + 10; a second emoji would make it 95.
    expect(cut("ab 🎉🎉🎉🎉", 90)).toEqual([["ab ", undefined, 25], ["🎉", "Emoji", 30], ["…", undefined, 10]])
    // 25 + 30 + 25: all of the room.
    expect(cut("ab 🎉 cdef", 80)).toEqual([["ab ", undefined, 25], ["🎉", "Emoji", 30], [" c…", undefined, 25]])
  })

  it("keeps an accent with its letter", () => {
    expect(pieces("猫e\u{301}", ["Han"])).toEqual([["猫", "Han", 20], ["e\u{301}", undefined, 10]])
  })
})

describe("a table made by hand", () => {
  it("is asked at the text's weight where it has no cuts, and for the pairs it sets closer", () => {
    const heavy: Text.Table = {
      ...face(),
      advance: (_, weight = 400) => weight / 100,
      kern: (a, b) => (a === b ? -1 : 0)
    }
    const { width } = Text.fromTables(new Map([["Heavy", heavy]]))({
      text: "aab",
      font: { family: "Heavy", size: 10, weight: 600 }
    })
    expect(width).toBe(3 * 6 - 1)
  })

  it("is measured by its own advances where it is made of another table", () => {
    const mine: Text.Table = { ...Text.builtin, unitsPerEm: 1000, advance: () => 1000 }
    const { width } = Text.fromTables(new Map([["Mine", mine]]))({ text: "ii", font: { family: "Mine", size: 10 } })
    expect(width).toBe(20)
  })

  it("gives characters that show nothing no width, whatever the face says of them", () => {
    // The last two are points of Hebrew, under a letter and in it.
    for (const nothing of ["\u{200d}", "\u{fe0f}", "\u{ad}", "\u{301}", "\u{5b8}", "\u{5bc}"]) {
      expect(measure({ text: `a${nothing}b`, font }).width).toBe(20)
    }
  })

  it("gives the marks over and under a letter no width, and a vowel beside it its own", () => {
    const widthOf = (text: string) => measure({ text, font }).width
    // Thai: a letter with a vowel and a tone over it.
    expect(widthOf("\u{e17}\u{e35}\u{e48}")).toBe(10)
    // Hindi: four letters, the third joined to the fourth and that with a vowel over it; then one with a vowel after it.
    expect(widthOf("\u{928}\u{92e}\u{938}\u{94d}\u{924}\u{947}")).toBe(40)
    expect(widthOf("\u{915}\u{93e}")).toBe(20)
  })

  it("gives an emoji of several code points the width of one, and a sign that stands alone its own", () => {
    const widthOf = (text: string) => measure({ text, font }).width
    // A family of four, a doctor, a thumb and a raised hand with a skin's tone.
    expect(widthOf("\u{1f468}\u{200d}\u{1f469}\u{200d}\u{1f467}\u{200d}\u{1f466}")).toBe(10)
    expect(widthOf("\u{1f469}\u{200d}\u{2695}\u{fe0f}")).toBe(10)
    expect(widthOf("\u{1f44d}\u{1f3fd}\u{270b}\u{1f3fd}")).toBe(20)
    // The tones by themselves, as in a palette of them, and a letter told to join.
    expect(widthOf("\u{1f3fb}\u{1f3fc}")).toBe(20)
    expect(widthOf("a\u{200d}b")).toBe(20)
  })
})

/** A scene of one text mark, as a measured text is drawn at 100, 50. */
const drawn = (
  text: Text.Run["text"],
  anchor: Scene.Text["anchor"] = "start",
  at: Text.Font = font,
  how: Partial<Text.Run> = {}
): Scene.Scene => {
  const { ascent: _, height: _h, truncated: _t, width: _w, ...box } = measure({ text, font: at, ...how })
  const mark: Scene.Text = {
    _tag: "Text",
    id: "t",
    role: "label",
    x: 100,
    y: 50,
    font: at,
    anchor,
    paint: { fill: "text" },
    ...box
  }
  return Scene.modify(Scene.empty(300, 100), () => ({ marks: [mark], palette: { text: { light: "#111111" } } }))
}
const words = [{ text: "See " }, { text: "bold", font: { weight: 700 }, fill: "#cc0000" }]
const elementsOf = (e: Svg.Element | string): ReadonlyArray<Svg.Element> => (Predicate.isString(e) ? [] : [e])
/** What the writer draws of a scene's one text: an element for each line, or for each of its pieces. */
const rows = (scene: Scene.Scene) =>
  Array.flatMap(Svg.elements(scene).nodes, ({ children = [] }) => Array.flatMap(children, (e) => elementsOf(e)))
/** Those as each one's place, its set width, what it changes, and its words. */
const spans = (scene: Scene.Scene) =>
  Array.map(
    rows(scene),
    ({ attrs, children = [] }) => [
      attrs["x"],
      attrs["textLength"],
      attrs["font-weight"],
      attrs["font-size"],
      ...children
    ]
  )

describe("a text mark of several pieces", () => {
  it("is drawn a piece a tspan, each where its words were measured, however the text is anchored", () => {
    // 35 and 48 px: 83 in all, a piece anchored as the text is.
    expect(spans(drawn(words))).toEqual([[100, 35, undefined, undefined, "See "], [
      135,
      48,
      700,
      undefined,
      "bold"
    ]])
    expect(spans(drawn(words, "end"))).toEqual([[52, 35, undefined, undefined, "See "], [
      100,
      48,
      700,
      undefined,
      "bold"
    ]])
    const [see, bold] = spans(drawn(words, "middle"))
    expect([see?.[0], bold?.[0]]).toEqual([100 - 83 / 2 + 35 / 2, 100 - 83 / 2 + 35 + 24])
  })

  it("draws a run of spaces as wide as it was measured", () => {
    expect(spans(drawn("a  b"))).toEqual([[100, 30, undefined, undefined, "a\u{a0}\u{a0}b"]])
    expect(spans(drawn("a b"))).toEqual([[100, 25, undefined, undefined, "a b"]])
    // As it is copied, a single space between two pieces is one; two, one on either side of their border, are kept.
    const said = (...texts: ReadonlyArray<string>) =>
      Array.map(spans(drawn(Array.map(texts, (text) => ({ text })))), (span) => span.at(-1))
    expect(said("a ", "b", " c")).toEqual(["a ", "b", " c"])
    expect(said("a ", " b\t", "c ")).toEqual(["a\u{a0}", "\u{a0}b\u{a0}\u{a0}\u{a0}\u{a0}", "c\u{a0}"])
  })

  it("stands under the line above it by the height its own line was measured to have", () => {
    const text = [{ text: "aaa " }, { text: "BB", font: { size: 20 } }, { text: " cc" }]
    // 15 px a line, and for the second, set at 20 px, 11 more over it and 4 more under it.
    const three = drawn(text, "start", font, { maxWidth: 45, wrap: "fill" })
    expect(Array.map(rows(three), (e) => e.attrs["y"])).toEqual([50, 76, 95])
    // A text's box is 0.95 of its size over its first baseline, and 1.2 of it tall a line: with those 15 px, 57.
    expect(Scene.bounds(three.marks)).toEqual({ x: 100, y: 40.5, width: 40, height: 57 })
    // Over a first line that room is above the baseline the text is drawn at, and under a last one below it.
    const one = drawn([{ text: "BB", font: { size: 20 } }, { text: " cc" }])
    expect(Array.map(rows(one), (e) => e.attrs["y"])).toEqual([50, 50])
    expect(Scene.bounds(one.marks)).toEqual({ x: 100, y: 29.5, width: 65, height: 27 })
  })

  it("writes a piece's size as it is, however wide its line is drawn", () => {
    const wide = Scene.modify(drawn([{ text: "a" }, { text: "bb", font: { size: 5 } }]), ({ marks }) => ({
      marks: Array.map(marks, (m) => ({ ...m, widths: [40] }))
    }))
    expect(spans(wide)).toEqual([[100, 20, undefined, undefined, "a"], [120, 20, undefined, 5, "bb"]])
  })

  it("leaves the order of words read from the right to the browser: their line has a place, no piece has", () => {
    // Two words of four letters of 10 px, the space between them in the text's own font.
    const scene = drawn("\u{5e9}\u{5dc}\u{5d5}\u{5dd} \u{5e2}\u{5d5}\u{5dc}\u{5dd}", "start", {
      ...font,
      fallback: ["Hebrew"]
    })
    const [line, ...more] = rows(scene)
    expect(more).toEqual([])
    expect(line?.attrs).toMatchObject({ x: 100, y: 50, textLength: 85 })
    const held = Array.flatMap(line?.children ?? [], (e) => elementsOf(e))
    const hebrew = "font-family:'Hebrew', system-ui, sans-serif"
    expect(Array.map(held, ({ attrs, children }) => [attrs["x"], attrs["y"], attrs["style"], children])).toEqual([
      [undefined, undefined, hebrew, ["\u{5e9}\u{5dc}\u{5d5}\u{5dd}"]],
      [undefined, undefined, undefined, [" "]],
      [undefined, undefined, hebrew, ["\u{5e2}\u{5d5}\u{5dc}\u{5dd}"]]
    ])
  })

  it("names the families that stand in for its own, for a browser to choose from", () => {
    const at = { ...font, fallback: ["Han", "Emoji"] }
    const styles = (scene: Scene.Scene) => Array.map(Svg.elements(scene).nodes, (e) => e.attrs["style"])
    expect(styles(drawn("cat", "start", at))).toEqual(["font-family:'Own', 'Han', 'Emoji', system-ui, sans-serif"])
    // Its own is the drawing's, which says it once for all.
    expect(styles(drawn("cat"))).toEqual([undefined])
  })

  it("gives a family that stands in for its own no file of that, and keeps the file that one text names", () => {
    const at = { ...font, src: "/own.woff2" }
    const text = [{ text: "a" }, { text: "b", font: { weight: 700 } }, { text: "c", font: { family: "Han" } }]
    const scene = drawn(text, "start", at)
    expect(Scene.fontsOf(scene)).toEqual([at, { ...at, weight: 700 }, { ...font, family: "Han" }])
    const other = Array.map(drawn("d").marks, (m) => ({ ...m, id: "u" }))
    for (const marks of [[...scene.marks, ...other], [...other, ...scene.marks]]) {
      const files = Array.map(Scene.fontsOf({ ...scene, marks }), (f) => f.src)
      expect(files).toEqual(["/own.woff2", "/own.woff2", undefined])
    }
  })

  it("is linted by each colour and each size its words are in", () => {
    const found = (text: Text.Run["text"], size = 14) => {
      const scene = Scene.modify(drawn(text, "start", { ...font, size }), (s) => ({
        palette: { ...s.palette, canvas: { light: "#ffffff" } }
      }))
      return Array.map(Scene.lint(scene), (p) => p.message)
    }
    expect(found([{ text: "seen " }, { text: "unseen", fill: "#ffffff" }])).toEqual([
      "t (#ffffff) on #ffffff in light is 1.00:1, under 4.5:1"
    ])
    expect(found([{ text: "large " }, { text: "small", font: { size: 8 } }])).toEqual(["t is 8.0 px, under 11"])
    // None of its words is as small as its own font.
    expect(found([{ text: "large", font: { size: 14 } }], 8)).toEqual([])
  })

  it("draws characters that show nothing where they are, though they take no room", () => {
    const [places] = spans(drawn([{ text: "\u{ad}", fill: "accent" }]))
    expect(places).toEqual([100, undefined, undefined, undefined, "\u{ad}"])
  })

  it("names every font its writer needs a file for, each once", () => {
    const scene = drawn([...words, { text: "x", font: { family: "Han" } }, { text: "y", font: { weight: 700 } }])
    const named = [font, { ...font, weight: 700 }, { ...font, family: "Han" }]
    expect(Scene.fontsOf(scene)).toEqual(named)
    expect(Scene.manifestOf([scene]).fonts).toEqual(named)
  })

  it("shows its pieces in a snapshot, and the colours they are set in", () => {
    const scene = Scene.modify(drawn([{ text: "a " }, { text: "b", fill: "accent" }]), (s) => ({
      palette: { ...s.palette, accent: { light: "#0000cc" }, unused: { light: "#00cc00" } }
    }))
    expect(Testing.snapshot(scene)).toBe(Array.join([
      "empty 300x100",
      "accent #0000cc",
      "text #111111",
      `t Text 100 50 start "a b" widths=25 font=10/400 "Own" pieces=(text="a "),(fill=accent text=b) fill=text`
    ], "\n"))
  })

  it("keeps the colours of its pieces when a scene is painted for another look", () => {
    const { palette } = Scene.repaint(drawn([{ text: "a", fill: "accent" }]), Look.standard)
    expect(palette).toHaveProperty("accent")
  })

  it("is another text where a piece's words, face or share of the size differ, not its colour nor the size of all", () => {
    const [mark] = drawn(words).marks
    const other = (text: Text.Run["text"], at?: Text.Font) => drawn(text, "start", at).marks[0]
    const same = (b: Scene.Mark | undefined) => mark !== undefined && b !== undefined && Scene.alike(mark, b)
    const [see = { text: "" }, bold = { text: "" }] = words
    expect(same(other(words))).toBe(true)
    expect(same(other(words, { ...font, size: 20 }))).toBe(true)
    expect(same(other("See bold"))).toBe(false)
    expect(same(other([see, { ...bold, fill: "#0000cc" }]))).toBe(true)
    expect(same(other([see, { ...bold, font: { weight: 600 } }]))).toBe(false)
    expect(same(other([see, { ...bold, font: { weight: 700, size: 8 } }]))).toBe(false)
  })
})
