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
      "\u{300c}\u{732b}\u{300d}|cat"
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
    // Neither is wider than the room: it changes nothing.
    expect(linesOf("aa bb cc", 45, { keep: "words" })).toEqual(linesOf("aa bb cc", 45))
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

  it("gives characters that show nothing no width, whatever the face says of them", () => {
    for (const nothing of ["\u{200d}", "\u{fe0f}", "\u{ad}", "\u{301}"]) {
      expect(measure({ text: `a${nothing}b`, font }).width).toBe(20)
    }
  })
})

/** A scene of one text mark, as a measured text is drawn at 100, 50. */
const drawn = (text: Text.Run["text"], anchor: Scene.Text["anchor"] = "start", at: Text.Font = font): Scene.Scene => {
  const { ascent: _, height: _h, truncated: _t, width: _w, ...box } = measure({ text, font: at })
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
/** What the writer draws of a scene's one text: each piece's place, its set width, what it changes, and its words. */
const spans = (scene: Scene.Scene) =>
  Array.flatMap(Svg.elements(scene).nodes, ({ children = [] }) =>
    Array.flatMap(children, (e) =>
      Predicate.isString(e)
        ? []
        : [[e.attrs["x"], e.attrs["textLength"], e.attrs["font-weight"], e.attrs["font-size"], ...e.children ?? []]]))

describe("a text mark of several pieces", () => {
  it("is drawn a piece a tspan, each where its words were measured, however the text is anchored", () => {
    // 35 and 48 px: 83 in all, a piece anchored as the text is.
    expect(spans(drawn(words))).toEqual([[100, 35, undefined, undefined, "See\u{a0}"], [
      135,
      48,
      700,
      undefined,
      "bold"
    ]])
    expect(spans(drawn(words, "end"))).toEqual([[52, 35, undefined, undefined, "See\u{a0}"], [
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

  it("is another text where a piece's words, face, colour or share of the size differ, and the same at another size", () => {
    const [mark] = drawn(words).marks
    const other = (text: Text.Run["text"], at?: Text.Font) => drawn(text, "start", at).marks[0]
    const same = (b: Scene.Mark | undefined) => mark !== undefined && b !== undefined && Scene.alike(mark, b)
    const [see = { text: "" }, bold = { text: "" }] = words
    expect(same(other(words))).toBe(true)
    expect(same(other(words, { ...font, size: 20 }))).toBe(true)
    expect(same(other("See bold"))).toBe(false)
    expect(same(other([see, { ...bold, fill: "#0000cc" }]))).toBe(false)
    expect(same(other([see, { ...bold, font: { weight: 600 } }]))).toBe(false)
    expect(same(other([see, { ...bold, font: { weight: 700, size: 8 } }]))).toBe(false)
  })
})
