/**
 * The cases compare.ts draws: each gradient, pattern, effect, clip and blend `Svg.write` draws (plan phase 4c), alone
 * on a box or a line in a 160 by 100 scene.
 */
import * as Array from "effect/Array"
import * as Record from "effect/Record"
import * as Look from "../../packages/effect-diagram/src/Look.ts"
import * as Scene from "../../packages/effect-diagram/src/Scene.ts"

export const [W, H] = [160, 100]

const box = (id: string, paint: Scene.Paint, over: Partial<Omit<Scene.Rect, "_tag">> = {}): Scene.Rect => ({
  _tag: "Rect",
  id,
  role: "node",
  x: 40,
  y: 25,
  width: 80,
  height: 50,
  radius: 8,
  paint: { fill: "surface", stroke: "edge", strokeWidth: 1.5, ...paint },
  ...over
})
const line = (id: string, points: ReadonlyArray<Scene.Point>, paint: Scene.Paint): Scene.Path => ({
  _tag: "Path",
  id,
  role: "edge",
  outline: Scene.polyline(points),
  paint: { fill: "none", stroke: "accent", strokeWidth: 3, ...paint }
})
const fills: Record<string, Scene.FillDef> = {
  linear: {
    _tag: "LinearGradient",
    angle: 30,
    stops: [
      { offset: 0, color: "accent" },
      { offset: 0.6, color: "accentTint", opacity: 0.8 },
      { offset: 1, color: "danger" }
    ]
  },
  radial: {
    _tag: "RadialGradient",
    cx: 0.35,
    cy: 0.4,
    r: 0.7,
    stops: [{ offset: 0, color: "#ffffff" }, { offset: 1, color: "accent" }]
  },
  dots: { _tag: "Pattern", kind: "dots", size: 8, color: "accent", background: "accentTint" },
  grid: { _tag: "Pattern", kind: "grid", size: 10, color: "edge" },
  hatch: { _tag: "Pattern", kind: "hatch", size: 6, color: "text", strokeWidth: 1.5 },
  cross: { _tag: "Pattern", kind: "cross", size: 8, color: "danger", opacity: 0.6 },
  stripes: { _tag: "Pattern", kind: "stripes", size: 12, color: "accent", background: "surface" },
  custom: { _tag: "Pattern", kind: "custom", size: 12, color: "accent", path: "M6 1L11 11H1Z" }
}
const effects: Record<string, Scene.EffectDef> = {
  "inner-glow": { _tag: "Glow", blur: 3, color: "accent", inner: true },
  blur: { _tag: "Blur", radius: 2 },
  "film-grain": { _tag: "Grain", amount: 0.3, seed: 2 },
  "mono-grain": { _tag: "Grain", amount: 0.3, seed: 2, monochrome: true },
  spread: { _tag: "Shadow", dx: 3, dy: 5, blur: 4, spread: 3, color: "accent", opacity: 0.5 }
}
const builtIn = ["shadow-sm", "shadow-md", "shadow-hard", "sticker", "glow-accent", "grain-paper"]
const backdrop = box("ground", { fill: "linear", stroke: "none" }, { x: 0, y: 0, width: W, height: H, radius: 0 })
const ellipse: Scene.ClipShape = { _tag: "Ellipse", cx: 80, cy: 50, rx: 36, ry: 22 }
const starPoints: ReadonlyArray<readonly [number, number]> = [
  [80, 18],
  [92, 42],
  [118, 46],
  [98, 62],
  [104, 86],
  [80, 74],
  [56, 86],
  [62, 62],
  [42, 46],
  [68, 42],
  [80, 18]
]
const star: Scene.ClipShape = {
  _tag: "Outline",
  outline: { ...Scene.polyline(Array.map(starPoints, ([x, y]) => ({ x, y }))), closed: true }
}
const turned: Scene.Matrix = [0.94, 0.34, -0.34, 0.94, 22, -24]

export interface Case {
  readonly name: string
  readonly marks: ReadonlyArray<Scene.Mark>
  readonly groups?: ReadonlyArray<Scene.Group>
}

export const cases: ReadonlyArray<Case> = [
  ...Array.map(Record.keys(fills), (name) => ({ name: `fill-${name}`, marks: [box("a", { fill: name })] })),
  ...Array.map([...builtIn, ...Record.keys(effects)], (name) => ({
    name: `effect-${name}`,
    marks: [box("a", { effect: name })]
  })),
  { name: "effect-stack", marks: [box("a", { fill: "dots", effect: ["sticker", "grain-paper"] })] },
  { name: "effect-posed", marks: [box("a", { effect: "shadow-hard" }, { transform: turned })] },
  { name: "line-shadow", marks: [line("l", [{ x: 20, y: 50 }, { x: 140, y: 50 }], { effect: "shadow-hard" })] },
  { name: "line-glow", marks: [line("l", [{ x: 20, y: 80 }, { x: 140, y: 20 }], { effect: "glow-accent" })] },
  {
    name: "clip-rect",
    marks: [box("a", { fill: "radial" }, { clip: { _tag: "Rect", x: 30, y: 35, width: 60, height: 50, radius: 6 } })]
  },
  { name: "clip-ellipse", marks: [box("a", { fill: "linear" }, { clip: ellipse })] },
  {
    name: "clip-outline",
    marks: [box("a", { fill: "stripes" }, { x: 30, y: 15, width: 100, height: 75, clip: star })]
  },
  {
    name: "clip-posed",
    marks: [box("a", { fill: "linear", effect: "shadow-md" }, { clip: ellipse, transform: turned })]
  },
  {
    name: "group-shadow",
    marks: [
      box("a", {}, { group: "g", x: 20, width: 60 }),
      box("b", { fill: "accent" }, { group: "g", x: 90, width: 50 })
    ],
    groups: [{ id: "g", effect: "shadow-md" }]
  },
  {
    name: "group-clip",
    marks: [box("a", { fill: "hatch" }, { group: "g", x: 20, width: 120 })],
    groups: [{ id: "g", clip: ellipse, effect: "glow-accent", transform: [1, 0, 0, 1, 0, 4] }]
  },
  ...Array.map(["multiply", "screen", "overlay", "soft-light"] as const, (mode) => ({
    name: `blend-${mode}`,
    marks: [backdrop, box("a", { fill: "accent", blend: mode })]
  }))
]

/** A case's scene, painted in the standard look. */
export const sceneOf = (c: Case): Scene.Scene =>
  Scene.repaint({
    ...Scene.empty(W, H),
    type: "fx",
    title: c.name,
    defs: { fills, effects },
    marks: c.marks,
    ...(c.groups !== undefined && { groups: c.groups })
  }, Look.standard)
