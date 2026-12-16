/**
 * The kit's layout of the box (Layout.ts): the box turned and seen in perspective, its faces, its inside and dents,
 * its postage, its flaps, its run-out tape and its beam, each as outlines on the picture and how much of it shows.
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import type { Model } from "./model.ts"
import * as Shapes from "./shapes.ts"

type Segments = Shapes.Segments
type Point = Shapes.Point

/** The picture the kit drew Parcel in, and where it stands in it: its middle across, the ground, and its unit. */
export const PICTURE = { width: 400, height: 380, cx: 200, ground: 322, unit: 80 } as const

/** A side of the box. */
export type Side = "left" | "right" | "top" | "bottom" | "front"

/** One face of the box: which it is, its outline, and how much of it the eye sees, from 0 to 1. */
export interface Face {
  readonly side: Side
  readonly path: Segments
  readonly shown: number
}

/** An outline and how much of it shows. */
export interface Shown {
  readonly path: Segments
  readonly shown: number
}

/** The box's size in pixels, its half-sizes as squashed, and how it is seen. */
export interface Geometry {
  readonly size: number
  readonly hw: number
  readonly hh: number
  readonly hd: number
  readonly view: Shapes.View
}

/** The box's size and how it is seen, from the model. */
export const geometry = (model: Model): Geometry => {
  const b = model.body
  const size = PICTURE.unit * b.size
  const hw = (b.w * size) / Math.sqrt(b.squash)
  const hh = b.h * size * b.squash
  const hd = (b.d * size) / Math.sqrt(b.squash)
  const view: Shapes.View = {
    yaw: b.yaw + b.turn,
    pitch: b.pitch + b.nod,
    lean: b.lean,
    foot: -hh,
    mid: hh,
    lift: b.hop * size,
    cx: PICTURE.cx,
    ground: PICTURE.ground,
    focal: 9 * PICTURE.unit,
    bend: { rack: b.rack, bulge: b.bulge, sag: b.sag, hw, hh, hd },
    // A tip to the left, as a lean is, turns the box over its left edge, and one to the right over its right.
    tip: b.tip,
    pivot: b.tip === 0 ? 0 : b.tip > 0 ? -hw : hw
  }
  return { size, hw, hh, hd, view }
}

interface Planed {
  readonly side: Side
  readonly plane: Shapes.Plane
  readonly a: number
  readonly b: number
}

// The bottom first, so a face turned away is always behind one the eye sees.
const planes = ({ hd, hh, hw }: Geometry): ReadonlyArray<Planed> => [
  {
    side: "bottom",
    plane: { center: { x: 0, y: -hh, z: 0 }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 0, z: 1 } },
    a: hw,
    b: hd
  },
  {
    side: "left",
    plane: { center: { x: -hw, y: 0, z: 0 }, u: { x: 0, y: 0, z: 1 }, v: { x: 0, y: 1, z: 0 } },
    a: hd,
    b: hh
  },
  {
    side: "right",
    plane: { center: { x: hw, y: 0, z: 0 }, u: { x: 0, y: 0, z: -1 }, v: { x: 0, y: 1, z: 0 } },
    a: hd,
    b: hh
  },
  {
    side: "top",
    plane: { center: { x: 0, y: hh, z: 0 }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 0, z: -1 } },
    a: hw,
    b: hd
  },
  {
    side: "front",
    plane: { center: { x: 0, y: 0, z: hd }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 1, z: 0 } },
    a: hw,
    b: hh
  }
]

const sign = (value: number): number => (value >= 0 ? 1 : -1)

/** How much of a side the eye sees, of the faces given. */
export const shownOf = (all: ReadonlyArray<Face>, side: Side): number =>
  Option.match(Array.findFirst(all, (face) => face.side === side), { onNone: () => 0, onSome: (face) => face.shown })

/** How much of a side the eye sees, from 0 to 1, as `faces` has it, with no outline drawn. */
export const showing = (model: Model, side: Side): number => {
  const g = geometry(model)
  return Option.match(Array.findFirst(planes(g), (p) => p.side === side), {
    onNone: () => 0,
    onSome: ({ plane }) => Shapes.facing(g.view, plane)
  })
}

/** A point of a plane, `p.x` along its first axis and `p.y` along its second. */
const onAxes = (plane: Shapes.Plane, p: Point): Shapes.V3 => ({
  x: plane.center.x + plane.u.x * p.x + plane.v.x * p.y,
  y: plane.center.y + plane.u.y * p.x + plane.v.y * p.y,
  z: plane.center.z + plane.u.z * p.x + plane.v.z * p.y
})

/**
 * The box's faces, each corner rounded unless all three faces that meet there show, where it stays sharp. Every face
 * takes one radius, from the box's shortest half, so two faces round alike where they meet.
 */
export const faces = (model: Model, g: Geometry): ReadonlyArray<Face> => {
  const all = planes(g)
  const shown = new Map(Array.map(all, ({ plane, side }) => [side, Shapes.facing(g.view, plane)] as const))
  const seen = (side: Side): number => shown.get(side) ?? 0
  const seenAt = (c: Shapes.V3): number =>
    Math.min(
      seen(sign(c.x) > 0 ? "right" : "left"),
      seen(sign(c.y) > 0 ? "top" : "bottom"),
      sign(c.z) > 0 ? seen("front") : 0
    )
  const r = Math.min(g.hw, g.hh, g.hd) * 2 * model.body.round
  return Array.map(all, ({ a, b, plane, side }): Face => {
    const [tl, tr, br, bl] = Array.map(
      [{ x: -a, y: b }, { x: a, y: b }, { x: a, y: -b }, { x: -a, y: -b }],
      (p) => r * (1 - seenAt(onAxes(plane, p)))
    )
    const outline = Shapes.roundedRect(
      a,
      b,
      [tl ?? 0, tr ?? 0, br ?? 0, bl ?? 0],
      model.body.puff * Math.min(a, b) * 0.12
    )
    return { side, path: Shapes.mapped(outline, Shapes.onPlane(g.view, plane)), shown: seen(side) }
  })
}

const line = (from: Point, to: Point): Segments => [["M", from.x, from.y], ["L", to.x, to.y]]

/** The front, as the box's own. */
export const FRONT = (g: Geometry): Shapes.Plane => ({
  center: { x: 0, y: 0, z: g.hd },
  u: { x: 1, y: 0, z: 0 },
  v: { x: 0, y: 1, z: 0 }
})

/** The top, its second axis toward the back. */
const TOP = (g: Geometry): Shapes.Plane => ({
  center: { x: 0, y: g.hh, z: 0 },
  u: { x: 1, y: 0, z: 0 },
  v: { x: 0, y: 0, z: -1 }
})

const rect = (x0: number, y0: number, x1: number, y1: number): Segments => [
  ["M", x0, y0],
  ["L", x1, y0],
  ["L", x1, y1],
  ["L", x0, y1],
  ["Z"]
]

/** How far the tape's tab runs down the front from its top. */
const tabOf = (g: Geometry): number => Math.min(g.hh * 0.26, g.size * 0.24)

/** How far open the wider-open flap is, in radians. */
const openOf = (model: Model): number => Math.max(model.flaps.left, model.flaps.right)

/** The shipping label, on the right side: an address in three lines, and a barcode under it. */
export interface Label {
  readonly paper: Segments
  readonly lines: Segments
  readonly bars: Segments
  readonly shown: number
}

/** Packing tape across the top from front to back, and down the front a little way. */
export interface Taped {
  readonly top: Segments
  readonly front: Segments
  readonly shownTop: number
  readonly shownFront: number
}

/** The stamp, at the front's top right corner, cancelled by a postmark and three waves. */
export interface Stamp {
  readonly paper: Segments
  readonly art: Segments
  readonly postmark: Segments
  readonly cancel: Segments
  readonly shown: number
}

/** The postage: the label, the tape and the stamp, the one the build doesn't wear clear. */
export interface Postage {
  readonly label: Label
  readonly tape: Taped
  readonly stamp: Stamp
}

const label = (model: Model, g: Geometry, all: ReadonlyArray<Face>): Label => {
  const { hd, hh, hw, view } = g
  const right = Shapes.onPlane(view, {
    center: { x: hw, y: -hh * 0.18, z: 0 },
    u: { x: 0, y: 0, z: -1 },
    v: { x: 0, y: 1, z: 0 }
  })
  const lw = Math.min(hd * 0.62, hh * 0.5)
  const lh = Math.min(lw * 0.72, hh * 0.36)
  const rows: ReadonlyArray<readonly [number, number]> = [[0.5, 0.6], [0.22, 0.35], [-0.06, 0.5]]
  const lines = Array.flatMap(rows, ([y, end]) => line({ x: -lw * 0.72, y: lh * y }, { x: lw * end, y: lh * y }))
  const bars = Array.flatMap(
    Array.makeBy(9, (at) => -lw * 0.72 + (lw * 1.44 * at) / 8),
    (x) => line({ x, y: -lh * 0.38 }, { x, y: -lh * 0.78 })
  )
  return {
    paper: Shapes.mapped(Shapes.roundedRect(lw, lh, [2, 2, 2, 2], 0), right),
    lines: Shapes.mapped(lines, right),
    bars: Shapes.mapped(bars, right),
    shown: model.postage.kind === "label" ? shownOf(all, "right") : 0
  }
}

const taped = (model: Model, g: Geometry, all: ReadonlyArray<Face>): Taped => {
  const { hd, hh, hw, view } = g
  const tw = hw * 0.17 * Math.min(1, model.postage.tape * 1.5)
  const tab = tabOf(g)
  // The tape across the top parts as the flaps open.
  const shut = Math.min(1, model.postage.tape * 4) * (1 - Math.min(1, openOf(model) / 0.25))
  return {
    top: Shapes.mapped(rect(-tw, -hd, tw, hd), Shapes.onPlane(view, TOP(g))),
    front: Shapes.mapped(rect(-tw, hh - tab, tw, hh), Shapes.onPlane(view, FRONT(g))),
    shownTop: shut * shownOf(all, "top"),
    shownFront: shut * shownOf(all, "front")
  }
}

const stamp = (model: Model, g: Geometry, all: ReadonlyArray<Face>): Stamp => {
  const { hh, hw } = g
  const front = Shapes.onPlane(g.view, FRONT(g))
  const q = Math.min(hw, hh) * 0.24
  const sx = hw - q - hw * 0.1
  const sy = hh - q * 1.15 - hh * 0.1
  const at = (p: Point): Point => front({ x: sx + p.x, y: sy + p.y })
  // The postmark half on the stamp, as a clerk's hand stamp falls.
  const pm = { x: sx - q * 1.05, y: sy - q * 0.2 }
  const wave = (y: number): Segments => [
    ["M", pm.x - q * 0.35, y],
    ["C", pm.x + q * 0.2, y + q * 0.22, pm.x + q * 0.6, y - q * 0.22, sx - q * 0.2, y],
    ["C", sx + q * 0.2, y + q * 0.22, sx + q * 0.6, y - q * 0.22, sx + q * 1.05, y]
  ]
  const r = q * 0.12
  return {
    paper: Shapes.mapped(Shapes.roundedRect(q * 0.86, q, [0, 0, 0, 0], 0), at),
    art: Shapes.mapped(Shapes.roundedRect(q * 0.56, q * 0.68, [r, r, r, r], 0), at),
    postmark: Shapes.mapped(Shapes.ellipse(pm, q * 0.62, q * 0.62), front),
    cancel: Shapes.mapped([...wave(sy + q * 0.35), ...wave(sy), ...wave(sy - q * 0.35)], front),
    shown: model.postage.kind === "stamp" ? shownOf(all, "front") : 0
  }
}

/** The postage the build wears, and the one it doesn't, clear. */
export const postage = (model: Model, g: Geometry, all: ReadonlyArray<Face>): Postage => ({
  label: label(model, g, all),
  tape: taped(model, g, all),
  stamp: stamp(model, g, all)
})

/** The inside of the box, dark under its top where the flaps open. */
export const inside = (model: Model, g: Geometry, all: ReadonlyArray<Face>): Shown => {
  const r = Math.min(g.hw, g.hd) * 0.1
  return {
    path: Shapes.mapped(Shapes.roundedRect(g.hw * 0.93, g.hd * 0.9, [r, r, r, r], 0), Shapes.onPlane(g.view, TOP(g))),
    shown: shownOf(all, "top") * Math.min(1, openOf(model) / 0.5)
  }
}

/** A crease at each bottom corner of the front, left then right, as big and as dark as the dent is deep. */
export const dents = (model: Model, g: Geometry, all: ReadonlyArray<Face>): readonly [Shown, Shown] => {
  const front = Shapes.onPlane(g.view, FRONT(g))
  const dent = (s: number, depth: number): Shown => {
    const c = Math.min(g.hw, g.hh) * (0.2 + 0.25 * depth)
    const x = s * g.hw
    const y = -g.hh
    const fold = { x: x - s * c * 0.45, y: y + c * 0.42 }
    const path: Segments = [["M", x - s * c, y], ["L", fold.x, fold.y], ["L", x, y + c], ["M", fold.x, fold.y], [
      "L",
      x - s * c * 0.2,
      y + c * 0.18
    ]]
    return { path: Shapes.mapped(path, front), shown: shownOf(all, "front") * Math.min(1, depth * 3) }
  }
  return [dent(-1, model.dents.left), dent(1, model.dents.right)]
}

/**
 * Where a top flap is: its hinge along its side of the top, `open` radians up from lying shut across it, so a quarter
 * turn stands it up and a half lays it out flat; its plane, across from back to front and up from its hinge to its
 * free edge, faces up when it is shut.
 */
export const flapPlane = (g: Geometry, side: number, open: number) => {
  const length = g.hw
  const dir = { x: -side * Math.cos(open), y: Math.sin(open), z: 0 }
  const hinge = { x: side * g.hw, y: g.hh, z: 0 }
  const plane: Shapes.Plane = {
    center: { x: hinge.x + (dir.x * length) / 2, y: hinge.y + (dir.y * length) / 2, z: 0 },
    u: { x: 0, y: 0, z: -side },
    v: dir
  }
  return { plane, tip: { x: hinge.x + dir.x * length, y: hinge.y + dir.y * length, z: 0 }, length }
}

/** A flap: its outline, how much of it shows, and whether the eye sees its inner side. */
export interface Flap extends Shown {
  readonly inner: boolean
}

/** A top flap, `side` -1 for the left and 1 for the right. */
export const flap = (model: Model, g: Geometry, side: number, all: ReadonlyArray<Face>): Flap => {
  const open = side < 0 ? model.flaps.left : model.flaps.right
  const { length, plane } = flapPlane(g, side, open)
  const a = g.hd
  const b = length / 2
  const r = Math.min(a, b) * 0.1
  // Shut, a flap lies on the top, and shows as it does; open, it shows whichever way it is seen.
  const outer = Shapes.facing(g.view, plane)
  const inner = Shapes.facing(g.view, { ...plane, u: { x: -plane.u.x, y: -plane.u.y, z: -plane.u.z } })
  return {
    path: Shapes.mapped(
      Shapes.roundedRect(a, b, [r, r, r, r], model.body.bulge * b * 0.06),
      Shapes.onPlane(g.view, plane)
    ),
    // At least as shown as the top (which is never over 1), and fully shown once open past 0.35 rad.
    shown: Number.clamp(open / 0.35, { minimum: shownOf(all, "top"), maximum: 1 }),
    inner: inner > outer
  }
}

/** Where the tape's strip leaves the box: the foot of its tab, down the front. */
const tapeStart = (g: Geometry): Point => Shapes.onPlane(g.view, FRONT(g))({ x: 0, y: g.hh - tabOf(g) })

/** A point of the picture `x` and `y` units of the character's size from the box's middle, y up. */
export const fromMiddle = (g: Geometry, x: number, y: number): Point => {
  const middle = Shapes.project(g.view, { x: 0, y: 0, z: 0 })
  return { x: middle.x + x * g.size, y: middle.y - y * g.size }
}

/** Where the tape's end is: at the foot of its tab when it is in, run out toward its point as it reaches. */
export const tapeEnd = (model: Model, g: Geometry): Point => {
  const start = tapeStart(g)
  const goal = fromMiddle(g, model.tape.x, model.tape.y)
  const k = model.tape.reach
  return { x: start.x + (goal.x - start.x) * k, y: start.y + (goal.y - start.y) * k }
}

/** The tape run out: its strip, its torn end's sticky pad, its width, and how much of it shows. */
export interface Tape extends Shown {
  readonly pad: Segments
  readonly width: number
}

const unitAlong = (from: Point, to: Point, otherwise: Point): Point => {
  const length = Math.hypot(to.x - from.x, to.y - from.y)
  return length < 1e-6 ? otherwise : { x: (to.x - from.x) / length, y: (to.y - from.y) / length }
}

/** The tape run out: a strip of nine points from its tab to its end, slack in waves and a droop, and a sticky pad. */
export const tape = (model: Model, g: Geometry): Tape => {
  const start = tapeStart(g)
  const end = tapeEnd(model, g)
  const span = Math.hypot(end.x - start.x, end.y - start.y)
  const d = unitAlong(start, end, { x: 0, y: 1 })
  const n = { x: -d.y, y: d.x }
  const slack = model.tape.slack
  const wave = slack * Math.min(span * 0.12, g.size * 0.22)
  const points = Array.makeBy(9, (i) => {
    const u = i / 8
    const off = wave * Math.sin(Math.PI * u) * Math.sin(3 * Math.PI * u)
    const droop = slack * span * 0.12 * Math.sin(Math.PI * u)
    return { x: start.x + (end.x - start.x) * u + n.x * off, y: start.y + (end.y - start.y) * u + n.y * off + droop }
  })
  // The end as packing tape tears: square across the strip, cut in three teeth.
  const width = g.size * 0.13
  const along = unitAlong(points[7] ?? start, end, d)
  const across = { x: -along.y, y: along.x }
  const at = (a: number, b: number): Point => ({
    x: end.x + across.x * a * width + along.x * b * width,
    y: end.y + across.y * a * width + along.y * b * width
  })
  const teeth = [at(0.5, 0), at(0.33, 0.28), at(0.17, 0), at(0, 0.28), at(-0.17, 0), at(-0.33, 0.28), at(-0.5, 0)]
  const corner = (p: Point, op: "M" | "L"): Shapes.Segment => [op, p.x, p.y]
  return {
    path: Array.map(points, (p, i) => corner(p, i === 0 ? "M" : "L")),
    pad: [corner(at(0.5, -0.7), "M"), ...Array.map(teeth, (p) => corner(p, "L")), corner(at(-0.5, -0.7), "L"), ["Z"]],
    width,
    shown: Math.min(1, model.tape.reach / 0.04)
  }
}

/** A scanner's beam: its fan from the postage to its line, and the line. */
export interface Beam extends Shown {
  readonly fan: Segments
}

/** Where the beam comes from: the label's middle, or the stamp's where it wears one. */
const beamSource = (model: Model, g: Geometry): Point =>
  model.postage.kind === "label"
    ? Shapes.project(g.view, { x: g.hw, y: -g.hh * 0.18, z: 0 })
    : Shapes.onPlane(g.view, FRONT(g))({ x: g.hw * 0.66, y: g.hh * 0.62 })

/** Where the beam's line falls: its two ends. */
export const beamLine = (model: Model, g: Geometry): readonly [Point, Point] => {
  const c = fromMiddle(g, model.beam.x, model.beam.y)
  const half = model.beam.spread * g.size
  return [{ x: c.x - half, y: c.y }, { x: c.x + half, y: c.y }]
}

/** The beam, its fan from the postage and its line. */
export const beam = (model: Model, g: Geometry): Beam => {
  const source = beamSource(model, g)
  const [a, b] = beamLine(model, g)
  return {
    fan: [["M", source.x, source.y], ["L", a.x, a.y], ["L", b.x, b.y], ["Z"]],
    path: Shapes.capsule(a, b, g.size * 0.028),
    shown: model.beam.on
  }
}

/** Where a top flap's free edge is on the picture, at its middle: what bites when the flaps shut on something. */
export const flapTip = (model: Model, g: Geometry, side: number): Point =>
  Shapes.project(g.view, flapPlane(g, side, side < 0 ? model.flaps.left : model.flaps.right).tip)
