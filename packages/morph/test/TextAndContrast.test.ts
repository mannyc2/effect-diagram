/**
 * Texts on the way from one scene to another: words that change, a fade begun over a fade, and the contrast guard,
 * read by WCAG's formula as `fixtures.ts` writes it.
 */
import * as Morph from "@effect-diagram/morph/Morph"
import * as Transition from "@effect-diagram/morph/Transition"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Record from "effect/Record"
import {
  compositeRgbExact,
  contrastCard,
  isText,
  isValidScene,
  markOf,
  marksOf,
  rect,
  relativeLuminance,
  resolveRgb,
  round6,
  scene,
  text,
  wcagContrast
} from "./fixtures.ts"

const txt = (id: string, more: Partial<Scene.Text>): Scene.Text =>
  text(id, more.lines ?? [], {
    part: `nodes/${id}`,
    x: 10,
    y: 20,
    widths: [],
    font: { family: "sans-serif", size: 10 },
    anchor: "start",
    ...more
  })

const oneText = (mark: Scene.Text) => scene([mark], { width: 200, height: 100 })

/**
 * Each mark by its id, its words, its opacity and its box. A line of text is a box 1.2 times its size high that begins
 * 0.95 of it above the baseline, and each line more adds 1.25: at size 10, 12 high and 24.5 for two.
 */
const drawn = (s: Scene.Scene) =>
  Array.map(s.marks, (m) => {
    const b = Scene.bounds([m])
    return [m.id, isText(m) ? m.lines : [], round6(m.paint?.opacity ?? 1), [
      round6(b.x),
      round6(b.y),
      round6(b.width),
      round6(b.height)
    ]]
  })

const placed = (s: Scene.Scene) =>
  Array.map(
    s.marks,
    (m) => [m.id, isText(m) ? m.anchor : undefined, isText(m) ? round6(m.x) : globalThis.Number.NaN, m.part]
  )

const largest = (xs: ReadonlyArray<number>): number => Array.reduce(xs, 0, (a, b) => Math.max(a, b))

const byWords = (s: Scene.Scene): ReadonlyMap<string, number> => {
  const out = new Map<string, number>()
  for (const m of s.marks) {
    const words = isText(m) ? Array.join(m.lines, "\n") : m.id
    out.set(words, (out.get(words) ?? 0) + (m.paint?.opacity ?? 1))
  }
  return out
}

const byId = (s: Scene.Scene): ReadonlyMap<string, number> =>
  new Map(Array.map(s.marks, (m) => [m.id, m.paint?.opacity ?? 1] as const))

const most = (a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>): number =>
  largest(Array.map(Array.dedupe([...a.keys(), ...b.keys()]), (k) => Math.abs((a.get(k) ?? 0) - (b.get(k) ?? 0))))

const boxMoved = (a: Scene.Scene, b: Scene.Scene): number => {
  const boxes = new Map(Array.map(b.marks, (m) => [m.id, Scene.bounds([m])] as const))
  return largest(Array.flatMap(a.marks, (m) => {
    const p = Scene.bounds([m])
    const q = boxes.get(m.id)
    return q === undefined ? [] : [
      Math.abs(p.x - q.x),
      Math.abs(p.y - q.y),
      Math.abs(p.x + p.width - q.x - q.width),
      Math.abs(p.y + p.height - q.y - q.height)
    ]
  }))
}

const draft = txt("title", { lines: ["Draft"], widths: [30] })
const review = txt("title", { lines: ["Final review"], widths: [70] })

describe("Morph: text morphing, resizing, and cross-fading", () => {
  it("cross-fades changed words inside their mixed box with crossing opacities and exact endpoints", () => {
    expect(drawn(Morph.between(oneText(draft), oneText(review), 0.25))).toEqual([
      ["title", ["Draft"], 0.75, [10, 10.5, 40, 12]],
      ["title~1", ["Final review"], 0.25, [10, 10.5, 40, 12]]
    ])
    expect(drawn(Morph.between(oneText(draft), oneText(review), 0.5))).toEqual([
      ["title", ["Draft"], 0.5, [10, 10.5, 50, 12]],
      ["title~1", ["Final review"], 0.5, [10, 10.5, 50, 12]]
    ])
    expect(drawn(Morph.between(oneText(draft), oneText(review), 0.75))).toEqual([
      ["title~1", ["Draft"], 0.25, [10, 10.5, 60, 12]],
      ["title", ["Final review"], 0.75, [10, 10.5, 60, 12]]
    ])
    expect(placed(Morph.between(oneText(draft), oneText(review), 0.75))).toEqual([
      ["title~1", "start", 10, undefined],
      ["title", "start", 10, "nodes/title"]
    ])
    expect(Morph.between(oneText(draft), oneText(review), 0).marks).toEqual([{ ...draft, paint: { opacity: 1 } }])
    expect(Morph.between(oneText(draft), oneText(review), 1).marks).toEqual([{ ...review, paint: { opacity: 1 } }])
  })

  it("closes up multi-line lineHeight at its own size instead of shrinking when mixed with one line", () => {
    const two = txt("card", { lines: ["Write the", "docs"], widths: [50, 25], anchor: "middle", x: 100, y: 40 })
    const one = txt("card", { lines: ["Write the docs"], widths: [80], anchor: "middle", x: 100, y: 40 })
    expect(drawn(Morph.between(oneText(two), oneText(one), 0.25))).toEqual([
      ["card", ["Write the", "docs"], 0.75, [71.25, 30.5, 57.5, 21.375]],
      ["card~1", ["Write the docs"], 0.25, [71.25, 30.5, 57.5, 21.375]]
    ])
    expect(drawn(Morph.between(oneText(two), oneText(one), 0.75))).toEqual([
      ["card~1", ["Write the", "docs"], 0.25, [63.75, 30.5, 72.5, 15.125]],
      ["card", ["Write the docs"], 0.75, [63.75, 30.5, 72.5, 15.125]]
    ])
    // Half way the box is 65 by 18.25. Two lines fill it at size 10 with 0.625 of it between them, (18.25 - 12) / 10,
    // the second as much shorter as it was; one line fills it at the size whose 1.2 is 18.25.
    const half = Morph.between(oneText(two), oneText(one), 0.5).marks
    expect(
      Array.map(half, (m) => (isText(m)
        ? [m.widths, round6(m.font.size), m.font.lineHeight === undefined ? undefined : round6(m.font.lineHeight)]
        : []))
    ).toEqual([
      [[65, 32.5], 10, 0.625],
      [[65], round6(18.25 / 1.2), undefined]
    ])
    for (const m of half) expect(Scene.bounds([m]).height).toBeCloseTo(18.25, 9)
  })

  describe("a line of the same words", () => {
    const left = txt("total", {
      lines: ["Total"],
      widths: [40],
      x: 10,
      y: 50,
      font: { family: "sans-serif", size: 12 }
    })
    const right = { ...left, widths: [60], anchor: "end" as const, x: 130, font: { family: "sans-serif", size: 18 } }

    for (
      const [share, box] of [
        [0.25, [25, 37.175, 45, 16.2]],
        [0.5, [40, 35.75, 50, 18]],
        [0.75, [55, 34.325, 55, 19.8]]
      ] as const
    ) {
      it(`slides as one mark from one anchor and size to another, at ${share}`, () => {
        expect(drawn(Morph.between(oneText(left), oneText(right), share))).toEqual([["total", ["Total"], 1, box]])
      })
    }

    it("is placed by the anchor of the state that weighs more", () => {
      const at = (from: Scene.Text, share: number) => placed(Morph.between(oneText(from), oneText(right), share))
      expect(at(left, 0.25)).toEqual([["total", "start", 25, "nodes/total"]])
      expect(at(left, 0.75)).toEqual([["total", "end", 110, "nodes/total"]])
      expect(at({ ...left, anchor: "middle", x: 30 }, 0.25)).toEqual([["total", "middle", 47.5, "nodes/total"]])
    })
  })

  it("mixes the widths of two lines measured anew about their middle", () => {
    const before = txt("note", { lines: ["Write the", "docs"], widths: [50, 40], anchor: "middle", x: 100 })
    const quarter = Morph.between(oneText(before), oneText({ ...before, widths: [40, 50] }), 0.25)
    expect(drawn(quarter)).toEqual([["note", ["Write the", "docs"], 1, [76.25, 10.5, 47.5, 24.5]]])
    expect(Array.map(quarter.marks, (m) => (isText(m) ? [m.widths, round6(m.x)] : []))).toEqual([[[47.5, 42.5], 100]])
  })

  it("cross-fades two lines whose anchor changes, each copy by its own", () => {
    const start = txt("note", { lines: ["Write the", "docs"], widths: [50, 25], x: 20, y: 40 })
    const end = { ...start, anchor: "end" as const, x: 180 }
    expect(placed(Morph.between(oneText(start), oneText(end), 0.25))).toEqual([
      ["note", "start", 47.5, "nodes/note"],
      ["note~1", "end", 97.5, undefined]
    ])
    expect(placed(Morph.between(oneText(start), oneText(end), 0.75))).toEqual([
      ["note~1", "start", 102.5, undefined],
      ["note", "end", 152.5, "nodes/note"]
    ])
  })

  it("gives a text no width or size below 0 past either end", () => {
    const big = txt("total", { lines: ["Total"], widths: [20], font: { family: "sans-serif", size: 20 } })
    const small = { ...big, widths: [40], font: { family: "sans-serif", size: 10 } }
    const at = (t: number) =>
      Array.map(Morph.between(oneText(big), oneText(small), t).marks, (m) => (isText(m) ? [m.widths, m.font.size] : []))
    expect([at(-2), at(3)]).toEqual([[[[0], 40]], [[[80], 0]]])
  })

  it("cross-fades a line without a width", () => {
    const blank = txt("e", { lines: [""], widths: [0] })
    const shown = txt("e", { lines: ["Shown"], widths: [40] })
    const mid = Morph.between(oneText(blank), oneText(shown), 0.5)
    expect(isValidScene(mid)).toBe(true)
    expect(Array.map(mid.marks, (m) => (isText(m) ? m.widths : []))).toEqual([[20], [20]])
  })

  it("cross-fades a text without a line", () => {
    const none = txt("e", { lines: [], widths: [] })
    const shown = txt("e", { lines: ["Shown"], widths: [40] })
    expect(Morph.between(oneText(none), oneText(shown), 0.5).marks).toHaveLength(2)
  })

  it("avoids author-owned ~1 copy ids when naming cross-faded copies", () => {
    const foo = txt("foo", { lines: ["Draft"], widths: [30] })
    const { part: _p, ...note } = txt("foo~1", { lines: ["note"], widths: [20], y: 60 })
    const a = scene([foo, note], { width: 200, height: 100 })
    const b = scene([{ ...foo, lines: ["Final review"], widths: [70] }, { ...note, y: 80 }], {
      width: 200,
      height: 100
    })
    expect(drawn(Morph.between(a, b, 0.25))).toEqual([
      ["foo", ["Draft"], 0.75, [10, 10.5, 40, 12]],
      ["foo~2", ["Final review"], 0.25, [10, 10.5, 40, 12]],
      ["foo~1", ["note"], 1, [10, 55.5, 20, 12]]
    ])
  })

  it("matches cross-fading texts by part without colliding with another part's id", () => {
    const pA = scene([
      txt("a", { part: "p", lines: ["Draft"], widths: [30], y: 20 }),
      txt("b", { part: "q", lines: ["Note"], widths: [30], y: 60 })
    ])
    const pB = scene([txt("b", { part: "p", lines: ["Final review"], widths: [30], y: 20 })])
    expect(Array.map(Morph.between(pA, pB, 0.25, { match: "part" }).marks, (m) => m.id)).toEqual(["a", "a~1", "b"])
  })

  it("gives what a text is matched, read and opened by to the copy that is drawn most", () => {
    const meant = { key: "k", row: 2, label: "The title", link: "https://example.com", parts: ["nodes/other"] }
    const own = (share: number) =>
      Array.map(
        Morph.between(oneText({ ...draft, ...meant }), oneText({ ...review, ...meant }), share).marks,
        (m) => [isText(m) ? m.lines[0] : "", m.key, m.row, m.label, m.link, m.parts, m.part]
      )
    const all = ["k", 2, "The title", "https://example.com", ["nodes/other"], "nodes/title"]
    const none = Array.makeBy(6, () => undefined)
    expect(own(0.25)).toEqual([["Draft", ...all], ["Final review", ...none]])
    expect(own(0.75)).toEqual([["Draft", ...none], ["Final review", ...all]])
  })

  it("draws both copies of a colour-and-word-changing text in their shared blended colour", () => {
    const cA = oneText({ ...draft, paint: { fill: "#000000" } })
    const cB = oneText({ ...review, paint: { fill: "#ffffff" } })
    const fills = (t: number) => Array.map(Morph.between(cA, cB, t).marks, (m) => [m.id, m.paint?.fill])
    expect([fills(0.25), fills(0.75)]).toEqual([
      [["title", "#222222"], ["title~1", "#222222"]],
      [["title~1", "#aeaeae"], ["title", "#aeaeae"]]
    ])
  })
})

describe("Morph: fade-over-fade text continuity", () => {
  const quarter = Morph.between(oneText(draft), oneText(review), 0.25)
  const done = txt("title", { lines: ["Done"], widths: [26] })

  it("re-blends a cross-faded blend without popping at endpoints or intermediate shares", () => {
    expect(Morph.between(quarter, oneText(done), 0).marks).toEqual(quarter.marks)
    expect(Morph.between(quarter, oneText(done), 1).marks).toEqual([{ ...done, paint: { opacity: 1 } }])
    expect(drawn(Morph.between(quarter, oneText(done), 0.01))).toEqual([
      ["title", ["Draft"], 0.7425, [10, 10.5, 39.86, 12]],
      ["title~2", ["Done"], 0.01, [10, 10.5, 39.86, 12]],
      ["title~1", ["Final review"], 0.2475, [10, 10.5, 40, 12]]
    ])
    expect(drawn(Morph.between(quarter, oneText(done), 0.5))).toEqual([
      ["title~2", ["Draft"], 0.375, [10, 10.5, 33, 12]],
      ["title", ["Done"], 0.5, [10, 10.5, 33, 12]],
      ["title~1", ["Final review"], 0.125, [10, 10.5, 40, 12]]
    ])
    expect(placed(Morph.between(quarter, oneText(done), 0.5))).toEqual([
      ["title~2", "start", 10, undefined],
      ["title", "start", 10, "nodes/title"],
      ["title~1", "start", 10, undefined]
    ])
  })

  it("stays continuous by words, id, and box across 1,000 steps into a third text", () => {
    const say = (words: string, width: number) => oneText(txt("lbl", { lines: [words], widths: [width] }))
    const half = Morph.between(say("Hello", 30), say("World", 40), 0.5)
    const gamma = say("Gamma", 50)
    expect(drawn(Morph.between(half, gamma, 0.001))).toEqual([
      ["lbl", ["Hello"], 0.4995, [10, 10.5, 35.015, 12]],
      ["lbl~2", ["Gamma"], 0.001, [10, 10.5, 35.015, 12]],
      ["lbl~1", ["World"], 0.4995, [10, 10.5, 35, 12]]
    ])
    const frames = Array.makeBy(1001, (k) => Morph.between(half, gamma, k / 1000))
    const steps = Array.zip(frames, Array.drop(frames, 1))
    expect(largest(Array.map(steps, ([a, b]) => most(byWords(a), byWords(b))))).toBeLessThanOrEqual(0.001 + 1e-9)
    expect(largest(Array.map(steps, ([a, b]) => most(byId(a), byId(b))))).toBeLessThanOrEqual(0.001 + 1e-9)
    expect(largest(Array.map(steps, ([a, b]) => boxMoved(a, b)))).toBeLessThanOrEqual(0.015 + 1e-9)
  })

  it("keeps every text of a fade that is broken off again and again, by its share", () => {
    const step = (s: Scene.Scene, words: string) =>
      Morph.between(s, oneText(txt("title", { lines: [words], widths: [30] })), 0.3)
    const box = [10, 10.5, 30, 12]
    expect(drawn(step(step(step(step(oneText(draft), "A"), "B"), "C"), "D"))).toEqual([
      ["title~4", ["Draft"], 0.2401, box],
      ["title", ["D"], 0.3, box],
      ["title~3", ["C"], 0.21, box],
      ["title~2", ["B"], 0.147, box],
      ["title~1", ["A"], 0.1029, box]
    ])
  })

  it("draws words that both of two fades hold once", () => {
    const end = Morph.between(oneText(done), oneText(review), 0.4)
    expect(drawn(Morph.between(quarter, end, 0.99))).toEqual([
      ["title~2", ["Draft"], 0.0075, [10, 10.5, 43.564, 12]],
      ["title", ["Done"], 0.594, [10, 10.5, 43.564, 12]],
      ["title~1", ["Final review"], 0.3985, [10, 10.5, 43.564, 12]]
    ])
  })
})

const linearOpt = { duration: 100, curve: "linear" } as const
const holdOpt = { min: 4.5, policy: "hold" } as const
/** What a step of one byte in a colour changes of a contrast near 4.5: the guard's search stops at one. */
const SLACK = 0.06

const shown = (s: Scene.Scene, side: "light" | "dark"): readonly [number, number] => {
  const under = resolveRgb(s, markOf(s, "card")?.paint?.fill ?? "#000000", side) ?? [0, 0, 0]
  const over = Array.reduce(s.marks, under, (back, m) => {
    if (!isText(m)) return back
    const ink = resolveRgb(s, m.paint?.fill ?? (Record.has(s.palette, "text") ? "text" : "#000000"), side) ??
      [0, 0, 0]
    return compositeRgbExact(ink, back, m.paint?.opacity ?? 1)
  })
  return [relativeLuminance(under), relativeLuminance(over)]
}
const lumRatio = ([a, b]: readonly [number, number]) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
const lowest = (frames: ReadonlyArray<Scene.Scene>, side: "light" | "dark"): number =>
  Number.ReducerMin.combineAll(Array.map(frames, (s) => lumRatio(shown(s, side))))

/** Both engines' frames at every hundredth of the way, the ends left out. */
const framesOf = (from: Scene.Scene, to: Scene.Scene, options: Morph.MorphOptions) => {
  const tr = Transition.between(from, to, { ...linearOpt, ...options })
  const shares = Array.makeBy(99, (i) => (i + 1) / 100)
  return [
    ["transition", Array.map(shares, (t) => tr.sample(t * 100))],
    ["blend", Array.map(shares, (t) => Morph.between(from, to, t, options))]
  ] as const
}
const carded = (bg: string, fg: string, palette: Scene.Scene["palette"] = {}) =>
  scene([
    rect("card", { x: 0, y: 0, width: 200, height: 100, paint: { fill: bg } }),
    text("label", ["Ready"], {
      x: 100,
      y: 55,
      widths: [30],
      font: { family: "Geist", size: 12 },
      paint: { fill: fg }
    })
  ], { width: 200, height: 100, palette })

const cardOf = (fill: string) => scene([rect("card", { x: 0, y: 0, width: 200, height: 100, paint: { fill } })])

/** The card and one text, the text as it reads when it is not fading. */
const whole = (s: Scene.Scene, id: string): Scene.Scene => ({
  ...s,
  marks: [
    ...marksOf(s, "card"),
    ...Array.map(marksOf(s, id), (m): Scene.Mark => ({ ...m, paint: { ...m.paint, opacity: 1 } }))
  ]
})

describe("Morph & Transition: WCAG contrast guard (hold, crossfade, tokens)", () => {
  const linear = linearOpt
  const hold = holdOpt

  it("halves crossfade shares on #777777 grey card to keep composite contrast at 4.48 while avoiding ~1 id collision", () => {
    const drawing = (fill: string) =>
      scene([
        rect("card", { x: 0, y: 0, width: 200, height: 100, paint: { fill: "#777777" } }),
        txt("title", { lines: ["Draft"], widths: [30], paint: { fill } }),
        txt("title~1", { lines: ["v2"], widths: [12], y: 40 })
      ], { width: 200, height: 100 })
    const mid = Morph.between(drawing("#000000"), drawing("#ffffff"), 0.5, {
      contrast: { min: 4.5, policy: "crossfade" }
    })
    expect(Array.map(mid.marks, (m) => [m.id, m.paint?.fill])).toEqual([
      ["card", "#777777"],
      ["title", "#000000"],
      ["title~2", "#ffffff"],
      ["title~1", undefined]
    ])
    expect(mid.marks[1]?.paint?.opacity).toBe(1)
    // Black reads 4.69 on #777777 (luminance 0.184) and white 4.48, the lower. White over the black makes it a grey of
    // its opacity, which reads 4.48 there up to a byte of 7.7, an opacity of 0.030; the search stops a little under.
    expect(mid.marks[2]?.paint?.opacity).toBeGreaterThan(0.02)
    expect(mid.marks[2]?.paint?.opacity).toBeLessThan(0.03)
  })

  const inkOf = (s: Scene.Scene) => {
    const fill = markOf(s, "label")?.paint?.fill ?? ""
    return s.palette[fill] ?? fill
  }
  const heldCases: ReadonlyArray<readonly [string, Scene.Scene, Scene.Scene, Scene.Swatch | string]> = [
    [
      // Half way in OKLab the root of the light is halved: #222222 is 0.0160 light and so its half 0.0020, #070707; the
      // dark palette's #111111 is 0.0056 and its half 0.0007, #020202. Both read on white.
      "a written colour and a token on white",
      carded("#ffffff", "#000000"),
      carded("#ffffff", "ink", { ink: { light: "#222222", dark: "#111111" } }),
      { light: "#070707", dark: "#020202" }
    ],
    [
      // Black half way to white would be #636363, which can't be read on #777777. White reads 4.48 there, black 4.69,
      // so the text is held at 4.48: #070707 reads 4.50, #080808 4.47.
      "a written colour and a token whose dark side is light, on grey",
      carded("#777777", "#000000"),
      carded("#777777", "ink", { ink: { light: "#000000", dark: "#ffffff" } }),
      { light: "#000000", dark: "#070707" }
    ],
    [
      // The card is #636363, luminance 0.125: black reads 3.50 on it and white 6.01, so the text is light, and as near
      // its mix as reads 4.5: #dfdfde reads 4.505, #dedede 4.47.
      "one token that changes sides with its card",
      carded("paper", "ink", { paper: { light: "#ffffff" }, ink: { light: "#000000" } }),
      carded("paper", "ink", { paper: { light: "#000000" }, ink: { light: "#ffffff" } }),
      "#dfdfde"
    ]
  ]
  for (const [name, from, to, ink] of heldCases) {
    it(`holds a text readable half way between ${name}`, () => {
      expect(inkOf(Morph.between(from, to, 0.5, { contrast: hold }))).toEqual(ink)
    })
  }

  it("holds the text of a transition over a card filled by a token", () => {
    const paper = { paper: { light: "#777777" } }
    const tr = Transition.between(carded("paper", "#000000", paper), carded("paper", "#ffffff", paper), {
      ...linear,
      contrast: hold
    })
    expect(markOf(tr.sample(50), "label")?.paint?.fill).toBe("#070707")
  })

  describe("keeps a text as readable as at the worse of its two ends, all the way", () => {
    const tokens = { paper: { light: "#ffffff", dark: "#000000" }, ink: { light: "#000000", dark: "#ffffff" } }
    const turned = { paper: { light: "#000000", dark: "#ffffff" }, ink: { light: "#ffffff", dark: "#000000" } }
    const apart = {
      card: { light: "#ffffff", dark: "#777777" },
      black: { light: "#000000" },
      turns: { light: "#000000", dark: "#ffffff" }
    }
    const unfilled = (fill: string, ink: Scene.Swatch) =>
      scene([
        rect("card", { x: 0, y: 0, width: 200, height: 100, paint: { fill } }),
        text("label", ["Ready"], { x: 100, y: 55 })
      ], { palette: { text: ink } })
    const pairs: ReadonlyArray<readonly [string, Scene.Scene, Scene.Scene]> = [
      ["written colours", carded("#ffffff", "#000000"), carded("#000000", "#ffffff")],
      ["tokens", carded("paper", "ink", tokens), carded("paper", "ink", turned)],
      ["tokens and written colours", carded("paper", "ink", tokens), carded("#000000", "#ffffff")],
      ["tokens apart in the dark alone", carded("card", "black", apart), carded("card", "turns", apart)],
      ["the palette's own text colour", unfilled("#ffffff", tokens.ink), unfilled("#000000", { light: "#ffffff" })]
    ]
    // Where an end itself reads lower in a palette, the floor is that end's; everywhere else it is 4.5.
    for (const policy of ["hold", "crossfade"] as const) {
      for (const [name, from, to] of pairs) {
        it(`${name}, by ${policy}`, () => {
          const engines = framesOf(from, to, { contrast: { min: 4.5, policy } })
          for (const side of ["light", "dark"] as const) {
            const floor = Math.min(4.5, lumRatio(shown(from, side)), lumRatio(shown(to, side))) - SLACK
            for (const [engine, frames] of engines) {
              expect(lowest(frames, side), `${engine}, ${side}`).toBeGreaterThanOrEqual(floor)
            }
          }
        })
      }
    }
  })

  it("crossfades on #777777 keeping full combined opacity with one mark under the original id", () => {
    const engines = framesOf(carded("#777777", "#000000"), carded("#777777", "#ffffff"), {
      contrast: { min: 4.5, policy: "crossfade" }
    })
    for (const [engine, frames] of engines) {
      expect(lowest(frames, "light"), engine).toBeGreaterThanOrEqual(4.48 - SLACK)
      for (const f of frames) {
        const clear = Array.reduce(f.marks, 1, (left, m) => (isText(m) ? left * (1 - (m.paint?.opacity ?? 1)) : left))
        expect(clear, engine).toBeCloseTo(0, 6)
        expect(marksOf(f, "label"), engine).toHaveLength(1)
      }
    }
  })

  it("flips held text polarity exactly once across a dark-to-light card without mid-range jumps", () => {
    const side = ([back, ink]: readonly [number, number]) => Math.sign(ink - back)
    const engines = framesOf(carded("#ffffff", "#000000"), carded("#000000", "#ffffff"), { contrast: hold })
    for (const [engine, frames] of engines) {
      const lit = Array.map(frames, (s) => shown(s, "light"))
      const steps = Array.zip(lit, Array.drop(lit, 1))
      expect(Array.filter(steps, ([a, b]) => side(a) !== side(b)), engine).toHaveLength(1)
      for (const [a, b] of steps) if (side(a) === side(b)) expect(Math.abs(a[1] - b[1]), engine).toBeLessThan(0.25)
    }
  })

  it("holds a dark text dark over a fill white would read better on, while black still reads well enough", () => {
    // Over #6a6a6a (luminance 0.144) black reads 3.88 and white 5.41: at a floor of 3 the text has no need to turn
    // white and back. #303030 itself reads 2.4 there.
    const engines = framesOf(cardOf("#6a6a6a"), carded("#ffffff", "#303030"), { contrast: { min: 3, policy: "hold" } })
    for (const [engine, frames] of engines) {
      for (const s of frames) {
        const [back, ink] = shown(whole(s, "label"), "light")
        expect(ink, engine).toBeLessThan(back)
        expect(lumRatio([back, ink]), engine).toBeGreaterThanOrEqual(3 - SLACK)
      }
    }
  })

  for (
    const [name, grey, card, ink, side] of [
      ["dark", "#484848", "#ffffff", "#303030", -1],
      ["light", "#b5b5b5", "#000000", "#cfcfcf", 1]
    ] as const
  ) {
    it(`keeps a ${name} text ${name} where the other side would read better but its own is good enough`, () => {
      const mid = Morph.between(cardOf(grey), carded(card, ink), 0.2, { contrast: { min: 3, policy: "hold" } })
      const [back, own] = shown(whole(mid, "label"), "light")
      // Black and white read alike on a grey of luminance 0.179; this one is on the text's own side of it.
      expect(Math.sign(back - 0.179)).toBe(side)
      expect(Math.sign(own - back)).toBe(side)
      expect(lumRatio([back, own])).toBeGreaterThanOrEqual(3 - SLACK)
    })
  }
})

describe("Morph & Transition: WCAG contrast guard for fading and effect-split texts", () => {
  const linear = linearOpt
  const hold = holdOpt
  const INK = "#1a2028"
  const withInk = carded("#ffffff", INK)

  it("lets a text come in and go in its own colour where that is readable", () => {
    const white = cardOf("#ffffff")
    const label = (s: Scene.Scene) => markOf(s, "label")?.paint
    // It reads 16.4 on white.
    const coming = { fill: INK, opacity: 0.1 }
    expect(label(Transition.between(white, withInk, { ...linear, contrast: hold }).sample(10))).toEqual(coming)
    expect(label(Morph.between(white, withInk, 0.1, { contrast: hold }))).toEqual(coming)
    const going = { fill: INK, opacity: expect.closeTo(0.1, 12) }
    expect(label(Transition.between(withInk, white, { ...linear, contrast: hold }).sample(90))).toEqual(going)
    expect(label(Morph.between(withInk, white, 0.9, { contrast: hold }))).toEqual(going)
  })

  it("holds a text that comes in over a card on its way from black to white, as if it were whole", () => {
    const mid = Morph.between(cardOf("#000000"), withInk, 0.5, { contrast: hold })
    const paint = markOf(mid, "label")?.paint
    expect(paint?.opacity).toBe(0.5)
    // Half way from black to white the card is #636363.
    const ratio = wcagContrast(resolveRgb(mid, paint?.fill)!, [99, 99, 99])
    expect(ratio).toBeGreaterThanOrEqual(4.5 - 0.01)
    expect(ratio).toBeLessThan(4.6)
  })

  it("leaves a text that is hard to read at its end as it is, and lint names it", () => {
    const pale = carded("#ffffff", "#c8c8c8")
    const tr = Transition.between(cardOf("#ffffff"), pale, { ...linear, contrast: hold })
    expect(markOf(tr.sample(50), "label")?.paint).toEqual({ fill: "#c8c8c8", opacity: 0.5 })
    // #c8c8c8 has a luminance of 0.578, and (1 + 0.05) / (0.578 + 0.05) is 1.67.
    expect(Array.map(Array.filter(Scene.lint(pale), (p) => p.code === "low-contrast"), (p) => p.message)).toEqual([
      "label (#c8c8c8) on #ffffff in light is 1.67:1, under 4.5:1"
    ])
  })

  it("reads a text against the shape under it, not another text", () => {
    const over = (ink: string) =>
      scene([
        rect("card", { x: 0, y: 0, width: 200, height: 100, paint: { fill: "#ffffff" } }),
        text("shade", ["Ready"], { x: 100, y: 55, paint: { fill: "#000000" } }),
        text("label", ["Ready"], { x: 100, y: 55, paint: { fill: ink } })
      ])
    const from = over("#000000")
    const to = over("#222222")
    expect(Morph.between(from, to, 0.5, { contrast: hold }).marks).toEqual(Morph.between(from, to, 0.5).marks)
  })

  it("leaves a readable text without a fill to the palette", () => {
    const night = (x: number) =>
      scene([
        rect("card", { x: 0, y: 0, width: 200, height: 100, paint: { fill: "#000000" } }),
        text("label", ["Ready"], { x, y: 55 })
      ], { palette: { text: { light: "#ffffff" } } })
    const label = markOf(Morph.between(night(90), night(110), 0.5, { contrast: hold }), "label")
    expect(label).toBeDefined()
    expect(label?.paint?.fill).toBeUndefined()
  })

  it("holds both copies of a text that gains an effect", () => {
    const glowing = scene([
      rect("card", { x: 0, y: 0, width: 200, height: 100, paint: { fill: "#000000" } }),
      text("label", ["Ready"], { x: 100, y: 55, paint: { fill: "#ffffff", effect: "glow" } })
    ])
    const mid = Transition.between(carded("#ffffff", "#000000"), glowing, { ...linear, contrast: hold }).sample(50)
    const under = resolveRgb(mid, markOf(mid, "card")?.paint?.fill)!
    for (const id of ["label~from", "label"]) {
      const paint = markOf(mid, id)?.paint
      expect(paint?.opacity, id).toBeCloseTo(0.5, 9)
      expect(wcagContrast(resolveRgb(mid, paint?.fill)!, under, 1), id).toBeGreaterThanOrEqual(4.5 - SLACK)
    }
  })

  it("holds each of two copies of a text that gains an effect, all the way, read whole while it fades", () => {
    const glowing = scene([
      rect("card", { x: 0, y: 0, width: 200, height: 100, paint: { fill: "#000000" } }),
      text("label", ["Ready"], { x: 100, y: 55, paint: { fill: "#ffffff", effect: "glow" } })
    ])
    const tr = Transition.between(carded("#ffffff", "#000000"), glowing, { ...linear, contrast: hold })
    for (const ms of [10, 30, 50, 70, 90]) {
      const s = tr.sample(ms)
      const copies = Array.filter(s.marks, isText)
      const drawnBy = Array.map(copies, (m) => round6(m.paint?.opacity ?? 1))
      expect(drawnBy, `at ${ms}`).toEqual([round6(1 - ms / 100), ms / 100])
      for (const copy of copies) {
        expect(lumRatio(shown(whole(s, copy.id), "light")), `${copy.id} at ${ms}`).toBeGreaterThanOrEqual(4.5 - SLACK)
      }
    }
  })

  it("leaves out a text of a state that has no weight", () => {
    const states = [cardOf("#ffffff"), contrastCard("#808080", "#888888")]
    expect(markOf(Morph.blend(states, [1, 0], { contrast: hold }), "lbl")).toBeUndefined()
  })
})
