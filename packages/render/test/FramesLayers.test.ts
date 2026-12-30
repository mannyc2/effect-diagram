/**
 * Layers, which `Frames` draws once and pastes: which groups are one, when a sprite is drawn and how each frame pastes
 * it, over a rasterizer of the tests' own that says which drawing each frame shows.
 */
import * as Frames from "@effect-diagram/render/Frames"
import type * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as String from "effect/String"
import { pngOf } from "./pictures.ts"
import { collected, type Drawing, imagesIn, numberIn, over, shownBy, studio, unpacked } from "./studio.ts"
import { every, read, rect, sceneOf, text } from "./svgText.ts"

type Matrix = Scene.Matrix

/** A blur of 2 reaches 6 px past what it blurs. */
const BLUR: Scene.EffectDef = { _tag: "Blur", radius: 2 }

/** The card's paper: 60 by 40, from (40, 30). */
const paper = (over: Partial<Omit<Scene.Rect, "_tag">> = {}): Scene.Rect =>
  rect({ id: "paper", group: "card", x: 40, y: 30, paint: { fill: "ink", effect: "blur" }, ...over })
const back = rect({ id: "back", x: 0, y: 0, width: 200, height: 120, paint: { fill: "paper" } })

/** A backdrop, and the marks of a group, `card`, whose settings are `group`. */
const card = (
  group: Partial<Scene.Group> = {},
  over: Partial<Scene.Scene> = {},
  marks: ReadonlyArray<Scene.Mark> = [paper()]
): Scene.Scene =>
  sceneOf([back, ...marks], { groups: [{ id: "card", ...group }], defs: { effects: { blur: BLUR } }, ...over })

/** How a frame draws: the marks it draws itself, and each sprite it pastes. */
interface Drawn {
  readonly marks: ReadonlyArray<string>
  readonly pastes: ReadonlyArray<{
    /** Which drawing of the film's made the sprite. */
    readonly sprite: number
    readonly at: ReadonlyArray<number>
    readonly map: ReadonlyArray<number> | undefined
    readonly opacity: string | undefined
  }>
}

const PASTE = "effect-diagram:pastes:"

const numbers = (s: string): ReadonlyArray<number> =>
  Array.map([...String.matchAll(s, /-?\d+(?:\.\d+)?(?:e-?\d+)?/g)], (m) => globalThis.Number(m[0]))

/** What a drawing shows. */
const drawnIn = ({ images, svg }: Drawing): Drawn => {
  const named = Array.flatMap(every(read(svg)), (n) => {
    const id = n.attributes["data-mark"]
    return id === undefined ? [] : [{ id, n }]
  })
  const own = Array.filter(named, ({ id }) => !String.startsWith(id, PASTE))
  const pastes = Array.filter(named, ({ id }) => String.startsWith(id, PASTE))
  return {
    marks: Array.map(own, ({ id }) => id),
    pastes: Array.map(pastes, ({ n }) => {
      const { height = "", href = "", opacity, transform, width = "", x = "", y = "" } = n.attributes
      return {
        sprite: numberIn(unpacked(images?.get(href) ?? new Uint8Array()).rgba),
        at: Array.map([x, y, width, height], globalThis.Number),
        map: transform === undefined ? undefined : numbers(transform),
        opacity
      }
    })
  }
}

/** A film of these scenes, ten a second: how each frame is drawn, and the drawings no frame shows, its sprites. */
const filmed = (scenes: ReadonlyArray<Scene.Scene>, options: Frames.Options = {}) =>
  Effect.gen(function*() {
    const by = studio()
    const film = over((scenes.length - 1) * 100, (ms) => scenes[Math.round(ms / 100)] ?? sceneOf([]))
    const frames = yield* collected(Frames.stream(film, { fps: 10, ...options }), by)
    const shown = new Set(Array.map(frames, (f) => numberIn(f.data)))
    return {
      frames: Array.map(frames, (f) => drawnIn(shownBy(by, f))),
      sprites: Array.filter(by.drawings, (d) => !shown.has(d.number))
    }
  })

/** The size of a drawing, in px of its SVG. */
const sizeOf = (d: Drawing | undefined) => {
  const { height, width } = read(d?.svg ?? "").attributes
  return [globalThis.Number(width), globalThis.Number(height)]
}

/**
 * How each frame draws the card, in words: `itself` where the frame draws its marks, `nothing`, or the sprite it
 * pastes (`a` the film's first, `b` the next), how far from where that was first pasted, or the map it is pasted
 * through, to two places.
 */
const ways = (frames: ReadonlyArray<Drawn>): ReadonlyArray<string> => {
  const first = new Map<number, ReadonlyArray<number>>()
  return Array.map(frames, ({ marks, pastes }) => {
    const [paste] = pastes
    if (paste === undefined) return marks.includes("paper") ? "itself" : "nothing"
    if (!first.has(paste.sprite)) first.set(paste.sprite, paste.at)
    const name = "abcdef"[[...first.keys()].indexOf(paste.sprite)] ?? "?"
    if (paste.map !== undefined) {
      const [a, b, c, d] = Array.map(paste.map, (v) => Number.round(v, 2))
      return `${name} by ${a === d && b === 0 && c === 0 ? a : Array.join([`${a}`, `${b}`, `${c}`, `${d}`], " ")}`
    }
    const [x = 0, y = 0] = first.get(paste.sprite) ?? []
    const dx = (paste.at[0] ?? 0) - x
    const dy = (paste.at[1] ?? 0) - y
    return dx === 0 && dy === 0 ? name : `${name} at ${dx},${dy}`
  })
}

const moved = (x: number, y = 0): Matrix => [1, 0, 0, 1, x, y]
const scaled = (by: number): Matrix => [by, 0, 0, by, 0, 0]
/** Leaned over by half its height: stretched to 1.28 times its size one way, and pressed to 0.78 the other. */
const leaned = (by: number): Matrix => [by, 0, by / 2, by, 0, 0]

describe("a layer, its group moved as the frames go by,", () => {
  const cases: ReadonlyArray<
    readonly [string, ReadonlyArray<Matrix>, ReadonlyArray<string>, Frames.Options["reuse"]?]
  > = [
    ["is drawn in a frame that is all there is of it", [moved(0)], ["itself"]],
    ["is drawn once where it rests", [moved(0), moved(0)], ["a", "a"]],
    ["is pasted some whole pixels off", [moved(0), moved(7, -2), moved(-3)], ["a", "a at 7,-2", "a at -3,0"]],
    ["is pasted half a pixel off as it moves", [moved(0), moved(0.5)], ["a", "a by 1"]],
    ["is drawn anew half a pixel off where it rests", [moved(0), moved(0.5), moved(0.5)], ["a", "b", "b"]],
    ["is pasted half a pixel down as it moves", [moved(0), moved(0, 0.5)], ["a", "a by 1"]],
    ["is pasted smaller as it shrinks", [moved(0), scaled(0.9), scaled(0.8)], ["a", "a by 0.9", "a by 0.8"]],
    ["is drawn anew smaller where it rests", [moved(0), scaled(0.9), scaled(0.9)], ["a", "b", "b"]],
    ["is drawn by the last frame it grows into", [scaled(0.9), moved(0)], ["a", "itself"]],
    ["is pasted larger by a hair", [moved(0), scaled(1.05)], ["a", "a by 1.05"]],
    ["is not pasted larger by more", [moved(0), scaled(1.06)], ["a", "itself"]],
    ["is pasted at 60%", [moved(0), scaled(0.6)], ["a", "a by 0.6"]],
    ["is not pasted at less", [moved(0), scaled(0.59)], ["a", "itself"]],
    ["is drawn anew at less for the frames after", [moved(0), scaled(0.59), scaled(0.5)], ["a", "b", "b by 0.85"]],
    // 0.97 is 3% less than 1, and 2.1% more than 0.95; 0.99 is 1% less and 4% more.
    ["is pasted from the smaller sprite where that is nearer", [moved(0), scaled(0.95), scaled(0.95), scaled(0.97)], [
      "a",
      "b",
      "b",
      "b by 1.02"
    ]],
    ["is pasted from the larger sprite where that is nearer", [moved(0), scaled(0.95), scaled(0.95), scaled(0.99)], [
      "a",
      "b",
      "b",
      "a by 0.99"
    ]],
    ["is pasted leaned, 62% where it is pressed", [moved(0), leaned(0.8)], ["a", "a by 0.8 0 0.4 0.8"]],
    ["is not pasted leaned, 59% where it is pressed", [moved(0), leaned(0.75)], ["a", "itself"]],
    ["is pasted turned", [moved(0), [0.6, 0.8, -0.8, 0.6, 0, 0]], ["a", "a by 0.6 0.8 -0.8 0.6"]],
    ["is not drawn at all where it is pressed flat", [[1, 0, 0, 0, 0, 0], moved(0)], ["nothing", "itself"]],
    ["exact, is pasted whole pixels off", [moved(0), moved(3)], ["a", "a at 3,0"], "exact"],
    ["exact, is drawn by each frame half a pixel off", [moved(0), moved(0.5)], ["itself", "itself"], "exact"],
    ["exact, is drawn by each frame that shrinks it", [moved(0), moved(0), scaled(0.9), scaled(0.8)], [
      "a",
      "a",
      "itself",
      "itself"
    ], "exact"],
    ["exact, is drawn once where it rests, smaller", [scaled(0.9), scaled(0.9)], ["a", "a"], "exact"],
    ["with no reuse, is drawn by each frame", [moved(0), moved(3), moved(3)], ["itself", "itself", "itself"], "none"]
  ]
  it.effect.each(cases)("%s", ([, maps, expected, reuse]) =>
    Effect.gen(function*() {
      const { frames, sprites } = yield* filmed(Array.map(maps, (transform) => card({ transform })), { reuse })
      expect(ways(frames)).toEqual(expected)
      // Each sprite is drawn once, and none that no frame pastes.
      expect(sprites).toHaveLength(
        new Set(Array.filter(Array.map(expected, (w) => w[0]), (w) => w === "a" || w === "b")).size
      )
    }))
})

describe("a sprite", () => {
  /** The film of a card, then the card a pixel along: its one sprite's place in the first frame, and its drawing. */
  const spriteOf = (first: Scene.Scene, options?: Frames.Options) =>
    Effect.map(filmed([first, { ...first, camera: moved(1) }], options), ({ frames, sprites }) => {
      expect(sprites).toHaveLength(1)
      return { at: frames[0]?.pastes[0]?.at, next: frames[1]?.pastes[0]?.at, sprite: sprites[0] }
    })

  // A mark's box, 1 px more, its effects' reach and half its line; then out to whole pixels, and one more.
  const reach: ReadonlyArray<
    readonly [string, ReadonlyArray<Scene.Mark>, ReadonlyArray<number>, Partial<Scene.Group>?]
  > = [
    // 6 and 1 around (40, 30) to (100, 70): 33 to 107, 23 to 77.
    ["a blurred box", [paper()], [32, 22, 76, 56]],
    ["a blurred box with a line 4 px wide", [paper({ paint: { effect: "blur", stroke: "ink", strokeWidth: 4 } })], [
      30,
      20,
      80,
      60
    ]],
    ["a blurred group of a box with a line 4 px wide", [paper({ paint: { stroke: "ink", strokeWidth: 4 } })], [
      30,
      20,
      80,
      60
    ], { effect: "blur" }],
    ["a blurred box a part of a pixel off", [paper({ x: 40.5, y: 30.25 })], [32, 22, 77, 57]],
    ["a turned box, its map its own", [paper({ transform: [0, 1, -1, 0, 100, 0] })], [
      // (40, 30) to (100, 70) is (30, 40) to (70, 100) there.
      22,
      32,
      56,
      76
    ]],
    ["two boxes, the one with no effect past the other", [
      paper(),
      paper({ id: "tag", x: 95, y: 28, width: 20, height: 10, paint: { fill: "ink" } })
    ], [32, 22, 85, 56]],
    ["words, half their size past their lines", [
      text({ id: "said", group: "card", x: 40, y: 30, paint: { effect: "blur" }, lines: ["one"], widths: [30] }),
      paper()
    ], [27, 17, 81, 61]]
  ]
  it.effect.each(reach)(
    "holds all that is drawn of %s",
    ([what, marks, expected, group]) =>
      Effect.map(spriteOf(card(group, {}, marks)), ({ at, next, sprite }) => {
        const [x = 0, y = 0, width = 0, height = 0] = at ?? []
        if (String.startsWith(what, "words")) {
          // What words reach is a matter of their line's box: 5 px more than the box's 7 at the left, at least.
          expect(x).toBe(40 - 12 - 1)
          expect(x + width).toBe(108)
          expect(y + height).toBe(78)
        } else expect(at).toEqual(expected)
        expect(next).toEqual([x + 1, y, width, height])
        expect(sizeOf(sprite)).toEqual([width, height])
      })
  )

  it.effect("is as many pixels as the frames' scale takes, on whole ones", () =>
    Effect.gen(function*() {
      const { at, next, sprite } = yield* spriteOf(card(), { scale: 2 })
      // 33 to 107 and 23 to 77 at two pixels each: 66 to 214 and 46 to 154, a pixel more each way, halved again.
      expect(at).toEqual([32.5, 22.5, 75, 55])
      expect(next).toEqual([33.5, 22.5, 75, 55])
      expect(sizeOf(sprite)).toEqual([75, 55])
    }))

  it.effect("shows its place, and is pasted by px of the drawing, at two pixels a px", () =>
    Effect.gen(function*() {
      // A quarter of a px along is half a pixel, so the sprite moves by a map.
      const { frames, sprites } = yield* filmed([card(), card({ transform: moved(0.25) })], { scale: 2 })
      const [camera] = Array.filter(
        every(read(sprites[0]?.svg ?? "")),
        (n) => n.attributes["data-camera"] !== undefined
      )
      expect(numbers(camera?.attributes["transform"] ?? "")).toEqual([1, 0, 0, 1, -32.5, -22.5])
      expect(frames[1]?.pastes[0]?.map).toEqual([1, 0, 0, 1, 0.25, 0])
    }))

  it.effect("is as many pixels as the scene's fit takes", () =>
    Effect.gen(function*() {
      const shown = card()
      const { at, sprite } = yield* spriteOf({ ...shown, fit: { ...shown.fit, scale: 0.5 } })
      // 33 to 107 and 23 to 77 at half a pixel each: 16.5 to 53.5 and 11.5 to 38.5: 15 to 55 and 10 to 40.
      expect(at).toEqual([30, 20, 80, 60])
      expect(sizeOf(sprite)).toEqual([40, 30])
    }))

  it.effect("shows what its place shows, on nothing", () =>
    Effect.gen(function*() {
      const { sprite } = yield* spriteOf(
        card({}, { palette: { canvas: { light: "#fefefe" }, ink: { light: "#111" } } })
      )
      const root = read(sprite?.svg ?? "")
      const boxes = Array.filter(every(root), (n) => n.name === "rect")
      expect(Array.map(boxes, (n) => n.attributes["data-mark"])).toEqual(["paper"])
      const [camera] = Array.filter(every(root), (n) => n.attributes["data-camera"] !== undefined)
      expect(numbers(camera?.attributes["transform"] ?? "")).toEqual([1, 0, 0, 1, -32, -22])
    }))

  it.effect("is handed the pictures it holds", () =>
    Effect.gen(function*() {
      const bytes = pngOf(60, 40)
      const picture: Scene.Image = {
        ...{ _tag: "Image", id: "photo", role: "node", group: "card", x: 40, y: 30, width: 60, height: 40 },
        href: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADwAAAAoCAYAAAAAAAAA"
      }
      const { sprite } = yield* spriteOf(card({}, {}, [picture]))
      const [image] = imagesIn(sprite?.svg ?? "")
      expect(sprite?.images?.get(image?.attributes["href"] ?? "")?.subarray(0, 24)).toEqual(bytes.subarray(0, 24))
    }))

  it.effect("is drawn anew where what it shows changes, and pasted again where it is as it was", () =>
    Effect.gen(function*() {
      const [red, blue] = Array.map(
        ["#f00", "#00f"],
        (fill) => card({}, {}, [paper({ paint: { fill, effect: "blur" } })])
      )
      if (red === undefined || blue === undefined) return
      const { frames } = yield* filmed([red, { ...red }, blue, { ...blue }, red])
      expect(ways(frames)).toEqual(["a", "a", "b", "b", "a"])
    }))

  it.effect.each([[3, "a at 1,0"], [4, "b"]] as const)(
    "is kept three frames past its last paste: %d without it",
    ([gap, expected]) =>
      Effect.gen(function*() {
        const gone = (x: number) => sceneOf([{ ...back, x }])
        const again = card({ transform: moved(1) })
        const { frames } = yield* filmed([card(), card(), ...Array.makeBy(gap, gone), again, again])
        const said = ways(frames)
        expect(Array.take(said, 3)).toEqual(["a", "a", "nothing"])
        expect(said[2 + gap]).toBe(expected)
      })
  )
})

describe("a group", () => {
  /** How many sprites are drawn for a scene that the camera moves on by a pixel. */
  const spritesFor = (scene: Scene.Scene) =>
    Effect.map(filmed([scene, { ...scene, camera: moved(1) }]), ({ sprites }) => sprites.length)
  const picture = (over: Partial<Omit<Scene.Image, "_tag">> = {}): Scene.Image => ({
    ...{ _tag: "Image", id: "photo", role: "node", group: "card", x: 40, y: 30, width: 58, height: 38 },
    href: "asset:photo",
    ...over
  })
  const plain = paper({ paint: { fill: "ink" } })
  const mixed = paper({ paint: { fill: "ink", effect: "blur", blend: "multiply" } })
  const inner = (group: Partial<Scene.Group>, root: Partial<Scene.Group> = {}, mark: Scene.Rect = mixed) =>
    card(root, { groups: [{ id: "card", ...root }, { id: "inner", parent: "card", ...group }] }, [
      { ...mark, group: "inner" }
    ])
  const cases: ReadonlyArray<readonly [string, number, Scene.Scene]> = [
    ["with an effect on a mark is a layer", 1, card()],
    ["with an effect of its own is one", 1, card({ effect: "blur" }, {}, [plain])],
    ["with an effect on a group inside is one", 1, inner({ effect: "blur" }, {}, plain)],
    ["with a picture is one", 1, card({}, {}, [picture()])],
    ["with neither is none", 0, card({}, {}, [plain])],
    ["that names an effect the scene doesn't define is none", 0, card({ effect: "nowhere" }, {}, [plain])],
    [
      "drawn in two runs is none",
      0,
      sceneOf([paper(), back, paper({ id: "more", y: 40 })], {
        groups: [{ id: "card" }],
        defs: { effects: { blur: BLUR } }
      })
    ],
    ["with a blend that mixes with what is behind it is none", 0, card({}, {}, [mixed])],
    [
      "with a blend that is no blend is one",
      1,
      card({}, {}, [
        paper({ paint: { fill: "ink", effect: "blur", blend: "normal" } })
      ])
    ],
    ["with a blend inside its effect is one", 1, card({ effect: "blur" }, {}, [mixed])],
    [
      "with a blend inside its clip is one",
      1,
      card({ clip: { _tag: "Rect", x: 0, y: 0, width: 150, height: 100 } }, {}, [
        mixed
      ])
    ],
    ["with a blend in a group inside it is none", 0, inner({})],
    ["with a group inside it that blends is none", 0, inner({ blend: "multiply" }, {}, paper())],
    ["with a blend inside the effect of a group inside it is one", 1, inner({ effect: "blur" })],
    ["with a blend of its own is one", 1, card({ blend: "multiply" })],
    // The picture draws 60 by 40 with a pixel around it, half of the 120 by 40 of all the group draws.
    [
      "whose picture covers half of it is one",
      1,
      card({}, {}, [paper({ ...plain, width: 118, height: 38 }), picture()])
    ],
    [
      "whose picture covers less than half of it is none",
      0,
      card({}, {}, [
        paper({ ...plain, width: 119, height: 38 }),
        picture()
      ])
    ],
    // Blurred, 46 by 26 draws 60 by 40 too.
    [
      "whose blur covers half of it is one",
      1,
      card({}, {}, [
        paper({ ...plain, x: 40, y: 30, width: 118, height: 38 }),
        paper({ id: "soft", x: 46, y: 36, width: 46, height: 26 })
      ])
    ],
    [
      "whose blur covers less than half of it is none",
      0,
      card({}, {}, [
        paper({ ...plain, x: 40, y: 30, width: 119, height: 38 }),
        paper({ id: "soft", x: 46, y: 36, width: 46, height: 26 })
      ])
    ],
    ["of more pixels than four 4K frames is none", 0, card({}, {}, [paper({ width: 8000, height: 4200 })])]
  ]
  it.effect.each(cases)("%s", ([, count, scene]) => Effect.map(spritesFor(scene), (found) => expect(found).toBe(count)))

  it.effect("inside another is no layer of its own, and two side by side are two", () =>
    Effect.gen(function*() {
      expect(yield* spritesFor(inner({ effect: "blur" }, { effect: "blur" }, plain))).toBe(1)
      const two = card({}, { groups: [{ id: "card" }, { id: "other" }] }, [
        paper(),
        paper({ id: "more", group: "other", x: 110, width: 50 })
      ])
      const { frames, sprites } = yield* filmed([two, { ...two, camera: moved(1) }])
      expect(Array.map(sprites, sizeOf)).toEqual([[76, 56], [66, 56]])
      expect(Array.map(frames, (f) => Array.map(f.pastes, (p) => p.at[0]))).toEqual([[32, 102], [33, 103]])
    }))
})

describe("a paste", () => {
  const twice = (scene: Scene.Scene) => filmed([scene, { ...scene, camera: moved(1) }])

  it.effect("goes where the group's marks were, among the others", () =>
    Effect.gen(function*() {
      const front = rect({ id: "front", x: 90, y: 50, width: 20, height: 10, paint: { fill: "ink" } })
      const more = paper({ id: "more", y: 34 })
      const scene = card({}, {}, [paper(), more, front])
      const by = studio()
      yield* collected(Frames.stream(over(100, (ms) => ({ ...scene, camera: moved(ms / 100) })), { fps: 10 }), by)
      const last = by.drawings[by.drawings.length - 1]
      const ids = Array.flatMap(every(read(last?.svg ?? "")), (n) => {
        const id = n.attributes["data-mark"]
        return id === undefined ? [] : [id]
      })
      expect(ids).toEqual(["back", `${PASTE}card`, "front"])
    }))

  it.effect("takes the group's fade, and the sprite none", () =>
    Effect.gen(function*() {
      const { frames, sprites } = yield* filmed([card({ opacity: 0.5 }), card({ opacity: 0.25 })])
      // One sprite, however far it has faded.
      expect(sprites).toHaveLength(1)
      expect(sprites[0]?.svg).not.toContain("opacity")
      expect(Array.map(frames, (f) => f.pastes[0]?.opacity)).toEqual(["0.5", "0.25"])
    }))

  it.effect("leaves a group with effects its own fade, which falls inside them", () =>
    Effect.gen(function*() {
      const plain = [paper({ paint: { fill: "ink" } })]
      const { frames, sprites } = yield* twice(card({ opacity: 0.5, effect: "blur" }, {}, plain))
      expect(sprites[0]?.svg).toContain(`opacity="0.5"`)
      expect(Array.map(frames, (f) => f.pastes[0]?.opacity)).toEqual([undefined, undefined])
    }))

  it.effect("mixes with what is behind it as the group does", () =>
    Effect.gen(function*() {
      const by = studio()
      const scene = card({ blend: "multiply" })
      yield* collected(Frames.stream(over(100, (ms) => ({ ...scene, camera: moved(ms / 100) })), { fps: 10 }), by)
      const [, frame] = by.drawings
      expect(frame?.svg).toContain("mix-blend-mode:multiply")
    }))

  // Blurred, the card draws from 33 to 107 across.
  it.effect.each([[-106, "a"], [-108, "nothing"], [166, "a"], [168, "nothing"]] as const)(
    "is left out off the canvas, the camera %d px along",
    ([x, expected]) =>
      Effect.gen(function*() {
        const { frames, sprites } = yield* filmed([card({}, { camera: moved(x) }), card({}, { camera: moved(x, 1) })])
        expect(ways(frames)[0]).toBe(expected)
        expect(sprites).toHaveLength(expected === "a" ? 1 : 0)
      })
  )

  // Down, it draws from 23 to 77 of 120, at two pixels each.
  it.effect.each([[-76, "a"], [-78, "nothing"], [96, "a"], [98, "nothing"]] as const)(
    "is left out off the canvas, the camera %d px down",
    ([y, expected]) =>
      Effect.gen(function*() {
        const scenes = [card({}, { camera: moved(0, y) }), card({}, { camera: moved(1, y) })]
        const { frames } = yield* filmed(scenes, { scale: 2 })
        expect(ways(frames)[0]).toBe(expected)
      })
  )

  it.effect("is left out where the group has faded to nothing", () =>
    Effect.gen(function*() {
      const { frames, sprites } = yield* filmed([card({ opacity: 0 }), card({ opacity: 0 }, { camera: moved(1) })])
      expect(ways(frames)).toEqual(["nothing", "nothing"])
      expect(sprites).toEqual([])
    }))
})

describe("the camera", () => {
  /** Where the camera puts the drawing in each frame. */
  const cameras = (at: ReadonlyArray<Matrix>, options: Frames.Options) =>
    Effect.gen(function*() {
      const by = studio()
      const film = over((at.length - 1) * 100, (ms) => sceneOf([rect()], { camera: at[Math.round(ms / 100)] }))
      const frames = yield* collected(Frames.stream(film, { fps: 10, ...options }), by)
      return Array.map(frames, (f) => {
        const [camera] = Array.filter(every(read(shownBy(by, f).svg)), (n) => n.attributes["data-camera"] !== undefined)
        return numbers(camera?.attributes["transform"] ?? "")
      })
    })
  const at: ReadonlyArray<Matrix> = [[2, 0, 0, 2, 3.4, -7.8], [2, 0, 0, 2, 6, -7.2], [2, 0, 0, 2, 5.6, -7]]

  it.effect.each<readonly [string, Frames.Options, ReadonlyArray<ReadonlyArray<number>>]>([
    ["is moved to whole pixels", {}, [[2, 0, 0, 2, 3, -8], [2, 0, 0, 2, 6, -7], [2, 0, 0, 2, 6, -7]]],
    ["is moved to whole pixels of two a px", { scale: 2, reuse: "exact" }, [
      [2, 0, 0, 2, 3.5, -8],
      [2, 0, 0, 2, 6, -7],
      [2, 0, 0, 2, 5.5, -7]
    ]],
    ["is left where the film puts it with no reuse", { reuse: "none" }, at]
  ])("%s", ([, options, expected]) => Effect.map(cameras(at, options), (found) => expect(found).toEqual(expected)))
})
