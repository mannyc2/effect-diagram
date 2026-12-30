/**
 * What `Scene.lint` and `Scene.overlaps` say of a scene, each check right at its limit, and what each passes over. A
 * line of words is 8 a character, from 15.2 above its baseline to 4 below it; its letters fill the inner 90% by 60%.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import { box, line, sceneOf, words } from "./paintedMarks.ts"

type Marks = ReadonlyArray<Scene.Mark>
type Groups = ReadonlyArray<Scene.Group>

const codes = (scene: Scene.Scene, options?: Scene.LintOptions) => Array.map(Scene.lint(scene, options), (p) => p.code)
/** The scene shown at a scale to fit its page. */
const shownAt = (scale: number): Partial<Scene.Scene> => ({ fit: { ...Scene.empty(200, 100).fit, scale } })
const image = (href: string, more?: Partial<Scene.Image>): Scene.Image => ({
  _tag: "Image",
  id: "picture",
  role: "node",
  x: 10,
  y: 10,
  width: 100,
  height: 60,
  href,
  ...more
})

describe("the groups of a scene", () => {
  const within = (id: string, group?: string) => box(id, [10, 10, 30, 30], { group })
  const defs: Scene.Defs = { effects: { lift: { _tag: "Shadow", dx: 0, dy: 2, blur: 4, color: "#000000" } } }
  const cases: ReadonlyArray<readonly [name: string, groups: Groups, marks: Marks, said: ReadonlyArray<string>]> = [
    ["pass, each with an id and a parent of its own", [{ id: "g", parent: "h" }, { id: "h" }], [within("a", "g")], []],
    ["are said when two have one id", [{ id: "g" }, { id: "g" }], [], ["duplicate-id"]],
    ["are said when the scene lacks a parent", [{ id: "g", parent: "h" }], [], ["dangling-ref"]],
    [
      "are said when marks name one it lacks, once a group",
      [],
      [within("a", "x"), within("b", "x"), within("c", "y")],
      [
        "dangling-ref",
        "dangling-ref"
      ]
    ],
    ["pass with an effect the scene defines", [{ id: "g", effect: "lift" }], [], []],
    ["are said for each effect it lacks", [{ id: "g", effect: ["glow", "lift", "rim"] }], [], [
      "unknown-effect",
      "unknown-effect"
    ]],
    ["pass when see-through and drawn in one run", [{ id: "g", opacity: 0.5 }], [
      within("a"),
      within("b", "g"),
      within("c", "g"),
      within("d", "g"),
      within("e")
    ], []],
    ["are said when see-through and drawn in two runs", [{ id: "g", opacity: 0.5 }], [
      within("a", "g"),
      within("b"),
      within("c", "g")
    ], ["split-group"]],
    ["pass when solid and drawn in two runs", [{ id: "g", opacity: 1 }, { id: "h" }], [
      within("a", "g"),
      within("b", "h"),
      within("c", "g"),
      within("d", "h")
    ], []],
    ["pass when see-through and empty", [{ id: "g", opacity: 0.5 }], [], []],
    ["count what a group inside holds as their own run", [{ id: "g", opacity: 0.5 }, { id: "h", parent: "g" }], [
      within("a", "g"),
      within("b", "h"),
      within("c", "g")
    ], []]
  ]
  for (const [name, groups, marks, said] of cases) {
    it(name, () => {
      expect(codes(sceneOf(marks, { groups, defs }), { checks: ["groups"] })).toEqual(said)
    })
  }

  it("are said once a loop, with the groups of the loop, and none that only hangs from it", () => {
    const loops = (groups: Groups) =>
      Array.map(Scene.lint(sceneOf([], { groups }), { checks: ["groups"] }), (p) => [p.code, p.related])
    expect(loops([{ id: "a", parent: "a" }])).toEqual([["cycle", ["a"]]])
    expect(loops([{ id: "b", parent: "a" }, { id: "a", parent: "b" }])).toEqual([["cycle", ["a", "b"]]])
    expect(loops([{ id: "a", parent: "b" }, { id: "b", parent: "c" }, { id: "c", parent: "a" }]))
      .toEqual([["cycle", ["a", "b", "c"]]])
    // One that sorts before the loop's groups, and one after.
    for (const id of ["0", "z"]) {
      expect(loops([{ id: "a", parent: "b" }, { id: "b", parent: "a" }, { id, parent: "a" }]), id)
        .toEqual([["cycle", ["a", "b"]]])
    }
  })
})

describe("what a mark names that no writer draws", () => {
  it("is a picture's address no writer loads", () => {
    expect(codes(sceneOf([image("cat.png")]))).toEqual([])
    expect(codes(sceneOf([image("javascript:alert(1)")]))).toEqual(["missing-image"])
  })

  it("is each effect the scene does not define", () => {
    const defs: Scene.Defs = { effects: { soft: { _tag: "Blur", radius: 2 } } }
    const wearing = (effect: string | ReadonlyArray<string>) =>
      codes(sceneOf([box("a", [10, 10, 30, 30], { paint: { effect } })], { defs }))
    expect(wearing("soft")).toEqual([])
    expect(wearing(["glow", "soft", "rim"])).toEqual(["unknown-effect", "unknown-effect"])
  })
})

describe("a colour no writer draws", () => {
  const palette = { accent: { light: "#3050d0" }, canvas: { light: "#ffffff" } }
  const sky: Scene.FillDef = { _tag: "LinearGradient", angle: 0, stops: [{ offset: 0, color: "accent" }] }
  const said = (paint: Scene.Paint, defs: Scene.Defs = { fills: { sky } }) =>
    Array.map(
      Scene.lint(sceneOf([box("a", [10, 10, 30, 30], { part: "nodes/a", paint })], { palette, defs }), {
        checks: ["names"]
      }),
      ({ at, code, expected, severity }) => ({ at, code, expected, severity })
    )
  const lost = (at: string, ...near: ReadonlyArray<string>) => ({
    at,
    code: "wrong-value",
    expected: near.length === 0 ? undefined : near,
    severity: "warning"
  })

  it("is said of a mark's fill and of its line, where the mark is, with the name nearest it", () => {
    expect(said({ fill: "acent" })).toEqual([lost("/nodes/a", "accent")])
    expect(said({ fill: "accent", stroke: "crimsom" })).toEqual([lost("/nodes/a", "crimson")])
    expect(said({ fill: "skyy" })).toEqual([lost("/nodes/a", "sky")])
    // Nothing the scene or CSS names is a third of its letters away.
    expect(said({ fill: "brandPrimary" })).toEqual([lost("/nodes/a")])
  })

  it("is said of a piece of a line of words that has a fill of its own, once a colour", () => {
    const piece = (text: string, fill?: string) => ({ text, width: 8 * text.length, span: 0, ...(fill && { fill }) })
    const pieces = [[piece("ab", "acent"), piece("c"), piece("d", "acent"), piece("e", "accent")]]
    const label = words("a", [10, 40], "abcde", { part: "nodes/a", paint: { fill: "accent" }, pieces })
    expect(Scene.lint(sceneOf([label], { palette }), { checks: ["names"] })).toEqual([{
      ...lost("/nodes/a", "accent"),
      message: "a's fill acent is neither a colour of the scene nor a CSS colour; the nearest is accent"
    }])
  })

  it("is said of what a gradient, a pattern and an effect are coloured with", () => {
    const cases: ReadonlyArray<readonly [name: string, defs: Scene.Defs]> = [
      ["a stop", { fills: { f: { _tag: "RadialGradient", stops: [{ offset: 0, color: "acent" }] } } }],
      ["a tile", { fills: { f: { _tag: "Pattern", kind: "dots", size: 8, color: "acent" } } }],
      ["a ground", { fills: { f: { _tag: "Pattern", kind: "dots", size: 8, color: "accent", background: "acent" } } }],
      ["a glow", { effects: { e: { _tag: "Glow", blur: 6, color: "acent" } } }],
      ["a sticker's shadow", {
        effects: {
          e: { _tag: "Sticker", width: 2, color: "accent", shadow: { dx: 0, dy: 1, blur: 1, color: "acent" } }
        }
      }]
    ]
    for (const [name, defs] of cases) expect(said({}, defs), name).toEqual([lost("", "accent")])
    // A gradient's name is a mark's to give: it is no colour of a stop.
    expect(said({}, { fills: { sky, f: { ...sky, stops: [{ offset: 0, color: "sky" }] } } })).toEqual([lost("")])
  })

  it("is none of the scene's own, CSS's, or a call that a browser works out", () => {
    const drawn = [
      "accent",
      "sky",
      "none",
      "transparent",
      "currentColor",
      "RebeccaPurple",
      "#30f8",
      "rgb(1 2 3 / 50%)",
      "var(--ink)",
      "color-mix(in oklab, red 20%, blue)"
    ]
    for (const colour of drawn) expect(said({ fill: colour, stroke: colour }), colour).toEqual([])
  })

  it("is one a writer drops: an address, or digits that are no colour", () => {
    for (const colour of ["url(#sky)", "var(--ink, url(x))", "#30f80", ""]) {
      expect(Array.map(said({ fill: colour }), (p) => p.code), colour).toEqual(["wrong-value"])
    }
  })
})

describe("a mark's place in the scene, 200 by 100", () => {
  const at = (x: number, y: number, more?: Partial<Scene.Scene>) => codes(sceneOf([box("a", [x, y, 30, 30])], more))

  it("may run out by a pixel on any side, and is said past that", () => {
    for (const [x, y] of [[-1, 10], [10, -1], [171, 10], [10, 71]] as const) expect(at(x, y), `${x}, ${y}`).toEqual([])
    for (const [x, y] of [[-1.5, 10], [10, -1.5], [171.5, 10], [10, 71.5]] as const) {
      expect(at(x, y), `${x}, ${y}`).toEqual(["wrong-value"])
    }
  })

  it("is not asked where a camera moves it, and is where none does", () => {
    const camera = [1, 0, 0, 1, 0, 0] as const
    const grouped = (group: Scene.Group) =>
      codes(sceneOf([box("a", [-20, 10, 30, 30], { group: "g" })], { camera, groups: [group] }))
    expect(at(-20, 10, { camera })).toEqual([])
    expect(grouped({ id: "g" })).toEqual([])
    expect(grouped({ id: "g", space: "viewport" })).toEqual(["wrong-value"])
    expect(grouped({ id: "g", parallax: 0 })).toEqual(["wrong-value"])
  })

  it("is said once when it is not a number, and nothing else is asked of the mark", () => {
    for (const v of [NaN, Infinity]) {
      expect(codes(sceneOf([words("w", [v, 50], "tiny", { font: { family: "half", size: 4 } })])), `${v}`)
        .toEqual(["wrong-value"])
      expect(codes(sceneOf([box("a", [v, 10, 5, 5], { part: "a" })])), `${v}`).toEqual(["wrong-value"])
    }
  })
})

describe("a mark to press", () => {
  const node = (width: number, height: number, more?: Partial<Scene.Rect>) =>
    box("a", [10, 10, width, height], { part: "a", ...more })
  const cases: ReadonlyArray<
    readonly [name: string, marks: Marks, small: number, more?: Partial<Scene.Scene>]
  > = [
    ["passes at 24 px each way", [node(24, 24)], 0],
    ["is said under 24 px across", [node(23.9, 60)], 1],
    ["is said under 24 px down", [node(60, 23.9)], 1],
    ["passes when a map draws it at 24 px", [node(12, 12, { transform: [2, 0, 0, 2, 0, 0] })], 0],
    ["passes at 48 px shown at half its size", [node(48, 48)], 0, shownAt(0.5)],
    ["is said at 47 px shown at half its size", [node(47, 47)], 1, shownAt(0.5)],
    ["passes when another shape of its part is large enough", [node(10, 10), node(60, 60, { id: "b" })], 0],
    ["is said for each shape of a part when none is", [node(10, 10), node(12, 12, { id: "b" })], 2],
    ["is said for a handle, whatever its part's shape", [node(60, 60), node(10, 10, { id: "b", role: "handle" })], 1],
    ["passes when it is no part's", [box("a", [10, 10, 5, 5])], 0],
    ["passes when it is only drawn", [node(5, 5, { role: "decoration" })], 0],
    ["passes when it is words", [words("w", [10, 50], "a", { part: "a", role: "node" })], 0]
  ]
  for (const [name, marks, small, more] of cases) {
    it(name, () => {
      expect(codes(sceneOf(marks, more), { checks: ["small-target"] })).toEqual(
        Array.take(["small-target", "small-target"], small)
      )
    })
  }
})

describe("the size of words", () => {
  const sized = (size: number, more?: Partial<Scene.Text>) =>
    words("w", [20, 50], "word", { font: { family: "half", size }, ...more })
  const cases: ReadonlyArray<
    readonly [name: string, mark: Scene.Mark, said: boolean, more?: Partial<Scene.Scene>, options?: Scene.LintOptions]
  > = [
    ["passes at 11 px", sized(11), false],
    ["is said under 11 px", sized(10.9), true],
    ["passes at the least asked", sized(14), false, {}, { minText: 14 }],
    ["is said under the least asked", sized(13.9), true, {}, { minText: 14 }],
    ["passes small when a map draws it large", sized(6, { transform: [2, 0, 0, 2, 0, 0] }), false],
    ["is told by its height when that is drawn smaller", sized(20, { transform: [1, 0, 0, 0.5, 0, 0] }), true],
    ["is told by its width when that is drawn smaller", sized(20, { transform: [0.5, 0, 0, 1, 0, 0] }), true],
    ["is as large turned", sized(12, { transform: [0, 1, -1, 0, 100, 0] }), false],
    ["is said when the scene is shown smaller", sized(20), true, shownAt(0.5)]
  ]
  for (const [name, mark, said, more, options] of cases) {
    it(name, () => {
      expect(codes(sceneOf([mark], more), { checks: ["small-text"], ...options })).toEqual(said ? ["small-text"] : [])
    })
  }
})

describe("where words may stand", () => {
  // Words 32 wide and 19.2 high, their top 15.2 above the baseline, in an area from (20, 20) to (120, 80).
  const safeArea = { x: 20, y: 20, width: 100, height: 60 }
  const at = (x: number, baseline: number, options: Scene.LintOptions = { safeArea }) =>
    codes(sceneOf([words("w", [x, baseline], "word")]), options)

  it("is up to the safe area's edges, and half a pixel past them", () => {
    for (const [x, y] of [[20, 50], [19.6, 50], [88.4, 50], [50, 34.8], [50, 76.4]] as const) {
      expect(at(x, y), `${x}, ${y}`).toEqual([])
    }
    for (const [x, y] of [[19, 50], [89, 50], [50, 34], [50, 77]] as const) {
      expect(at(x, y), `${x}, ${y}`).toEqual(["outside-safe-area"])
    }
  })

  it("is not asked where no area is given", () => {
    expect(at(1, 50, {})).toEqual([])
  })

  it("is not asked of words wholly outside the frame, when only those in it count", () => {
    const small = (x: number, inFrame?: boolean, y = 50) =>
      codes(sceneOf([words("w", [x, y], "word", { font: { family: "half", size: 8 } })]), {
        checks: ["small-text"],
        inFrame
      })
    expect(small(250, true)).toEqual([])
    expect(small(190, true)).toEqual(["small-text"])
    expect(small(250, false)).toEqual(["small-text"])
    expect(small(250)).toEqual(["small-text"])
    // By a hair on each side: the words are 32 wide, and go from 7.6 above their baseline to 2 below it.
    for (const [x, y] of [[-32.1, 50], [200.1, 50], [20, -2.1], [20, 107.7]] as const) {
      expect(small(x, true, y), `${x}, ${y}`).toEqual([])
    }
    for (const [x, y] of [[-31.9, 50], [199.9, 50], [20, -1.9], [20, 107.5]] as const) {
      expect(small(x, true, y), `${x}, ${y}`).toEqual(["small-text"])
    }
  })
})

describe("how words read", () => {
  // On white, #767676 is WCAG's lightest grey at 4.5:1 (4.54), and #777777 is under it (4.48).
  const palette = { canvas: { light: "#ffffff" }, text: { light: "#000000" } }
  const written = (fill: string | undefined, under: Marks = [], more?: Partial<Scene.Scene>) =>
    Scene.lint(sceneOf([...under, words("w", [20, 50], "word", { paint: { fill } })], { palette, ...more }))

  it("passes at 4.5:1 and is said under it, with what was asked", () => {
    expect(written(undefined)).toEqual([])
    expect(written("#767676")).toEqual([])
    expect(Array.map(written("#777777"), (p) => [p.code, p.expected])).toEqual([["low-contrast", 4.5]])
  })

  it("is asked in the dark too, when a colour has a dark of its own", () => {
    // Black on a canvas that goes black in the dark.
    const night = { ...palette, canvas: { light: "#ffffff", dark: "#000000" } }
    expect(Array.map(written(undefined, [], { palette: night }), (p) => p.code)).toEqual(["low-contrast"])
    expect(written(undefined, [], { palette: { ...night, text: { light: "#000000", dark: "#ffffff" } } })).toEqual([])
  })

  it("is not known on a picture", () => {
    expect(written("#ffffff")).toHaveLength(1)
    expect(written("#ffffff", [image("cat.png")])).toEqual([])
  })
})

describe("which checks run", () => {
  // A scene with something for every check to say.
  const scene = sceneOf([
    box("twice", [10, 10, 30, 30]),
    box("twice", [50, 10, 30, 30]),
    image("javascript:1"),
    box("out", [190, 10, 30, 30]),
    box("small", [100, 80, 5, 5], { part: "small" }),
    words("tiny", [10, 80], "tiny", { font: { family: "half", size: 8 } }),
    words("pale", [160, 95], "pale", { paint: { fill: "#ffffff" } }),
    words("over", [10, 82], "over", { group: "lost" })
  ], { palette: { canvas: { light: "#ffffff" }, text: { light: "#000000" } } })
  const safeArea = { x: 0, y: 0, width: 150, height: 100 }
  const each = [
    ["groups", "dangling-ref"],
    ["ids", "duplicate-id"],
    ["names", "missing-image"],
    ["bounds", "wrong-value"],
    ["small-target", "small-target"],
    ["small-text", "small-text"],
    ["outside-safe-area", "outside-safe-area"],
    ["contrast", "low-contrast"],
    ["overlaps", "overlap"]
  ] as const
  for (const [check, code] of each) {
    it(`${check} alone, when only it is asked`, () => {
      expect(codes(scene, { checks: [check], safeArea })).toEqual([code])
    })
  }

  it("every one when none is named, and none when the list is empty", () => {
    expect(new Set(codes(scene, { safeArea }))).toEqual(new Set(Array.map(each, ([, code]) => code)))
    expect(codes(scene, { checks: [], safeArea })).toEqual([])
  })
})

const over = (marks: Marks) => Array.map(Scene.overlaps(sceneOf(marks)), (p) => [p.at, p.related])

describe("words over words and lines", () => {
  // From x = 20 to 52 and y = 34.8 to 54.
  const first = words("first", [20, 50], "word")
  const next = (x: number, baseline: number) => words("next", [x, baseline], "word", { part: "b" })
  const through = line("wire", [0, 45], [200, 45])
  const plate = (fill: string | undefined) => box("plate", [10, 30, 60, 30], { paint: { fill } })

  it("may touch other words, or lie over them by half a pixel, and are said past that", () => {
    for (const [x, y] of [[52, 50], [51.6, 50], [20, 69.2], [20, 68.9]] as const) {
      expect(over([first, next(x, y)]), `${x}, ${y}`).toEqual([])
    }
    for (const [x, y] of [[51, 50], [20, 68]] as const) {
      expect(over([first, next(x, y)]), `${x}, ${y}`).toEqual([["/b", ["first"]]])
    }
  })

  it("are said over a line drawn before them, not under one drawn after", () => {
    expect(over([through, first])).toEqual([["", ["wire"]]])
    expect(over([first, through])).toEqual([])
    expect(over([line("wire", [0, 60], [200, 60]), first])).toEqual([])
  })

  it("are said over a line through them whichever way it goes, not over one past their corner", () => {
    const wire = (from: readonly [number, number], to: readonly [number, number]) =>
      over([line("wire", from, to), first])
    for (const [a, b] of [[[0, 45], [200, 45]], [[36, 0], [36, 90]], [[0, 20], [60, 60]]] as const) {
      expect(wire(a, b), `${b[0]}, ${b[1]}`).toEqual([["", ["wire"]]])
      expect(wire(b, a), `${a[0]}, ${a[1]}`).toEqual([["", ["wire"]]])
    }
    // Across the corners at (20, 34.8), (52, 34.8), (52, 54) and (20, 54), 2 px or more outside them.
    const corners = [[[8, 44], [30, 22]], [[42, 22], [64, 44]], [[42, 67], [64, 45]], [[8, 45], [30, 67]]] as const
    for (const [a, b] of corners) {
      expect(wire(a, b), `${b[0]}, ${b[1]}`).toEqual([])
      expect(wire(b, a), `${a[0]}, ${a[1]}`).toEqual([])
    }
  })

  it("pass where a filled shape between hides the line", () => {
    expect(over([through, plate("#ffffff"), first])).toEqual([])
    expect(over([through, plate("none"), first])).toEqual([["", ["wire"]]])
    expect(over([through, plate(undefined), first])).toEqual([["", ["wire"]]])
    expect(over([plate("#ffffff"), through, first])).toEqual([["", ["wire"]]])
  })

  it("pass inside an outline that closes", () => {
    const outline = Scene.polyline([{ x: 0, y: 45 }, { x: 200, y: 45 }, { x: 100, y: 0 }], { closed: true })
    expect(over([{ ...through, outline }, first])).toEqual([])
  })
})

describe("words over another part's shape", () => {
  // The words' letters run from x = 58.4 to 101.6 and from y = 38.64 to 50.16.
  const label = (more?: Partial<Scene.Text>) => words("label", [56, 50], "letter", { part: "a", ...more })
  const other = (more?: Partial<Scene.Rect>, at: readonly [number, number, number, number] = [50, 30, 60, 30]) =>
    box("other", at, { part: "b", paint: { fill: "#ffffff" }, ...more })
  const said = [["/a", ["other"]]]
  // The words' own part is a box elsewhere: words of a part with no shape belong to what they stand in.
  const home = box("home", [0, 70, 20, 20], { part: "a" })

  it("are said, unless it has no fill, is no part's, or is one the words show too", () => {
    expect(over([home, other(), label()])).toEqual(said)
    expect(over([home, other({ paint: { fill: "none" } }), label()])).toEqual([])
    expect(over([home, other({ paint: {} }), label()])).toEqual([])
    expect(over([home, other({ part: undefined }), label()])).toEqual([])
    expect(over([home, other({ part: "a" }), label()])).toEqual([])
    expect(over([home, other(), label({ parts: ["c", "b"] })])).toEqual([])
  })

  it("pass on what a drawing lies on: a region, a lane, a grid, an axis or an edge", () => {
    for (const role of ["group", "lane", "grid", "axis", "edge"] as const) {
      expect(over([home, other({ role }), label()]), role).toEqual([])
    }
    for (const role of ["series", "decoration"] as const) {
      expect(over([home, other({ role }), label()]), role).toEqual(said)
    }
  })

  it("are said when their letters lie on it, not when only the room round them does", () => {
    const beside: ReadonlyArray<readonly [number, number, number, number]> = [
      [102, 30, 40, 30],
      [0, 30, 58, 30],
      [50, 10, 60, 28],
      [50, 51, 60, 28]
    ]
    for (const at of beside) expect(over([home, other({}, at), label()]), `${at[0]}, ${at[1]}`).toEqual([])
    const onto: ReadonlyArray<readonly [number, number, number, number]> = [
      [100, 30, 40, 30],
      [0, 30, 60, 30],
      [50, 10, 60, 30],
      [50, 49, 60, 28]
    ]
    for (const at of onto) expect(over([home, other({}, at), label()]), `${at[0]}, ${at[1]}`).toEqual(said)
  })

  it("are said wherever it lies under them: in their middle or towards any corner", () => {
    // Three small squares as one shape: one under the letters, and one past the words on either side.
    for (const [x, y] of [[80, 44.4], [69.2, 41.5], [90.8, 41.5], [69.2, 47.3], [90.8, 47.3]] as const) {
      const squares = Array.flatMap(
        [[x, y], [40, 20], [120, 80]] as const,
        ([cx, cy]) => Scene.outline(box("dot", [cx - 2, cy - 2, 4, 4])).contours
      )
      const dots = { ...line("other", [0, 0], [1, 1]), role: "node", part: "b", paint: { fill: "#ffffff" } } as const
      expect(over([home, { ...dots, outline: Scene.cubicOutline(squares) }, label()]), `${x}, ${y}`).toEqual(said)
    }
  })

  it("are said on a round one's right and lower half", () => {
    // From 15 to 95 across and from 0 to 60 down.
    const round: Scene.Ellipse = {
      _tag: "Ellipse",
      id: "other",
      role: "node",
      part: "b",
      paint: { fill: "#ffffff" },
      cx: 55,
      cy: 30,
      rx: 40,
      ry: 30
    }
    expect(over([home, round, label()])).toEqual(said)
  })

  it("are said while a quarter of it shows past their own part's shape, from whichever side that hides it", () => {
    // Each reaches past the other's shape, so that the part itself does not sit on it.
    const own = (at: readonly [number, number, number, number]) =>
      box("own", at, { part: "a", paint: { fill: "#eeeeee" } })
    const quarters: ReadonlyArray<readonly [number, number, number, number]> = [
      [0, 30, 85, 30],
      [75, 30, 85, 30],
      [50, -50, 60, 96],
      [50, 43, 60, 100]
    ]
    for (const at of quarters) expect(over([other(), own(at), label()]), `${at[0]}, ${at[1]}`).toEqual(said)
    expect(over([other(), own([0, 30, 99, 30]), label()])).toEqual([])
  })
})
