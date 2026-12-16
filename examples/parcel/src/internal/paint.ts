/**
 * The box's marks in a look: each place the layout gives drawn as the kit's house style drew it (Style.ts, `kraft`),
 * mark by mark and in its order, each tagged with its part. A mark fades as its face turns away; one that doesn't show
 * at all, which the kit kept at no opacity, is left out. The kit's grips (clear targets for a pointer) and its pencil
 * guides (a style the house look doesn't draw) are left out too.
 */
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Box from "./box.ts"
import * as Face from "./face.ts"
import type { Model } from "./model.ts"
import type * as Shapes from "./shapes.ts"

/** A look's tones and line: the house look is the kit's kraft, brown board and white mittens. */
export interface Tones {
  readonly line: string
  readonly width: number
  readonly front: string
  readonly side: string
  readonly top: string
  readonly eye: string
  readonly ink: string
  readonly glint: string
  readonly mouth: string
  readonly hand: string
  readonly paper: string
  readonly tape: string
  readonly stamp: string
  readonly shadow: string
}

/** The looks Parcel is drawn in, by name: the house look, the kit's kraft, and the film's shadow under it. */
export const LOOKS: { readonly house: Tones } = {
  house: {
    line: "#3b2f22",
    width: 2,
    front: "#d2a46e",
    side: "#b0804b",
    top: "#e4bf8c",
    eye: "#ffffff",
    ink: "#2a211a",
    glint: "#ffffff",
    mouth: "#5a2a22",
    hand: "#ffffff",
    paper: "#fbfaf6",
    tape: "rgba(255, 238, 200, 0.6)",
    stamp: "#c2410c",
    shadow: "#2b2118"
  }
}

/** Appends a straight segment to flat cubic points, as the cubic it is: its handles at the thirds. */
const lineTo = (out: Array<number>, x: number, y: number): void => {
  const px = out[out.length - 2] ?? x
  const py = out[out.length - 1] ?? y
  out.push(px + (x - px) / 3, py + (y - py) / 3, px + ((x - px) * 2) / 3, py + ((y - py) * 2) / 3, x, y)
}

/** A path's runs as outlines: each move starts one, a line is a straight cubic, a close closes it. */
export const outlines = (segments: Shapes.Segments): ReadonlyArray<Scene.Outline> => {
  const out: Array<Scene.Outline> = []
  let points: Array<number> = []
  let closed = false
  const end = () => {
    if (points.length > 0) out.push(Scene.cubicOutline([{ points, closed }]))
  }
  for (const segment of segments) {
    if (segment[0] === "M") {
      end()
      points = [segment[1], segment[2]]
      closed = false
    } else if (segment[0] === "L") lineTo(points, segment[1], segment[2])
    else if (segment[0] === "C") points.push(segment[1], segment[2], segment[3], segment[4], segment[5], segment[6])
    else closed = true
  }
  end()
  return out
}

/** A mark's opacity, left out where it shows whole. */
const shown = (
  opacity: number
): { readonly opacity?: number } => (opacity >= 0.999 ? {} : { opacity: Math.max(0, opacity) })

/** What a mark is: its id, its role, its part and the parts it shows too. */
interface Of {
  readonly id: string
  readonly role: Scene.Role
  readonly part: string
  readonly parts?: ReadonlyArray<string> | undefined
}

/** A path's marks: one for each of its runs, numbered when it has more than one. */
export const path = (of: Of, segments: Shapes.Segments, paint: Scene.Paint): ReadonlyArray<Scene.Mark> => {
  const runs = outlines(segments)
  return Array.map(runs, (outline, i): Scene.Mark => ({
    _tag: "Path",
    id: runs.length === 1 ? of.id : `${of.id}.${i}`,
    role: of.role,
    part: of.part,
    ...(of.parts === undefined ? {} : { parts: of.parts }),
    outline,
    paint
  }))
}

const FACE_TONE = { front: "front", left: "side", right: "side", top: "top", bottom: "top" } as const

/** The body: its faces, its inside under the top, and a crease at each of its front's bottom corners. */
const body = (model: Model, g: Box.Geometry, all: ReadonlyArray<Box.Face>, t: Tones): ReadonlyArray<Scene.Mark> => {
  const inside = Box.inside(model, g, all)
  const [left, right] = Box.dents(model, g, all)
  const dent = (side: "left" | "right", d: Box.Shown) =>
    path({ id: `body.dent.${side}`, role: "decoration", part: `dents.${side}`, parts: ["body"] }, d.path, {
      fill: "none",
      stroke: t.line,
      strokeWidth: t.width * 0.75,
      ...shown(d.shown)
    })
  return [
    ...Array.flatMap(
      all,
      (face) =>
        path({ id: `body.${face.side}`, role: "node", part: `box/${face.side}`, parts: ["body"] }, face.path, {
          fill: t[FACE_TONE[face.side]],
          stroke: t.line,
          strokeWidth: t.width,
          ...shown(face.shown)
        })
    ),
    ...path({ id: "body.inside", role: "decoration", part: "body" }, inside.path, {
      fill: t.side,
      ...shown(inside.shown)
    }),
    ...path({ id: "body.inside.shade", role: "decoration", part: "body" }, inside.path, {
      fill: "#000000",
      ...shown(inside.shown * 0.55)
    }),
    ...dent("left", left),
    ...dent("right", right)
  ]
}

/** The postage: the tape across the top, the label on the right side and the stamp on the front, as the build wears. */
const postage = (model: Model, g: Box.Geometry, all: ReadonlyArray<Box.Face>, t: Tones): ReadonlyArray<Scene.Mark> => {
  const { label, stamp, tape } = Box.postage(model, g, all)
  const of = (id: string): Of => ({ id, role: "decoration", part: "postage" })
  const ink = (width: number, opacity: number): Scene.Paint => ({
    fill: "none",
    stroke: t.ink,
    strokeWidth: width,
    ...shown(opacity)
  })
  const paper = (opacity: number): Scene.Paint => ({
    fill: t.paper,
    stroke: t.line,
    strokeWidth: t.width * 0.6,
    ...shown(opacity)
  })
  return [
    ...path(of("tape.top"), tape.top, { fill: t.tape, ...shown(tape.shownTop) }),
    ...path(of("tape.front"), tape.front, { fill: t.tape, ...shown(tape.shownFront) }),
    ...path(of("label.paper"), label.paper, paper(label.shown)),
    ...path(of("label.lines"), label.lines, ink(1.2, label.shown)),
    ...path(of("label.bars"), label.bars, ink(1.6, label.shown)),
    // Dotted as the kit's renderer dotted a line: dashes of 1 and gaps of 3, each dash round.
    ...path(of("stamp.paper"), stamp.paper, { ...paper(stamp.shown), dash: [1, 3], cap: "round" }),
    ...path(of("stamp.art"), stamp.art, { fill: t.stamp, ...shown(stamp.shown) }),
    ...path(of("stamp.postmark"), stamp.postmark, ink(1.1, stamp.shown * 0.7)),
    ...path(of("stamp.cancel"), stamp.cancel, ink(1.1, stamp.shown * 0.7))
  ]
}

/** The top flaps, left then right, each its inner side's tone where the eye sees that side. */
const flaps = (model: Model, g: Box.Geometry, all: ReadonlyArray<Box.Face>, t: Tones): ReadonlyArray<Scene.Mark> =>
  Array.flatMap([["left", -1], ["right", 1]] as const, ([side, s]) => {
    const flap = Box.flap(model, g, s, all)
    return path({ id: `flap.${side}`, role: "node", part: `flaps/${side}` }, flap.path, {
      fill: flap.inner ? t.side : t.top,
      stroke: t.line,
      strokeWidth: t.width,
      ...shown(flap.shown)
    })
  })

/** Packing tape run out from the front: a flat pale strip with a glossy middle, its end torn across. */
const tape = (model: Model, g: Box.Geometry, t: Tones): ReadonlyArray<Scene.Mark> => {
  const run = Box.tape(model, g)
  const of = (id: string): Of => ({ id, role: "decoration", part: "tape" })
  const stroke = (tone: string, width: number): Scene.Paint => ({
    fill: "none",
    stroke: tone,
    strokeWidth: width,
    ...shown(run.shown)
  })
  return [
    ...path(of("tape.edge"), run.path, stroke(t.line, run.width + t.width * 0.9)),
    ...path(of("tape.strip"), run.path, stroke(t.paper, run.width)),
    ...path(of("tape.shine"), run.path, stroke(t.tape, run.width * 0.45)),
    ...path(of("tape.pad"), run.pad, { fill: t.paper, stroke: t.line, strokeWidth: t.width * 0.6, ...shown(run.shown) })
  ]
}

/** The face: the eyes, left then right, the brows, and the mouth with its teeth, as much as the front shows. */
const face = (model: Model, g: Box.Geometry, all: ReadonlyArray<Box.Face>, t: Tones): ReadonlyArray<Scene.Mark> => {
  const front = Box.shownOf(all, "front")
  const sides = [["left", -1], ["right", 1]] as const
  const eyes = Array.flatMap(sides, ([side, s]) => {
    const eye = Face.eye(model, g, s, front)
    const of = (id: string, role: Scene.Role): Of => ({
      id: `eye.${side}.${id}`,
      role,
      part: `eyes/${side}`,
      parts: ["face"]
    })
    return [
      ...path(of("white", "node"), eye.white, {
        fill: t.eye,
        stroke: t.line,
        strokeWidth: t.width * 0.8,
        ...shown(eye.shown)
      }),
      ...path(of("pupil", "decoration"), eye.pupil, { fill: t.ink, ...shown(eye.shown * eye.pupilShown) }),
      ...path(of("glint", "decoration"), eye.glint, { fill: t.glint, ...shown(eye.shown * eye.glintShown) })
    ]
  })
  const brows = Array.flatMap(
    sides,
    ([side, s]) =>
      path({ id: `brow.${side}`, role: "node", part: `brows/${side}`, parts: ["face"] }, Face.brow(model, g, s), {
        fill: t.ink,
        ...shown(front)
      })
  )
  const mouth = Face.mouth(model, g)
  const of = (id: string, role: Scene.Role): Of => ({ id, role, part: "face/mouth", parts: ["face"] })
  return [
    ...eyes,
    ...brows,
    ...path(of("mouth", "node"), mouth.path, {
      fill: t.mouth,
      stroke: t.ink,
      strokeWidth: t.width * 0.9,
      ...shown(front)
    }),
    // The teeth, white as the eyes, under the upper lip, once they show.
    ...path(of("mouth.teeth", "decoration"), mouth.teeth, {
      fill: t.eye,
      stroke: t.ink,
      strokeWidth: t.width * 0.35,
      ...shown(front * mouth.teethShown)
    })
  ]
}

/**
 * Whether a mark draws anything. The kit kept a hidden face, a shut mouth's teeth or an unused stamp as a mark at no
 * opacity; the port leaves such a mark out, so no check holds what is not seen to a contrast.
 */
const seen = (mark: Scene.Mark): boolean => (mark.paint?.opacity ?? 1) > 0

/** The scanner's beam from the postage: a faint fan, and its line. */
export const beam = (model: Model, t: Tones): ReadonlyArray<Scene.Mark> => {
  const b = Box.beam(model, Box.geometry(model))
  return Array.filter([
    ...path({ id: "beam.fan", role: "decoration", part: "beam" }, b.fan, { fill: t.stamp, ...shown(b.shown * 0.13) }),
    ...path({ id: "beam.line", role: "decoration", part: "beam" }, b.path, { fill: t.stamp, ...shown(b.shown) })
  ], seen)
}

/**
 * The box's marks on the picture, in the kit's order: the body, the postage, the flaps, the tape, the face, each that
 * is seen. The beam, which the kit drew over all, is `beam`, for the drawing to put over whatever else it holds.
 */
export const box = (model: Model, t: Tones): ReadonlyArray<Scene.Mark> => {
  const g = Box.geometry(model)
  const all = Box.faces(model, g)
  return Array.filter(
    [
      ...body(model, g, all, t),
      ...postage(model, g, all, t),
      ...flaps(model, g, all, t),
      ...tape(model, g, t),
      ...face(model, g, all, t)
    ],
    seen
  )
}
