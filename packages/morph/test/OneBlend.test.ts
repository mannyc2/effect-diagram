/**
 * A transition is a blend of two drawings: what both draw of a change neither mixes, of groups that move, of lines,
 * palettes, pinned poses and names. Before 4.0 each of these differed between the two, or was lost in one of them.
 */
import * as Curve from "@effect-diagram/morph/Curve"
import * as Morph from "@effect-diagram/morph/Morph"
import * as Transition from "@effect-diagram/morph/Transition"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Record from "effect/Record"
import {
  contrastCard,
  groupOf,
  image,
  isPath,
  isRect,
  isText,
  markOf,
  poly,
  rect,
  resolveRgb,
  round6,
  scene,
  text,
  turnDeg,
  wcagContrast
} from "./fixtures.ts"

const linear = { duration: 100, curve: "linear" } as const

const box = (more: Partial<Scene.Rect> = {}, id = "a") =>
  rect(id, { x: 0, y: 0, width: 40, height: 20, paint: { fill: "#336699" }, ...more })
/** Both, a share of the way from one scene to the other. */
const both = (from: Scene.Scene, to: Scene.Scene, share: number, options: Morph.MorphOptions = {}) => ({
  morph: Morph.between(from, to, share, options),
  transition: Transition.between(from, to, { ...linear, ...options }).sample(share * 100)
})

describe("a change no blend makes", () => {
  const gradient = (angle: number) => ({
    _tag: "LinearGradient" as const,
    angle,
    stops: [{ offset: 0, color: "#000000" }, { offset: 1, color: "#ffffff" }]
  })
  const defs = { fills: { up: gradient(0), across: gradient(90) } }
  const changes: ReadonlyArray<readonly [string, Scene.Mark, Scene.Mark]> = [
    ["a dash", box({ paint: { stroke: "#111111", dash: [2, 2] } }), box({ paint: { stroke: "#111111" } })],
    ["a gradient", box({ paint: { fill: "up" } }), box({ paint: { fill: "across" } })],
    ["an effect", box({ paint: { fill: "#336699", effect: "soft" } }), box()],
    ["a clip", box({ clip: { _tag: "Ellipse", cx: 20, cy: 10, rx: 5, ry: 5 } }), box()]
  ]
  for (const [name, from, to] of changes) {
    it(`cross-fades ${name}, in a blend as in a transition`, () => {
      const frames = both(scene([from], { defs }), scene([to], { defs }), 0.25)
      const look = (m: Scene.Mark) => [m.paint?.dash, m.paint?.fill, m.paint?.effect, m.clip]
      for (const frame of [frames.morph, frames.transition]) {
        expect(Array.map(frame.marks, (m) => [...look(m), m.paint?.opacity])).toEqual([
          [...look(from), 0.75],
          [...look(to), 0.25]
        ])
      }
    })
  }

  describe("on a mark that changes its colour too", () => {
    const blue = scene([box({ paint: { fill: "#0000ff", dash: [2, 2] } })])
    const red = scene([box({ paint: { fill: "#ff0000" } })])
    const drawn = (s: Scene.Scene) => Array.map(s.marks, (m) => [m.id, m.paint?.dash, m.paint?.fill])

    it("draws both copies of a blend in the colour the two mix to, so none jumps where they trade the name", () => {
      // Half way is #8c53a2, CSS's `color-mix(in oklab, red, blue)`.
      expect(drawn(Morph.between(blue, red, 0.49))).toEqual([["a", [2, 2], "#8a53a4"], ["a~1", undefined, "#8a53a4"]])
      expect(drawn(Morph.between(blue, red, 0.51))).toEqual([["a~1", [2, 2], "#8f53a0"], ["a", undefined, "#8f53a0"]])
    })

    it("draws each copy of a transition in its own colour, under one name throughout", () => {
      const copies = [["a~1", [2, 2], "#0000ff"], ["a", undefined, "#ff0000"]]
      const tr = Transition.between(blue, red, linear)
      expect([drawn(tr.sample(49)), drawn(tr.sample(51))]).toEqual([copies, copies])
    })
  })

  it("draws its copies under names no mark has", () => {
    const others = [box({ x: 50 }, "a~1"), box({ x: 100 }, "a~from")]
    const dashed = (...dash: ReadonlyArray<number>) => scene([box({ paint: { stroke: "#111111", dash } }), ...others])
    for (const { marks } of Record.values(both(dashed(2, 2), dashed(4, 1), 0.25))) {
      expect(marks).toHaveLength(4)
      expect(new Set(Array.map(marks, (m) => m.id)).size).toBe(4)
    }
  })
})

describe("a group that moves and fades", () => {
  const held = (x: number, opacity: number) =>
    scene([box({ group: "g" })], { groups: [{ id: "g", transform: [1, 0, 0, 1, x, 0], opacity }] })

  it("goes by the weights, in a transition as in a blend", () => {
    for (const frame of Record.values(both(held(0, 1), held(80, 0.5), 0.25))) {
      expect(frame.groups).toEqual([{ id: "g", transform: [1, 0, 0, 1, 20, 0], opacity: 0.875 }])
    }
  })

  it("goes on where a curve runs past an end, and is drawn no more than that end draws it", () => {
    // Half as far again past either end: 120 and -40 px, at the end's own opacity.
    for (const [share, x, opacity] of [[1.5, 120, 0.5], [-0.5, -40, 1]] as const) {
      const curve = Curve.custom(() => share)
      const past = Transition.between(held(0, 1), held(80, 0.5), { duration: 100, curve }).sample(50)
      for (const frame of [past, Morph.between(held(0, 1), held(80, 0.5), share)]) {
        expect(frame.groups).toEqual([{ id: "g", transform: [1, 0, 0, 1, x, 0], opacity }])
      }
    }
  })

  it("under less motion cross-fades what is in it, from where it was to where it is", () => {
    const tr = Transition.reduced(Transition.between(held(0, 1), held(80, 1), linear), { fade: 100 })
    const drawn = Array.map(Scene.placed(tr.sample(25)).marks, (m) => [Scene.bounds([m]).x, m.paint?.opacity])
    expect(drawn).toEqual([[0, 0.75], [80, 0.25]])
  })
})

describe("a mark that leaves a group", () => {
  const clip: Scene.ClipShape = { _tag: "Rect", x: 60, y: 0, width: 40, height: 20 }
  const stays = box({ x: 60, group: "g" }, "stays")
  const from = scene([box({ group: "g" }, "leaves"), stays], { groups: [{ id: "g" }] })
  /** The mark that leaves, a hundredth of the way on, and the group it is drawn in. */
  const leaving = (to: Scene.Scene) => {
    const frame = Transition.between(from, to, linear).sample(1)
    const mark = markOf(frame, "leaves")
    return { mark, group: groupOf(frame, mark?.group ?? "") }
  }

  it("is not cut to a clip that only the later drawing gives the group", () => {
    const { group, mark } = leaving(scene([stays], { groups: [{ id: "g", clip }] }))
    expect(mark?.paint?.opacity).toBeCloseTo(0.99, 9)
    expect(group).toEqual({ id: "g~1" })
  })

  it("is not cut to a clip that only the later drawing gives a group around it", () => {
    const inner = scene([box({ group: "in" }, "leaves"), stays], { groups: [{ id: "g" }, { id: "in", parent: "g" }] })
    const to = scene([stays], { groups: [{ id: "g", clip }, { id: "in", parent: "g" }] })
    const frame = Transition.between(inner, to, linear).sample(1)
    const group = groupOf(frame, markOf(frame, "leaves")?.group ?? "")
    expect([group, groupOf(frame, group?.parent ?? "")]).toEqual([{ id: "in~1", parent: "g~1" }, { id: "g~1" }])
  })

  it("goes with the group where the two drawings give it another place alone", () => {
    const { group } = leaving(scene([stays], { groups: [{ id: "g", transform: [1, 0, 0, 1, 50, 0] }] }))
    expect(group).toEqual({ id: "g", transform: [1, 0, 0, 1, 0.5, 0] })
  })
})

describe("a transition for less motion", () => {
  it("leaves alone what draws the same, whether a default is written out or left out", () => {
    const words = (font: Partial<Scene.Text["font"]>) =>
      text("words", ["Still"], { font: { family: "sans-serif", size: 10, ...font } })
    const written = scene([
      box({ radius: 0 }),
      image("picture", "a.png", { radius: 0, fit: "cover", focus: [0.5, 0.5] }),
      words({ weight: 400, lineHeight: 1.25, style: "normal" })
    ])
    const left = scene([box(), image("picture", "a.png"), words({})])
    const { marks } = Transition.reduced(Transition.between(written, left, linear)).sample(50)
    expect(Array.map(marks, (m) => [m.id, m.paint?.opacity ?? 1])).toEqual([["a", 1], ["picture", 1], ["words", 1]])
  })

  const inGroup = (id: string, transform?: Scene.Matrix) =>
    scene([box({ group: id })], { groups: [{ id, ...(transform && { transform }) }] })
  const regrouped: ReadonlyArray<readonly [string, Scene.Scene, Scene.Scene]> = [
    ["comes into a group that moves nothing", scene([box()]), inGroup("g")],
    ["is in a group that takes another name", inGroup("g", [1, 0, 0, 1, 5, 0]), inGroup("h", [1, 0, 0, 1, 5, 0])],
    ["is in a group that writes a default out", inGroup("g"), inGroup("g", [1, 0, 0, 1, 0, 0])]
  ]
  for (const [name, from, to] of regrouped) {
    it(`leaves alone a mark that ${name}`, () => {
      const { marks } = Transition.reduced(Transition.between(from, to, linear)).sample(50)
      expect(Array.map(marks, (m) => [m.id, m.paint?.opacity ?? 1])).toEqual([["a", 1]])
    })
  }

  it("cross-fades one mark that both drawings share where its group moved", () => {
    const own = box({ group: "g" })
    const at = (x: number) => scene([own], { groups: [{ id: "g", transform: [1, 0, 0, 1, x, 0] }] })
    const { marks } = Transition.reduced(Transition.between(at(0), at(80), linear)).sample(50)
    expect(Array.map(marks, (m) => m.paint?.opacity)).toEqual([0.5, 0.5])
  })

  const looks: ReadonlyArray<readonly [string, Partial<Scene.Group>]> = [
    ["another opacity", { opacity: 0.2 }],
    ["a clip", { clip: { _tag: "Rect", x: 0, y: 0, width: 10, height: 10 } }],
    ["an effect", { effect: "soft" }],
    ["a blend", { blend: "multiply" }]
  ]
  for (const [name, look] of looks) {
    it(`cross-fades a mark that stays where its group gets ${name}, or loses it`, () => {
      const plain = inGroup("g")
      const other = scene([box({ group: "g" })], { groups: [{ id: "g", ...look }] })
      const quarter = (from: Scene.Scene, to: Scene.Scene) => {
        const frame = Transition.reduced(Transition.between(from, to, linear)).sample(25)
        return Array.map(frame.marks, (m) => [groupOf(frame, m.group ?? ""), m.paint?.opacity])
      }
      expect(quarter(plain, other)).toEqual([[{ id: "g~1" }, 0.75], [{ id: "g", ...look }, 0.25]])
      expect(quarter(other, plain)).toEqual([[{ id: "g~1", ...look }, 0.75], [{ id: "g" }, 0.25]])
    })
  }

  it("holds a pinned pose, on what fades out as on what fades in", () => {
    const pinnedPoses = new Map([["a", { x: 12 }]])
    const tr = Transition.between(scene([box()]), scene([box({ x: 60 })]), { ...linear, pinnedPoses })
    expect(Array.map(Transition.reduced(tr).sample(50).marks, (m) => m.pose)).toEqual([{ x: 12 }, { x: 12 }])
  })

  it("keeps a text legible, as the transition it is made from does", () => {
    // Half way from black on white to white on black both are one grey, #636363: the guard alone tells them apart. Its
    // search stops within a byte of 4.5, which is 0.06 there.
    const tr = Transition.between(contrastCard("#ffffff", "#000000"), contrastCard("#000000", "#ffffff"), {
      ...linear,
      contrast: { min: 4.5, policy: "hold" }
    })
    const frame = Transition.reduced(tr).sample(50)
    const read = (id: string) => resolveRgb(frame, markOf(frame, id)?.paint?.fill) ?? [0, 0, 0]
    expect(read("card")).toEqual([0x63, 0x63, 0x63])
    expect(wcagContrast(read("lbl"), read("card"))).toBeGreaterThan(4.44)
  })

  it("pairs as the transition it is made from does, and as a copy of one does, which keeps its length", () => {
    // One place, two ids: by id they are two marks, and by part one that stays.
    const tr = Transition.between(scene([box({ part: "p" })]), scene([box({ part: "p" }, "b")]), {
      ...linear,
      match: "id"
    })
    const copy: Transition.Transition = { ...tr, sample: (ms) => tr.sample(ms) }
    expect(Duration.toMillis(copy.duration)).toBe(100)
    expect(Transition.reduced(tr).sample(50).marks).toHaveLength(2)
    expect(Transition.reduced(copy).sample(50)).toEqual(Transition.reduced(tr).sample(50))
  })
})

describe("a line", () => {
  const line = (id: string, ...ends: ReadonlyArray<readonly [number, number]>) =>
    scene([poly(id, ends, { closed: false, extra: { role: "edge", row: 1, paint: { stroke: "#111111" } } })])
  const from = line("e", [0, 0], [100, 0])
  /** Where a frame's line starts. */
  const startOf = (s: Scene.Scene) =>
    Array.flatMap(s.marks, (m) => (isPath(m) ? Array.take(m.outline.contours[0]?.points ?? [], 2) : []))

  it("keeps its direction in a transition, so it stays between the parts it joins", () => {
    const frames = both(from, line("e", [100, 40], [0, 40]), 0.25)
    expect([startOf(frames.transition), startOf(frames.morph)]).toEqual([[25, 10], [25, 10]])
  })

  it("keeps its direction where it gets another bend too, in a blend as in a transition", () => {
    const frames = both(from, line("e", [100, 40], [50, 60], [0, 40]), 0.25)
    expect([startOf(frames.transition), startOf(frames.morph)]).toEqual([[25, 10], [25, 10]])
  })

  /** An arrow of one name between parts of a group, each part a box 20 px wide at its place across. */
  const arrow = (parts: Record<string, number>, [start, end]: readonly [number, number]) =>
    scene([
      box({ x: -20, y: -20, width: 400, height: 80, role: "group", part: "g" }, "g"),
      ...Array.map(Record.toEntries(parts), ([part, x]) => box({ x, y: 0, width: 20, height: 20, part }, part)),
      poly("e", [[start, 10], [end, 10]], {
        closed: false,
        extra: { role: "edge", part: "e", paint: { stroke: "#111111" } }
      }),
      box({ x: end - 2, y: 8, width: 4, height: 4, role: "edge", part: "e" }, "e#head0")
    ])
  /** Each of the arrow's marks half way: its name, how far it is in, and where across. */
  const half = (one: Scene.Scene, other: Scene.Scene) =>
    Array.flatMap(Transition.between(one, other, linear).sample(50).marks, (m) => {
      const { width, x } = Scene.bounds([m])
      return m.role === "edge" ? [[m.id, m.paint?.opacity ?? 1, x, x + width]] : []
    })

  it("turned round between parts that stay fades out as it was and in as it is, with its head", () => {
    const parts = { a: 0, b: 100 }
    expect(half(arrow(parts, [20, 100]), arrow(parts, [100, 20]))).toEqual([
      ["e~1", 0.5, 20, 100],
      ["e#head0~1", 0.5, 98, 102],
      ["e", 0.5, 20, 100],
      ["e#head0", 0.5, 18, 22]
    ])
  })

  it("stays one with its head where its parts trade places, and where one of its ends goes to another part", () => {
    expect(half(arrow({ a: 0, b: 100 }, [20, 100]), arrow({ a: 100, b: 0 }, [100, 20]))).toEqual([
      ["e", 1, 60, 60],
      ["e#head0", 1, 58, 62]
    ])
    const parts = { a: 100, b: 200, c: 0 }
    expect(half(arrow(parts, [120, 200]), arrow(parts, [100, 20]))).toEqual([
      ["e", 1, 110, 110],
      ["e#head0", 1, 108, 112]
    ])
  })

  it("that becomes another line runs the way round that moves it least, in a blend too", () => {
    const frames = both(from, line("f", [100, 40], [0, 40]), 0.25, { match: "row" })
    expect([startOf(frames.transition), startOf(frames.morph)]).toEqual([[0, 10], [0, 10]])
  })

  describe("with a head, that becomes another line in a blend", () => {
    const endOf = (s: Scene.Scene) =>
      Array.flatMap(s.marks, (m) => (isPath(m) ? Array.takeRight(m.outline.contours[0]?.points ?? [], 2) : []))

    it("ends at the head drawn beside it all the way", () => {
      const arrow = (id: string, start: readonly [number, number], [x, y]: readonly [number, number]) =>
        scene([
          ...line(id, start, [x, y]).marks,
          box({ x: x - 2, y: y - 2, width: 4, height: 4, role: "edge", row: 1 }, `${id}#head0`)
        ])
      const mid = Morph.between(arrow("e", [0, 0], [100, 0]), arrow("f", [100, 40], [0, 40]), 0.25, { match: "row" })
      expect(endOf(mid)).toEqual([75, 10])
      expect(markOf(mid, "e#head0")).toMatchObject({ x: 73, y: 8 })
    })

    it("keeps the head its paint names at its end, where it gets another bend too", () => {
      const headed = (s: Scene.Scene) =>
        scene(Array.map(s.marks, (m): Scene.Mark => ({ ...m, paint: { ...m.paint, head: "arrow" } })))
      const ends = Array.map(
        [line("f", [100, 40], [0, 40]), line("f", [100, 40], [50, 60], [0, 40])],
        (to) => endOf(Morph.between(headed(from), headed(to), 0.25, { match: "row" }))
      )
      expect(ends).toEqual([[75, 10], [75, 10]])
    })
  })
})

describe("a label of several pieces", () => {
  /** "a b" with its `b` filled so, in a text filled with `ink`, where one is given. */
  const label = (fill: string | undefined, ink?: string, size = 14) =>
    text("t", ["a b"], {
      widths: [2 * size],
      pieces: [[
        { text: "a ", width: 1.5 * size, span: 0 },
        { text: "b", width: size / 2, span: 1, ...(fill !== undefined && { fill }) }
      ]],
      font: { family: "sans-serif", size },
      ...(ink !== undefined && { paint: { fill: ink } })
    })
  const fills = (s: Scene.Scene) =>
    Array.map(s.marks, (m) => isText(m) ? Array.map(Array.flatten(m.pieces ?? []), ({ fill }) => fill) : [])

  // Between black and white a mix is the grey whose OKLab lightness is the share: a quarter is #222222, half #636363 and
  // three quarters #aeaeae.
  it("mixes the colour of the one that changes, and leaves the others as their text is", () => {
    for (const frame of Record.values(both(scene([label("#000000")]), scene([label("#ffffff")]), 0.25))) {
      expect(fills(frame)).toEqual([[undefined, "#222222"]])
    }
  })

  it("mixes from its text's colour, or its ink, where one drawing names none for it", () => {
    for (const [ink, to, mixed] of [["#ffffff", "#000000", "#aeaeae"], [undefined, "#ffffff", "#222222"]] as const) {
      for (const frame of Record.values(both(scene([label(undefined, ink)]), scene([label(to, ink)]), 0.25))) {
        expect(fills(frame)).toEqual([[undefined, mixed]])
      }
    }
  })

  it("mixes a palette's token as each drawing reads it, light and dark", () => {
    const look = (light: string, dark: string) => scene([label("accent")], { palette: { accent: { light, dark } } })
    for (const frame of Record.values(both(look("#000000", "#ffffff"), look("#ffffff", "#ffffff"), 0.5))) {
      const [[, token = ""] = []] = fills(frame)
      expect(frame.palette[token]).toEqual({ light: "#636363", dark: "#ffffff" })
    }
  })

  it("cross-fades where one of them is filled with a gradient, each drawing's under a name of its own", () => {
    const filled = (color: string) =>
      scene([label("warm")], {
        defs: {
          fills: { warm: { _tag: "LinearGradient", angle: 0, stops: [{ offset: 0, color }, { offset: 1, color }] } }
        }
      })
    const frame = Transition.between(filled("#cc0000"), filled("#00cc00"), linear).sample(25)
    const [[, leaving = ""] = [], [, coming = ""] = []] = fills(frame)
    expect(Array.map([leaving, coming], (name) => frame.defs?.fills?.[name])).toEqual([
      filled("#cc0000").defs?.fills?.["warm"],
      filled("#00cc00").defs?.fills?.["warm"]
    ])
    expect(Array.map(frame.marks, (m) => m.paint?.opacity)).toEqual([0.75, 0.25])
  })

  it("is one text that grows, not two that cross", () => {
    for (const frame of Record.values(both(scene([label("#000000")]), scene([label("#000000", undefined, 28)]), 0.5))) {
      expect(Array.map(frame.marks, (m) => isText(m) && m.font.size)).toEqual([21])
    }
  })

  /** "12 ms", its `ms` set at 10 px where the rest is 14, or both as many times larger. */
  const reading = (by = 1) =>
    text("t", ["12 ms"], {
      widths: [30 * by],
      pieces: [[
        { text: "12 ", width: 20 * by, span: 0 },
        { text: "ms", width: 10 * by, span: 1, font: { size: 10 * by } }
      ]],
      font: { family: "sans-serif", size: 14 * by }
    })
  const sizes = (s: Scene.Scene) =>
    Array.flatMap(
      s.marks,
      (m) => isText(m) ? Array.map(Array.flatten(m.pieces ?? []), (p) => [p.width, p.font?.size]) : []
    )

  it("grows whole, a piece that has a size of its own as the rest does", () => {
    for (const frame of Record.values(both(scene([reading()]), scene([reading(2)]), 0.5))) {
      expect(sizes(frame)).toEqual([[30, undefined], [15, 15]])
    }
  })

  it("keeps a piece's size beside the rest where it fades into other words, however wide they are", () => {
    // Both are 14 px, so the words fading out are too, across the 165 px between 30 and 300: 5.5 times as wide.
    const long = text("t", ["a much longer label"], { widths: [300], font: { family: "sans-serif", size: 14 } })
    for (const frame of Record.values(both(scene([reading()]), scene([long]), 0.5))) {
      expect(sizes(frame)).toEqual([[110, undefined], [55, expect.closeTo(10, 6)]])
    }
  })
})

describe("a whole and the pieces it splits into", () => {
  const at = (x: number, id: string, more: Partial<Scene.Rect> = {}) => box({ x, ...more }, id)
  const whole = scene([at(0, "whole")])
  const pieces = scene([at(100, "left"), at(150, "right")])
  const splits = [{ whole: "whole", pieces: ["left", "right"] }]
  /** Where each mark of a frame stands, and how much of it is drawn. */
  const drawn = (s: Scene.Scene) =>
    Array.map(s.marks, (m) => [isRect(m) ? round6(m.x) : m.id, round6(m.paint?.opacity ?? 1)])

  it("turn into one another, each in full, in a blend as in a transition", () => {
    // A quarter of the way from 0 to 100 and to 150, and a quarter of the way back.
    for (const frame of Record.values(both(whole, pieces, 0.25, { splits }))) {
      expect(drawn(frame)).toEqual([[25, 1], [37.5, 1]])
    }
    for (const frame of Record.values(both(pieces, whole, 0.25, { splits }))) {
      expect(drawn(frame)).toEqual([[75, 1], [112.5, 1]])
    }
  })

  it("do so among any number of drawings, whichever of them draw the whole", () => {
    const later = scene([at(40, "left"), at(240, "right")])
    const moved = scene([at(80, "whole")])
    // left: 0/2 + 100/4 + 40/4, right: 0/2 + 150/4 + 240/4.
    expect(drawn(Morph.blend([whole, pieces, later], [0.5, 0.25, 0.25], { splits }))).toEqual([[35, 1], [97.5, 1]])
    // left: 0/4 + 80/4 + 100/2, right: 0/4 + 80/4 + 150/2.
    expect(drawn(Morph.blend([whole, moved, pieces], [0.25, 0.25, 0.5], { splits }))).toEqual([[70, 1], [95, 1]])
  })

  it("are drawn as they are where one drawing alone weighs", () => {
    expect(Array.map(Morph.between(whole, pieces, 0, { splits }).marks, (m) => m.id)).toEqual(["whole"])
    expect(Array.map(Morph.between(whole, pieces, 1, { splits }).marks, (m) => m.id)).toEqual(["left", "right"])
  })

  it("are drawn where the whole was, between what is under it and over it", () => {
    const among = (s: Scene.Scene) => scene([at(300, "under"), ...s.marks, at(300, "over")])
    for (const frame of Record.values(both(among(whole), among(pieces), 0.25, { splits }))) {
      expect(drawn(frame)).toEqual([[300, 1], [25, 1], [37.5, 1], [300, 1]])
    }
  })

  it("leave a piece to itself that the drawing of the whole has too, the whole among its own pieces", () => {
    const self = [{ whole: "a", pieces: ["a", "b"] }]
    // `a` from 0 to 40, and `b` out of it, from 0 to 100.
    const frames = both(scene([at(0, "a")]), scene([at(40, "a"), at(100, "b")]), 0.5, { splits: self })
    for (const frame of Record.values(frames)) expect(drawn(frame)).toEqual([[20, 1], [50, 1]])
    // `left` from 10 to 100, and `right` alone out of the whole, from 0 to 150.
    const mid = Morph.between(scene([at(0, "whole"), at(10, "left")]), pieces, 0.5, { splits })
    expect(drawn(mid)).toEqual([[75, 1], [55, 1]])
  })

  it("named by their part, take no mark the whole can't turn into", () => {
    const named = scene([at(100, "box", { part: "left" }), text("words", ["Left"], { part: "left" })])
    // The box comes out of the whole, half way from 0 to 100; the words only fade.
    for (const frame of Record.values(both(whole, named, 0.5, { splits }))) {
      expect(drawn(frame)).toEqual([[50, 1], ["words", 0.5]])
    }
  })
})

describe("what the two drawings differ in beside their marks", () => {
  it("a pinned pose holds in a transition too", () => {
    const pinnedPoses = new Map([["a", { x: 12 }]])
    const frames = both(scene([box()]), scene([box({ x: 60 })]), 0.5, { pinnedPoses })
    for (const frame of Record.values(frames)) expect(markOf(frame, "a")?.pose).toEqual({ x: 12 })
  })

  it("a mark only one drawing has is painted by its own palette, whichever weighs more", () => {
    const own = (light: string, ...ids: ReadonlyArray<string>) =>
      scene(Array.map(ids, (id) => box({ paint: { fill: "accent" } }, id)), { palette: { accent: { light } } })
    for (const frame of Record.values(both(own("#111111", "a", "b"), own("#eeeeee", "a"), 0.75))) {
      expect(frame.palette[markOf(frame, "b")?.paint?.fill ?? ""]?.light).toBe("#111111")
    }
  })

  it("the canvas stops at its end where a curve runs past it, and a mark runs on", () => {
    const past = Morph.between(scene([box()], { width: 100 }), scene([box({ x: 50 })], { width: 200 }), 1.2)
    expect([past.width, Scene.bounds(past.marks).x]).toEqual([200, 60])
  })

  it("`anchor` names one drawing for the camera, whichever weighs more", () => {
    const cameras = Array.map([0, 170, -170], turnDeg)
    const states = Array.map(cameras, (camera) => scene([box()], { camera }))
    for (const weights of [[0.3, 0.36, 0.34], [0.34, 0.3, 0.36], [0.36, 0.34, 0.3]]) {
      expect(Morph.blend(states, weights, { anchor: 0 }).camera).toEqual(
        Array.map(Morph.blendTransforms(cameras, weights, { anchor: 0 }), (n) => expect.closeTo(n, 9))
      )
    }
  })
})
