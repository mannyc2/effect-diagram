/**
 * What a rasterizer is handed for resvg, which draws in layers (what is faded, cut, filtered or blended) and keeps of
 * each only what lies near its canvas: the picture is the one a canvas that holds everything shows there, however far
 * its layers reach, with nothing left out that shows and found in work that grows with the scene (`writeNear`). A
 * picture is laid for it to repeat at its own size (`tiled`). And a fixed line under a map that flattens the plane is
 * left alone (`forResvg`).
 */
import { describe, expect, it, layer } from "@effect/vitest"
import * as Frames from "effect-diagram/Frames"
import * as Geometry from "effect-diagram/Geometry"
import * as Png from "effect-diagram/Png"
import * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { forResvg } from "../../render/src/internal/render/forResvg.ts"
import { canvasOf, mapped } from "../../render/src/internal/svg/near.ts"
import { tiled } from "../../render/src/internal/svg/tiled.ts"
import { writeNear } from "../../render/src/internal/svg/writer.ts"
import { rasterizer } from "./host.ts"

const rect = (id: string, at: Partial<Scene.Rect> = {}): Scene.Rect => ({
  _tag: "Rect",
  id,
  role: "node",
  x: 10,
  y: 10,
  width: 10,
  height: 10,
  ...at
})

const sceneOf = (groups: ReadonlyArray<Scene.Group>, marks: ReadonlyArray<Scene.Mark>): Scene.Scene => ({
  ...Scene.empty(100, 100),
  groups,
  marks
})

// Scenes of nested layers under a camera -----------------------------------------------------------------------------

const between = (minimum: number, maximum: number) => Schema.Int.check(Schema.isBetween({ minimum, maximum }))

/** A group or a mark: which group holds it, where it is and how large, and what makes a layer of it. */
const Thing = Schema.Struct({
  kind: Schema.Literals(["rect", "ellipse", "words", "picture"]),
  group: between(0, 5),
  x: between(-180, 180),
  y: between(-130, 130),
  width: Schema.Literals([8, 30, 300]),
  height: Schema.Literals([8, 20, 200]),
  turn: Schema.Literals(["none", "some"]),
  opacity: Schema.Literals([1, 0.4, 0.8]),
  effect: Schema.Literals(["none", "shadow", "blur"]),
  /** Cut to a clip, one time in five. */
  clip: between(0, 4),
  blend: Schema.Literals(["normal", "multiply"])
})

/** What the camera looks at: how far along one of the marks, and how it is turned. */
const View = Schema.Struct({
  mark: between(0, 6),
  along: Schema.Literals([0, 0.3, 0.9]),
  down: Schema.Literals([0, 0.5, 1]),
  zoom: Schema.Literals([1, 2]),
  /** In degrees. */
  turn: Schema.Literals([0, 23])
})

interface Case {
  readonly groups: ReadonlyArray<typeof Thing.Type>
  readonly marks: ReadonlyArray<typeof Thing.Type>
  readonly view: typeof View.Type
}

const cases: Arbitrary.Arbitrary<Case> = Arbitrary.all({
  groups: Arbitrary.array(Arbitrary.schema(Thing), { minLength: 1, maxLength: 4 }),
  marks: Arbitrary.array(Arbitrary.schema(Thing), { minLength: 2, maxLength: 7 }),
  view: Arbitrary.schema(View)
})

const fading = (t: typeof Thing.Type) => ({
  opacity: t.opacity === 1 ? undefined : t.opacity,
  effect: t.effect === "none" ? undefined : t.effect,
  blend: t.blend === "normal" ? undefined : t.blend
})

const markOf = (t: typeof Thing.Type, i: number, href: string): Scene.Mark => {
  const { height, width, x, y } = t
  const common = {
    id: `m${i}`,
    role: "node",
    group: `g${t.group}`,
    paint: { fill: ["#c33", "#3a6", "#36c"][i % 3], ...fading(t) },
    clip: t.clip === 0
      ? { _tag: "Rect", x: x + 2, y: y + 2, width: width * 0.7, height: height * 0.7 } as const
      : undefined,
    pose: t.turn === "some" ? { rotate: 20 } : undefined
  } as const
  if (t.kind === "rect") return { _tag: "Rect", ...common, x, y, width, height }
  if (t.kind === "picture") {
    return { _tag: "Image", ...common, x, y, width, height, href, natural: { width: 64, height: 8 }, fit: "cover" }
  }
  if (t.kind === "ellipse") {
    return { _tag: "Ellipse", ...common, cx: x + width / 2, cy: y + height / 2, rx: width / 2, ry: height / 2 }
  }
  const font = { family: "Geist", size: height === 200 ? 60 : height }
  return { _tag: "Text", ...common, x, y, anchor: "start", lines: ["Zoomed gjpq"], widths: [6 * font.size], font }
}

const defs: Scene.Defs = {
  effects: {
    shadow: { _tag: "Shadow", dx: 1, dy: 1, blur: 0.7, color: "#000", opacity: 0.5 },
    far: { _tag: "Shadow", dx: -14, dy: 0, blur: 0.5, color: "#000", opacity: 0.8 },
    /** Reads as far, and draws nothing. */
    unseen: { _tag: "Shadow", dx: -14, dy: 0, blur: 0.5, color: "#000", opacity: 0 },
    blur: { _tag: "Blur", radius: 0.7 }
  }
}

/** A case's scene, its camera on a place along one of its marks. */
const sceneFor = ({ groups, marks, view }: Case, href: string): Scene.Scene => {
  const seen = marks[view.mark % marks.length]
  const turned = Geometry.similarity(view.turn, view.zoom)
  const at = Geometry.apply(turned, {
    x: (seen?.x ?? 0) + (seen?.width ?? 0) * view.along,
    y: (seen?.y ?? 0) + (seen?.height ?? 0) * view.down
  })
  return {
    ...Scene.empty(40, 30),
    camera: Geometry.times(Geometry.translation(20 - at.x, 15 - at.y), turned),
    defs,
    groups: Array.map(groups, (g, i): Scene.Group => ({
      id: `g${i}`,
      parent: g.group < i ? `g${g.group}` : undefined,
      transform: g.turn === "some" ? [1, 0, 0, 1, g.x / 20, g.y / 20] : undefined,
      clip: g.clip === 0 ? { _tag: "Rect", x: g.x, y: g.y, width: g.width + 60, height: g.height + 60 } : undefined,
      ...fading(g)
    })),
    marks: Array.map(marks, (m, i) => markOf(m, i, href))
  }
}

/** How many canvases a scene is drawn amid, on each side of its own, to hold all of its layers. */
const AROUND = 6

/** A scene on a canvas that shows the same in its middle, and what is around it. */
const amid = (scene: Scene.Scene): Scene.Scene => ({
  ...scene,
  width: scene.width * (2 * AROUND + 1),
  height: scene.height * (2 * AROUND + 1),
  camera: Geometry.times(Geometry.translation(scene.width * AROUND, scene.height * AROUND), scene.camera ?? Geometry.ID)
})

/** A scene's pixels on white, a still's one frame. */
const pixelsOf = (scene: Scene.Scene) =>
  Frames.stream({ durationMs: 0, sample: () => scene }, { format: "rgba", reuse: "none", background: "#fff" }).pipe(
    Stream.map((frame) => Uint8Array.from(frame.data)),
    Stream.runCollect,
    Effect.map((frames) => frames[0] ?? new Uint8Array())
  )

/** How many of a scene's pixels are not, by eye, those that a canvas with all of it has there; and all it shows. */
const drawnBeside = Effect.fnUntraced(function*(scene: Scene.Scene) {
  const small = yield* pixelsOf(scene)
  const large = yield* pixelsOf(amid(scene))
  const { height, width } = scene
  let wrong = 0
  let marked = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = 4 * (y * width + x)
      const there = 4 * ((y + height * AROUND) * width * (2 * AROUND + 1) + x + width * AROUND)
      if (Array.some([0, 1, 2], (c) => Math.abs((small[at + c] ?? 0) - (large[there + c] ?? 0)) > 24)) wrong++
      if (Array.some([0, 1, 2], (c) => (small[at + c] ?? 0) < 255)) marked++
    }
  }
  return { wrong: wrong / (width * height), marked }
})

layer(Layer.merge(rasterizer, Text.layerFontsBuiltin))("A drawing's layers", (it) => {
  it.effect("show on a canvas what one that holds all of them shows there", () =>
    Effect.gen(function*() {
      const stripes = yield* Effect.flatMap(Png.Rasterizer, (r) =>
        r.rasterize(
          `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="8"><rect width="64" height="8" fill="#39c"/>` +
            `<path d="M0 0h8v8H0zM16 0h8v8h-8zM40 0h8v8h-8z"/></svg>`,
          { scale: 1 }
        ))
      const href = `data:image/png;base64,${Base64.encode(stripes)}`
      const drawn = yield* Arbitrary.sampleEffect(cases, { count: 60, seed: 6 })
      const seen = yield* Effect.forEach(drawn, (c) => drawnBeside(sceneFor(c, href)), { concurrency: 1 })
      // An edge falls a little otherwise in the larger picture: a pixel in a hundred at most.
      expect(Array.filter(seen, (s) => s.wrong >= 0.01)).toEqual([])
      expect(Array.countBy(seen, (s) => s.marked > 0)).toBeGreaterThan(40)
    }))

  /** A canvas 40 by 30 with marks in a faded group. */
  const faded = (marks: ReadonlyArray<Scene.Mark>, more?: Partial<Scene.Scene>): Scene.Scene => ({
    ...Scene.empty(40, 30),
    defs,
    groups: [{ id: "g", opacity: 0.8 }],
    marks: Array.map(marks, (m): Scene.Mark => ({ group: "g", ...m, paint: { fill: "#234", ...m.paint } })),
    ...more
  })
  const letter = (line: string, x: number, y: number): Scene.Mark => ({
    _tag: "Text",
    id: "letter",
    role: "label",
    x,
    y,
    anchor: "start",
    lines: [line],
    widths: [200],
    font: { family: "Geist", size: 400 }
  })

  /** A picture nothing loads: its box in a dashed line, half seen though its paint says nothing of it. */
  const lost = (x: number): Scene.Mark => ({
    _tag: "Image",
    id: "lost",
    role: "node",
    x,
    y: 14,
    width: 20,
    height: 10,
    href: "asset:none",
    natural: { width: 20, height: 10 },
    fit: "contain"
  })

  // Shapes that chance seldom draws, each lost or a crash without one of the rules (`near.ts`).
  it.effect.each([
    {
      name: "a shadow cast from past the canvas's end, in a layer that starts well before the canvas",
      marked: 40,
      scene: faded([
        rect("before", { x: -34, y: 4, width: 40, height: 6 }),
        rect("past", { x: 48, y: 12, paint: { effect: "far" } })
      ])
    },
    {
      name: "a faded mark in a layer that starts more than two canvases before it",
      marked: 100,
      scene: faded([
        rect("before", { x: -100, y: 4, width: 110, height: 6 }),
        rect("on", { x: 25, y: 12, paint: { opacity: 0.5 } })
      ])
    },
    {
      name:
        "nothing of a letter so large that resvg starts it two canvases below, though it might reach above its line",
      marked: 0,
      scene: faded([letter("l", -20, 480)])
    },
    {
      name: "the tail of a letter whose line starts past the canvas's end",
      marked: 40,
      scene: faded([letter("j", 42, -40)])
    },
    {
      name: "what is beside a picture nothing loads, far off the canvas",
      marked: 100,
      scene: faded([{ ...lost(-500), group: undefined }, rect("on", { x: 25, y: 12, group: undefined })])
    },
    {
      name: "a picture nothing loads, in a layer that starts more than two canvases before it",
      marked: 60,
      scene: faded([rect("before", { x: -300, y: 4, width: 310, height: 6 }), lost(15)])
    },
    {
      name: "all of a sheet in faded groups and a turned one, under a camera that turns it back",
      marked: 1200,
      scene: faded([rect("sheet", { x: -300, y: -300, width: 600, height: 600, group: "in" })], {
        camera: Geometry.times(Geometry.translation(20, 15), Geometry.similarity(40, 1)),
        groups: [
          { id: "far", effect: "unseen" },
          { id: "g", parent: "far", opacity: 0.8 },
          { id: "h", parent: "g", opacity: 0.8 },
          { id: "in", parent: "h", transform: Geometry.similarity(-40, 1) }
        ]
      })
    }
  ])("show $name", ({ marked, scene }) =>
    Effect.gen(function*() {
      const drawn = yield* drawnBeside(scene)
      expect(drawn.wrong).toBeLessThan(0.01)
      expect(drawn.marked).toBeGreaterThanOrEqual(marked)
    }))
})

describe("What of a drawing's layers is written", () => {
  const written = (scene: Scene.Scene) => writeNear(scene, { colorMode: "literal", font: "none" }, 1)
  const idsIn = (svg: string) =>
    Array.map(Array.fromIterable(String.matchAll(svg, /data-(?:mark|group)="([^"]*)"/g)), (m) => m[1])
  const marks = [rect("off", { x: -500, group: "g" }), rect("on", { group: "g" })]

  it("is what shows on the canvas; outside a layer, all of it", () => {
    expect(idsIn(written(sceneOf([{ id: "g" }], marks)))).toEqual(["g", "off", "on"])
    expect(idsIn(written(sceneOf([{ id: "g", opacity: 0.5 }], marks)))).toEqual(["g", "on"])
    // A layer that holds nothing that shows is no layer.
    expect(idsIn(written(sceneOf([{ id: "g", opacity: 0.5 }], Array.take(marks, 1))))).toEqual([])
    expect(idsIn(written(sceneOf([], [rect("off", { x: -500, paint: { opacity: 0.5 } })])))).toEqual([])
    // A picture's frame may lie on the canvas where the picture in it does not.
    const picture: Scene.Mark = {
      _tag: "Image",
      id: "picture",
      role: "node",
      x: -500,
      y: 10,
      width: 550,
      height: 10,
      href: "data:image/png;base64,AAAA",
      natural: { width: 10, height: 10 },
      fit: "contain",
      paint: { opacity: 0.5 }
    }
    expect(idsIn(written(sceneOf([], [picture])))).toEqual([])
    expect(idsIn(written(sceneOf([], [{ ...picture, fit: "cover" }])))).toEqual(["picture"])
  })

  /** How often the marks' paint is read to write `n` faded groups, each in the one `parentOf` names, with two marks each. */
  const reads = (n: number, parentOf: (i: number) => string | undefined): number => {
    const told = { count: 0 }
    const groups = Array.makeBy(n, (i): Scene.Group => ({ id: `g${i}`, opacity: 0.9, parent: parentOf(i) }))
    const marks = Array.makeBy(2 * n, (i): Scene.Mark => ({
      ...rect(`m${i}`, { group: `g${Math.floor(i / 2)}` }),
      get paint() {
        told.count++
        return { fill: "#000" }
      }
    }))
    expect(idsIn(written(sceneOf(groups, marks)))).toHaveLength(3 * n)
    return told.count
  }

  it.each([
    ["side by side", () => undefined],
    ["one in another", (i: number) => (i === 0 ? undefined : `g${i - 1}`)]
  ])("is found in work that grows with the scene: groups %s", (_, parentOf) => {
    const small = reads(100, parentOf)
    expect(small).toBeGreaterThan(0)
    expect(reads(800, parentOf) / small).toBeLessThan(8.5)
  })
})

describe("A picture that a filter repeats", () => {
  const box = { x: 3, y: 4, width: 900, height: 700 }

  it.each([0, 10, 45, 90, 200])(
    "is laid to be drawn at its own size, less a part of a pixel, turned by %d degrees",
    (degrees) => {
      for (const zoom of [0.7, 1, 2.3]) {
        const at = mapped(canvasOf(sceneOf([], []), 1), Geometry.similarity(degrees, zoom))
        const [map] = tiled(at, box, box, 256).maps
        expect(map?.[0]).toBeGreaterThan(1 - 1 / (256 * zoom))
        expect(map?.[0]).toBeLessThan(1 + 1e-6)
        expect(map).toEqual([map?.[0], 0, 0, map?.[0], 0, 0])
      }
    }
  )
})

describe("A line that keeps its width", () => {
  const line = (transform: Scene.Matrix) =>
    rect("l", { transform, paint: { stroke: "ink", strokeWidth: 2, strokeScaling: "fixed" } })
  const drawn = (transform: Scene.Matrix) => forResvg(sceneOf([], [line(transform)])).marks[0]

  it("is baked under a map that can be undone, and left as it is under one that cannot", () => {
    expect(drawn([2, 0, 0, 1, 0, 0])?._tag).toBe("Path")
    // A determinant of 1e-11 is undone; 1e-13, 0 and one that is no number are not.
    expect(drawn([1e-6, 0, 0, 1e-5, 0, 0])?._tag).toBe("Path")
    for (const flat of [[1e-7, 0, 0, 1e-6, 0, 0], [1, 1, 1, 1, 0, 0], [NaN, 0, 0, 1, 0, 0]] as const) {
      expect(drawn(flat)).toEqual(line(flat))
    }
  })
})
