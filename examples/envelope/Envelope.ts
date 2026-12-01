/**
 * An envelope, the second body the act kit's verbs are proved on: a flat card 120 by 80 that leans over a bottom
 * corner, squashes as it lands, opens its flap and looks with two eyes. It is nothing like Parcel the box, whose rig
 * moves mittens, a tape and a beam: it gives the engine only its numbers and where its parts are, and every verb any
 * body has comes through `Verbs.body(RIG)`.
 *
 * @since 0.1.0
 */
import type { Mark } from "../../src/index.ts"
import { Act, Engine, Put } from "../../src/score/act/index.ts"

/**
 * What an envelope is at a time: how far it leans, in radians, negative to the right, over the bottom corner it leans
 * to; how squashed it is, 1 at rest; how open its flap is, 0 to 1; where its eyes look, -1 to 1; and its breath.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Model = Readonly<{ lean: number; squash: number; open: number; gaze: number; breath: number }>

/**
 * An envelope at rest.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const REST: Model = { lean: 0, squash: 1, open: 0, gaze: 0, breath: 0 }

/**
 * What of an envelope touches: its bottom's middle, its top's middle, the top corner it leans to, and its flap's tip.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Part = "bottom" | "top" | "corner" | "flap"

const WIDTH = 120
const HEIGHT = 80
const FLAP = 40

/** Its size as squashed and breathing, and a point of the upright card carried by its lean. */
const shapeOf = (model: Model) => {
  const width = WIDTH * (2 - model.squash)
  const height = HEIGHT * model.squash * (1 + 0.015 * model.breath)
  // It leans over the bottom corner on the side it leans to: clockwise, to the right, as `lean` goes below 0.
  const pivot = { x: model.lean < 0 ? width / 2 : -width / 2, y: 0 }
  const [c, s] = [Math.cos(-model.lean), Math.sin(-model.lean)]
  const turn = (p: Mark.Point): Mark.Point => ({ x: pivot.x + (p.x - pivot.x) * c - (p.y - pivot.y) * s, y: pivot.y + (p.x - pivot.x) * s + (p.y - pivot.y) * c })
  return { width, height, turn }
}

/**
 * The envelope's rig: it stands on its own picture's origin, the bottom's middle upright; aims nothing but its eyes;
 * and tips by `lean`, as far as 1.3 radians.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const RIG: Engine.Rig<Model, Part> = {
  anchor: () => ({ x: 0, y: 0 }),
  touch: (model, by, toward) => {
    const { width, height, turn } = shapeOf(model)
    if (by === "bottom") return turn({ x: 0, y: 0 })
    if (by === "top") return turn({ x: 0, y: -height })
    if (by === "corner") return turn({ x: (toward?.x ?? 1) >= 0 ? width / 2 : -width / 2, y: -height })
    return turn({ x: 0, y: -height + FLAP * Math.cos(Math.PI * model.open) })
  },
  aim: (model, by, at) => (by === "look" ? { ...model, gaze: Math.max(-1, Math.min(1, at.x / 200)) } : undefined),
  set: (model, values) => ({ lean: values["lean"] ?? model.lean, squash: values["squash"] ?? model.squash, open: values["open"] ?? model.open, gaze: values["gaze"] ?? model.gaze, breath: values["breath"] ?? model.breath }),
  get: (model, key) => Object.entries(model).find(([name]) => name === key)?.[1] ?? 0,
  mix: (a, b, p) => ({ lean: a.lean + (b.lean - a.lean) * p, squash: a.squash + (b.squash - a.squash) * p, open: a.open + (b.open - a.open) * p, gaze: a.gaze + (b.gaze - a.gaze) * p, breath: a.breath + (b.breath - a.breath) * p }),
  idle: (model, t, options) => ({ ...model, breath: options.amount * Math.sin((2 * Math.PI * t) / 2.4 + options.seed) }),
  tip: { key: "lean", most: 1.3 }
}

/** A closed path through points. */
const polygon = (points: ReadonlyArray<Mark.Point>): Mark.Shape => ({ type: "path", segments: [...points.map((p, i): Mark.Segment => [i === 0 ? "M" : "L", p.x, p.y]), ["Z"]] })

/** An open path through points. */
const line = (points: ReadonlyArray<Mark.Point>): Mark.Shape => ({ type: "path", segments: points.map((p, i): Mark.Segment => [i === 0 ? "M" : "L", p.x, p.y]) })

/**
 * The envelope in its own picture: its shadow, its card, the folds of its front, its stamp, its flap and its eyes, the
 * origin under the middle of its bottom.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const picture = (model: Model): Mark.Picture => {
  const { width, height, turn } = shapeOf(model)
  const [left, right] = [-width / 2, width / 2]
  const ink = { stroke: "#3a3328", strokeWidth: 2 }
  const flapTip = { x: 0, y: -height + FLAP * Math.cos(Math.PI * model.open) }
  const eye = (side: "left" | "right", x: number): Mark.Mark => {
    const at = turn({ x: x + model.gaze * 4, y: -height * 0.42 })
    return { id: `eye.${side}`, role: "eye", of: [], shape: { type: "ellipse", cx: at.x, cy: at.y, rx: 4.5, ry: 4.5 * model.squash }, fill: "#3a3328" }
  }
  return {
    width: width + 40,
    height: height + FLAP + 20,
    marks: [
      { id: "shadow", role: "shadow", of: [], shape: { type: "ellipse", cx: 0, cy: 2, rx: (width / 2) * Math.cos(model.lean), ry: 4 }, fill: "#00000022" },
      { id: "body", role: "body", of: [], shape: polygon([{ x: left, y: 0 }, { x: right, y: 0 }, { x: right, y: -height }, { x: left, y: -height }].map(turn)), fill: "#f4ecd8", ...ink },
      { id: "fold", role: "fold", of: [], shape: line([{ x: left, y: 0 }, { x: 0, y: -height * 0.45 }, { x: right, y: 0 }].map(turn)), fill: "none", stroke: "#3a332866", strokeWidth: 1.5 },
      { id: "stamp", role: "stamp", of: [], shape: polygon([{ x: right - 24, y: -height + 8 }, { x: right - 8, y: -height + 8 }, { x: right - 8, y: -height + 26 }, { x: right - 24, y: -height + 26 }].map(turn)), fill: "#c2452d" },
      { id: "flap", role: "flap", of: [], shape: polygon([{ x: left, y: -height }, flapTip, { x: right, y: -height }].map(turn)), fill: "#ebe0c6", ...ink },
      eye("left", -14),
      eye("right", 14)
    ]
  }
}

/** A star of strokes about a point. */
const star = (accent: Act.Accent, id: string, p: number, count: number, tone: string): ReadonlyArray<Mark.Mark> =>
  Array.from({ length: count }, (_, i) => {
    const angle = (accent.angle ?? 0) + (2 * Math.PI * i) / count
    const [near, far] = [accent.size * (0.2 + 0.5 * p), accent.size * (0.5 + 0.5 * p)]
    const point = (r: number) => ({ x: accent.at.x + r * Math.cos(angle), y: accent.at.y + r * Math.sin(angle) })
    return { id: `${id}.${i}`, role: accent.kind, of: [], shape: line([point(near), point(far)]), fill: "none", stroke: tone, strokeWidth: 2, opacity: 1 - p }
  })

/** A ring about a point. */
const ring = (accent: Act.Accent, id: string, p: number, tone: string): ReadonlyArray<Mark.Mark> => [
  { id, role: accent.kind, of: [], shape: { type: "ellipse", cx: accent.at.x, cy: accent.at.y, rx: (accent.size / 2) * (0.6 + 0.4 * p), ry: (accent.size / 2) * (0.6 + 0.4 * p) }, fill: "none", stroke: tone, strokeWidth: 2, opacity: 1 - p }
]

/**
 * How an envelope draws each kind of accent: in ink, a star for a burst, low puffs for dust, a ring for a postmark or
 * a word, and a box round what is selected.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const DRAWERS: Act.Drawers = {
  burst: (accent, id, p) => star(accent, id, p, 8, "#3a3328"),
  dust: (accent, id, p) => [-1, 1].map((side, i) => ({ id: `${id}.${i}`, role: "dust", of: [], shape: { type: "ellipse", cx: accent.at.x + side * accent.size * (0.3 + 0.4 * p), cy: accent.at.y - 3, rx: 6 * (1 - p), ry: 3 * (1 - p) }, fill: "#3a332833" })),
  speed: (accent, id, p) => star(accent, id, p, 3, "#3a332888"),
  word: (accent, id, p) => ring(accent, id, p, "#c2452d"),
  postmark: (accent, id, p) => ring(accent, id, p, "#3a3328"),
  ink: (accent, id, p) => star(accent, id, p, 2, "#3a3328"),
  select: (accent, id) => (accent.box === undefined ? [] : [{ id, role: "select", of: [], shape: { type: "box", ...accent.box }, fill: "none", stroke: "#c2452d", strokeWidth: 2 }])
}

/**
 * A move's frame at a time drawn in a scene of a size, as Parcel's scene draws his: the ground, the targets as boxes
 * posed as the frame says, the accents, and the envelope put on its place, shaken, its marks' ids under `envelope`.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const draw = <F extends Act.Frame<Model>>(move: Act.Move<Model, F>, t: number, size: Readonly<{ width: number; height: number }>, targets: ReadonlyArray<Readonly<{ id: string; box: Mark.Box }>> = []): Mark.Picture => {
  const frame = move.at(t)
  const box = (target: Readonly<{ id: string; box: Mark.Box }>): Mark.Mark => {
    const pose = frame.targets.find((each) => each.target === target.id)
    const { x, y, width, height } = target.box
    const corners = [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }]
    return { id: `target:${target.id}`, role: "target", of: [], shape: polygon(pose === undefined ? corners : corners.map((corner) => Act.posed(pose, corner))), fill: "#dfe6ee", stroke: "#5b6b7c", strokeWidth: 1 }
  }
  const own = picture(frame.model)
  return {
    ...size,
    marks: [
      { id: "scene.ground", role: "ground", of: [], shape: { type: "box", x: 0, y: 0, ...size }, fill: "#fbf8f1" },
      ...targets.map(box),
      ...Act.draw(frame.accents, DRAWERS, "envelope.accent"),
      ...Put.marks(own, { at: { x: frame.place.x + frame.shake.x, y: frame.place.y + frame.shake.y }, anchor: RIG.anchor(frame.model), scale: frame.place.scale, prefix: "envelope" })
    ]
  }
}
