/**
 * The kit's layout of the face (Layout.ts): the eyes, the brows and the mouth, drawn on the front as the face sees it,
 * turned on itself by the face's spin.
 */
import { FRONT, type Geometry } from "./box.ts"
import type { Model } from "./model.ts"
import * as Shapes from "./shapes.ts"

type Segments = Shapes.Segments

/** The front as the face sees it: turned on itself by the face's spin. */
export const FACE = (model: Model, g: Geometry): Shapes.Plane => {
  const c = Math.cos(model.body.spin)
  const s = Math.sin(model.body.spin)
  return { center: FRONT(g).center, u: { x: c, y: s, z: 0 }, v: { x: -s, y: c, z: 0 } }
}

/** An eye: its white, its pupil and its glint, and how much each shows. */
export interface Eye {
  readonly white: Segments
  readonly pupil: Segments
  readonly glint: Segments
  readonly shown: number
  readonly pupilShown: number
  readonly glintShown: number
}

/**
 * How much of a pupil or a glint shows at an eye's openness: half at `middle`, and as much more or less as the
 * openness is from there, graded in and out over the last 0.2 at each end (a quadratic, so nothing kinks), none 0.6
 * under `middle` and all 0.6 over: it never fades faster than the openness moves it.
 */
const graded = (open: number, middle: number): number => {
  const d = Math.abs(open - middle)
  const off = d <= 0.4 ? d : d >= 0.6 ? 0.5 : 0.5 - (0.6 - d) ** 2 / 0.4
  return open < middle ? 0.5 - off : 0.5 + off
}

/** An eye, `side` -1 for the left and 1 for the right, as open as its own open and the shared lid leave it. */
export const eye = (model: Model, g: Geometry, side: number, shown: number): Eye => {
  const { hh, size, view } = g
  const front = Shapes.onPlane(view, FACE(model, g))
  const open = (side < 0 ? model.eyes.left : model.eyes.right) * (1 - model.eyes.lid)
  const ex = side * model.eyes.apart * size
  const cy = model.eyes.height * hh
  const rx = model.eyes.size * size
  const ry = rx * model.eyes.tall
  const ryOpen = Math.max(ry * 0.05, ry * open)
  // The lids close toward a line a little under the eye's middle.
  const cyOpen = cy - ry * (1 - Math.min(open, 1)) * 0.3
  const rp = rx * model.eyes.pupil
  const rpy = Math.min(rp, ryOpen * 0.95)
  const px = ex + model.eyes.gazeX * (rx - rp) * 0.9
  const py = cyOpen + model.eyes.gazeY * Math.max(0, ryOpen - rpy) * 0.9
  return {
    white: Shapes.mapped(Shapes.ellipse({ x: ex, y: cyOpen }, rx, ryOpen), front),
    pupil: Shapes.mapped(Shapes.ellipse({ x: px, y: py }, rp, rpy), front),
    glint: Shapes.mapped(
      Shapes.ellipse({ x: px - rp * 0.35, y: py + rpy * 0.35 }, rp * 0.28, Math.min(rp * 0.28, rpy * 0.5)),
      front
    ),
    shown,
    // Half shown in the middle of the kit's bands, 0.08 to 0.2 for the pupil and 0.2 to 0.4 for the glint.
    pupilShown: graded(open, 0.14),
    glintShown: graded(open, 0.3)
  }
}

/** A brow, `side` -1 for the left and 1 for the right: a rod over its eye, raised by its own raise. */
export const brow = (model: Model, g: Geometry, side: number): Segments => {
  const { size, hh, view } = g
  const front = Shapes.onPlane(view, FACE(model, g))
  const raise = side < 0 ? model.brows.left : model.brows.right
  const ex = side * model.eyes.apart * size
  const ry = model.eyes.size * size * model.eyes.tall
  const cy = model.eyes.height * hh + ry + model.brows.gap * size + raise * size * 0.1
  const half = (model.brows.length * size) / 2
  // Worried lifts the inner ends, cross drops them: the inner end is the one toward the middle.
  const angle = -side * model.brows.angle * 0.42
  const d = { x: Math.cos(angle) * half, y: Math.sin(angle) * half }
  const path = Shapes.capsule(
    { x: ex - d.x, y: cy - d.y },
    { x: ex + d.x, y: cy + d.y },
    (model.brows.weight * size) / 2
  )
  return Shapes.mapped(path, front)
}

/** The mouth: its lips, its upper teeth, and how much the teeth show. */
export interface Mouth {
  readonly path: Segments
  readonly teeth: Segments
  readonly teethShown: number
}

/** The mouth, on the face's middle line at its height. */
export const mouth = (model: Model, g: Geometry): Mouth => {
  const { hh, size, view } = g
  const front = Shapes.onPlane(view, FACE(model, g))
  const center = { x: 0, y: model.mouth.height * hh }
  // Wide pulls the corners out by up to a third, and drawn in, as an O is, by as much.
  const half = (model.mouth.width * size * (1 + 0.3 * model.mouth.wide)) / 2
  const { open, round, smile, teeth } = model.mouth
  return {
    path: Shapes.mapped(Shapes.mouth(center, half, smile, open, round), front),
    // The teeth fill more of the opening the more they show, and show only as far as the mouth is open.
    teeth: Shapes.mapped(Shapes.teeth(center, half, smile, open, round, 0.3 + 0.6 * teeth), front),
    teethShown: Math.min(1, teeth * 3) * Math.min(1, open / 0.08)
  }
}

/** Where the eyes look from on the picture: the middle of the eye line, on the box's front. */
export const eyesAt = (model: Model, g: Geometry): Shapes.Point =>
  Shapes.onPlane(g.view, FACE(model, g))({ x: 0, y: model.eyes.height * g.hh })
