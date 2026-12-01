/**
 * The character's layout, a figure's third stage: the box turned and seen in perspective, and each part's outlines
 * placed on it, ready for a piece to draw. A rule that sets `hidden` leaves a part out, and one that sets `grow`
 * draws an eye, a brow, the mouth, a hand or the postage that much bigger.
 *
 * @since 0.1.0
 */
import type { Mark, Part, Type } from "../../src/index.ts"
import type * as Rig from "./Rig.ts"
import * as Shapes from "./Shapes.ts"

type Segments = ReadonlyArray<Mark.Segment>

/**
 * The picture's size, and where the character stands in it.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const PICTURE = { width: 400, height: 380, cx: 200, ground: 322, unit: 80 } as const

/**
 * One face of the box: which it is, its outline, and how much of it the eye sees, from 0 to 1.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Face = Readonly<{ side: "left" | "right" | "top" | "bottom" | "front"; path: Segments; shown: number }>

/**
 * The places a layout gives, by part: the ground and the shadow for the diagram, the box's faces and its
 * construction lines, and each feature's outlines.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Places = {
  readonly diagram: Readonly<{ width: number; height: number; shadow: Readonly<{ cx: number; cy: number; rx: number; ry: number; opacity: number }> }>
  readonly body: Readonly<{ faces: ReadonlyArray<Face>; guides: Segments; inside: Readonly<{ path: Segments; shown: number }>; dents: ReadonlyArray<Readonly<{ path: Segments; shown: number }>> }>
  readonly postage: Readonly<{
    label: Readonly<{ paper: Segments; lines: Segments; bars: Segments; shown: number }>
    tape: Readonly<{ top: Segments; front: Segments; shownTop: number; shownFront: number }>
    stamp: Readonly<{ paper: Segments; art: Segments; postmark: Segments; cancel: Segments; shown: number }>
  }>
  readonly eye: Readonly<{ white: Segments; pupil: Segments; glint: Segments; grip: Segments; shown: number; pupilShown: number; glintShown: number }>
  readonly brow: Readonly<{ path: Segments; shown: number }>
  readonly mouth: Readonly<{ path: Segments; teeth: Segments; grip: Segments; open: number; shown: number; teethShown: number }>
  readonly hand: Readonly<{ palm: Segments; fingers: ReadonlyArray<Segments>; thumb: Segments }>
  readonly flap: Readonly<{ path: Segments; shown: number; inner: boolean }>
  readonly tape: Readonly<{ strip: Segments; pad: Segments; width: number; shown: number }>
  readonly beam: Readonly<{ fan: Segments; line: Segments; shown: number }>
}

type Geometry = Readonly<{ size: number; hw: number; hh: number; hd: number; view: Shapes.View }>

const geometry = (model: Rig.Model): Geometry => {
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
    ...(b.tip === 0 ? {} : { tip: b.tip, pivot: b.tip > 0 ? -hw : hw })
  }
  return { size, hw, hh, hd, view }
}

type Planed = Readonly<{ side: Face["side"]; plane: Shapes.Plane; a: number; b: number }>

// The bottom first, so a face turned away is always behind one the eye sees.
const planes = ({ hw, hh, hd }: Geometry): ReadonlyArray<Planed> => [
  { side: "bottom", plane: { center: { x: 0, y: -hh, z: 0 }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 0, z: 1 } }, a: hw, b: hd },
  { side: "left", plane: { center: { x: -hw, y: 0, z: 0 }, u: { x: 0, y: 0, z: 1 }, v: { x: 0, y: 1, z: 0 } }, a: hd, b: hh },
  { side: "right", plane: { center: { x: hw, y: 0, z: 0 }, u: { x: 0, y: 0, z: -1 }, v: { x: 0, y: 1, z: 0 } }, a: hd, b: hh },
  { side: "top", plane: { center: { x: 0, y: hh, z: 0 }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 0, z: -1 } }, a: hw, b: hd },
  { side: "front", plane: { center: { x: 0, y: 0, z: hd }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 1, z: 0 } }, a: hw, b: hh }
]

const sign = (value: number): number => (value >= 0 ? 1 : -1)

/**
 * The box's faces, each corner rounded unless all three faces that meet there show, where it stays sharp. Every face
 * takes one radius, from the box's shortest half, so two faces round alike where they meet.
 */
const faces = (model: Rig.Model, g: Geometry): ReadonlyArray<Face> => {
  const all = planes(g)
  const shown: Readonly<Record<string, number>> = Object.fromEntries(all.map(({ side, plane }) => [side, Shapes.facing(g.view, plane)]))
  const seenAt = (corner: Shapes.V3): number => {
    const x = shown[sign(corner.x) > 0 ? "right" : "left"] ?? 0
    const y = shown[sign(corner.y) > 0 ? "top" : "bottom"] ?? 0
    const z = sign(corner.z) > 0 ? (shown["front"] ?? 0) : 0
    return Math.min(x, y, z)
  }
  const r = Math.min(g.hw, g.hh, g.hd) * 2 * model.body.round
  return all.map(({ side, plane, a, b }) => {
    const local: ReadonlyArray<Mark.Point> = [{ x: -a, y: b }, { x: a, y: b }, { x: a, y: -b }, { x: -a, y: -b }]
    const corner = (p: Mark.Point): Shapes.V3 => {
      const [u, v] = [plane.u, plane.v]
      return { x: plane.center.x + u.x * p.x + v.x * p.y, y: plane.center.y + u.y * p.x + v.y * p.y, z: plane.center.z + u.z * p.x + v.z * p.y }
    }
    const radii = local.map((p) => r * (1 - seenAt(corner(p))))
    const outline = Shapes.roundedRect(a, b, [radii[0] ?? 0, radii[1] ?? 0, radii[2] ?? 0, radii[3] ?? 0], model.body.puff * Math.min(a, b) * 0.12)
    return { side, path: Shapes.mapped(outline, Shapes.onPlane(g.view, plane)), shown: shown[side] ?? 0 }
  })
}

const line = (from: Mark.Point, to: Mark.Point): Segments => [["M", from.x, from.y], ["L", to.x, to.y]]

/** The lines the box is built from, as a pencil draws them: the hidden edges, and a cross and the eye line on the face. */
const guides = (model: Rig.Model, g: Geometry, all: ReadonlyArray<Face>): Segments => {
  const { hw, hh, hd, view } = g
  const shownOf = (side: Face["side"]): number => all.find((face) => face.side === side)?.shown ?? 0
  const sx = shownOf("right") >= shownOf("left") ? 1 : -1
  const sy = shownOf("top") >= shownOf("bottom") ? 1 : -1
  const at = (x: number, y: number, z: number): Mark.Point => Shapes.project(view, { x, y, z })
  const hidden = at(-sx * hw, -sy * hh, -hd)
  const eyeLine = model.eyes.height * hh
  return [
    ...line(hidden, at(sx * hw, -sy * hh, -hd)),
    ...line(hidden, at(-sx * hw, sy * hh, -hd)),
    ...line(hidden, at(-sx * hw, -sy * hh, hd)),
    ...line(at(0, -hh, hd), at(0, hh, hd)),
    ...line(at(-hw, 0, hd), at(hw, 0, hd)),
    ...line(at(-hw, eyeLine, hd), at(hw, eyeLine, hd))
  ]
}

const FRONT = (g: Geometry): Shapes.Plane => ({ center: { x: 0, y: 0, z: g.hd }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 1, z: 0 } })

/** The front as the face sees it: turned on itself by the face's spin. */
const FACE = (model: Rig.Model, g: Geometry): Shapes.Plane => {
  const [c, s] = [Math.cos(model.body.spin), Math.sin(model.body.spin)]
  return { center: { x: 0, y: 0, z: g.hd }, u: { x: c, y: s, z: 0 }, v: { x: -s, y: c, z: 0 } }
}

const rect = (x0: number, y0: number, x1: number, y1: number): Segments => [["M", x0, y0], ["L", x1, y0], ["L", x1, y1], ["L", x0, y1], ["Z"]]

const postage = (model: Rig.Model, g: Geometry, all: ReadonlyArray<Face>, grow: number): Places["postage"] => {
  const { hw, hh, hd, view } = g
  const shownOf = (side: Face["side"]): number => all.find((face) => face.side === side)?.shown ?? 0
  const { kind, tape } = model.postage

  // The shipping label, on the right side: an address in three lines, and a barcode under it.
  const right = Shapes.onPlane(view, { center: { x: hw, y: -hh * 0.18, z: 0 }, u: { x: 0, y: 0, z: -1 }, v: { x: 0, y: 1, z: 0 } })
  const lw = Math.min(hd * 0.62, hh * 0.5) * grow
  const lh = Math.min(lw * 0.72, hh * 0.36)
  const lines = [[0.5, 0.6], [0.22, 0.35], [-0.06, 0.5]].flatMap(([y = 0, end = 0]) => line({ x: -lw * 0.72, y: lh * y }, { x: lw * end, y: lh * y }))
  const bars = Array.from({ length: 9 }, (_, at) => -lw * 0.72 + (lw * 1.44 * at) / 8).flatMap((x) => line({ x, y: -lh * 0.38 }, { x, y: -lh * 0.78 }))

  // Packing tape, across the top from front to back, and down the front a little way.
  const tw = hw * 0.17 * Math.min(1, tape * 1.5)
  const tab = tabOf(g)
  const top = Shapes.onPlane(view, { center: { x: 0, y: hh, z: 0 }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 0, z: -1 } })
  const front = Shapes.onPlane(view, FRONT(g))
  // The tape across the top parts as the flaps open.
  const taped = Math.min(1, tape * 4) * (1 - Math.min(1, openOf(model) / 0.25))

  // The stamp, at the front's top right corner, cancelled by a postmark and three waves.
  const q = Math.min(hw, hh) * 0.24 * grow
  const sx = hw - q - hw * 0.1
  const sy = hh - q * 1.15 - hh * 0.1
  // The postmark half on the stamp, as a clerk's hand stamp falls.
  const pm = { x: sx - q * 1.05, y: sy - q * 0.2 }
  const wave = (y: number): Segments => [
    ["M", pm.x - q * 0.35, y],
    ["C", pm.x + q * 0.2, y + q * 0.22, pm.x + q * 0.6, y - q * 0.22, sx - q * 0.2, y],
    ["C", sx + q * 0.2, y + q * 0.22, sx + q * 0.6, y - q * 0.22, sx + q * 1.05, y]
  ]

  return {
    label: {
      paper: Shapes.mapped(Shapes.roundedRect(lw, lh, [2, 2, 2, 2], 0), right),
      lines: Shapes.mapped(lines, right),
      bars: Shapes.mapped(bars, right),
      shown: kind === "label" ? shownOf("right") : 0
    },
    tape: {
      top: Shapes.mapped(rect(-tw, -hd, tw, hd), top),
      front: Shapes.mapped(rect(-tw, hh - tab, tw, hh), front),
      shownTop: taped * shownOf("top"),
      shownFront: taped * shownOf("front")
    },
    stamp: {
      paper: Shapes.mapped(Shapes.roundedRect(q * 0.86, q, [0, 0, 0, 0], 0), (p) => front({ x: sx + p.x, y: sy + p.y })),
      art: Shapes.mapped(Shapes.roundedRect(q * 0.56, q * 0.68, [q * 0.12, q * 0.12, q * 0.12, q * 0.12], 0), (p) => front({ x: sx + p.x, y: sy + p.y })),
      postmark: Shapes.mapped(Shapes.ellipse(pm, q * 0.62, q * 0.62), front),
      cancel: Shapes.mapped([...wave(sy + q * 0.35), ...wave(sy), ...wave(sy - q * 0.35)], front),
      shown: kind === "stamp" ? shownOf("front") : 0
    }
  }
}

const sideOf = (instance: Part.Instance): number => (instance.fields["side"] === "left" ? -1 : 1)

/** How far the tape's tab runs down the front from its top. */
const tabOf = (g: Geometry): number => Math.min(g.hh * 0.26, g.size * 0.24)

/** How far open the wider-open flap is, in radians. */
const openOf = (model: Rig.Model): number => Math.max(model.flaps.left.open, model.flaps.right.open)

const TOP = (g: Geometry): Shapes.Plane => ({ center: { x: 0, y: g.hh, z: 0 }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 0, z: -1 } })

/** The inside of the box, dark under its top where the flaps open. */
const inside = (model: Rig.Model, g: Geometry, all: ReadonlyArray<Face>): Places["body"]["inside"] => {
  const topShown = all.find((face) => face.side === "top")?.shown ?? 0
  const r = Math.min(g.hw, g.hd) * 0.1
  return { path: Shapes.mapped(Shapes.roundedRect(g.hw * 0.93, g.hd * 0.9, [r, r, r, r], 0), Shapes.onPlane(g.view, TOP(g))), shown: topShown * Math.min(1, openOf(model) / 0.5) }
}

/** A crease at each bottom corner of the front, left then right, as big and as dark as the dent is deep. */
const dents = (model: Rig.Model, g: Geometry, all: ReadonlyArray<Face>): Places["body"]["dents"] => {
  const frontShown = all.find((face) => face.side === "front")?.shown ?? 0
  const front = Shapes.onPlane(g.view, FRONT(g))
  return ([-1, 1] as const).map((s) => {
    const depth = s < 0 ? model.dents.left : model.dents.right
    const c = Math.min(g.hw, g.hh) * (0.2 + 0.25 * depth)
    const [x, y] = [s * g.hw, -g.hh]
    const fold = { x: x - s * c * 0.45, y: y + c * 0.42 }
    const path: Segments = [["M", x - s * c, y], ["L", fold.x, fold.y], ["L", x, y + c], ["M", fold.x, fold.y], ["L", x - s * c * 0.2, y + c * 0.18]]
    return { path: Shapes.mapped(path, front), shown: frontShown * Math.min(1, depth * 3) }
  })
}

/**
 * Where a top flap is: its hinge along its side of the top, `open` radians up from lying shut across it, so a quarter
 * turn stands it up and a half lays it out flat; its plane, across from back to front and up from its hinge to its
 * free edge, faces up when it is shut.
 */
const flapPlane = (g: Geometry, side: number, open: number): Readonly<{ plane: Shapes.Plane; tip: Shapes.V3; length: number }> => {
  const length = g.hw
  const dir = { x: -side * Math.cos(open), y: Math.sin(open), z: 0 }
  const hinge = { x: side * g.hw, y: g.hh, z: 0 }
  return {
    plane: { center: { x: hinge.x + (dir.x * length) / 2, y: hinge.y + (dir.y * length) / 2, z: 0 }, u: { x: 0, y: 0, z: -side }, v: dir },
    tip: { x: hinge.x + dir.x * length, y: hinge.y + dir.y * length, z: 0 },
    length
  }
}

const flap = (model: Rig.Model, g: Geometry, side: number, open: number, all: ReadonlyArray<Face>, grow: number): Places["flap"] => {
  const topShown = all.find((face) => face.side === "top")?.shown ?? 0
  const { plane, length } = flapPlane(g, side, open)
  const a = g.hd
  const b = (length * grow) / 2
  const r = Math.min(a, b) * 0.1
  // Shut, a flap lies on the top, and shows as it does; open, it shows whichever way it is seen.
  const outer = Shapes.facing(g.view, plane)
  const inner = Shapes.facing(g.view, { ...plane, u: { x: -plane.u.x, y: -plane.u.y, z: -plane.u.z } })
  return {
    path: Shapes.mapped(Shapes.roundedRect(a, b, [r, r, r, r], model.body.bulge * b * 0.06), Shapes.onPlane(g.view, plane)),
    shown: Math.max(topShown, Math.min(1, open / 0.35)),
    inner: inner > outer
  }
}

/** Where the tape's strip leaves the box: the foot of its tab, down the front. */
const tapeStart = (g: Geometry): Mark.Point => Shapes.onPlane(g.view, FRONT(g))({ x: 0, y: g.hh - tabOf(g) })

/** A point of the picture `x` and `y` units of the character's size from the box's middle, y up. */
const fromMiddle = (g: Geometry, x: number, y: number): Mark.Point => {
  const middle = Shapes.project(g.view, { x: 0, y: 0, z: 0 })
  return { x: middle.x + x * g.size, y: middle.y - y * g.size }
}

const tapeEnd = (model: Rig.Model, g: Geometry): Mark.Point => {
  const start = tapeStart(g)
  const goal = fromMiddle(g, model.tape.x, model.tape.y)
  const k = model.tape.reach
  return { x: start.x + (goal.x - start.x) * k, y: start.y + (goal.y - start.y) * k }
}

/** The tape run out: a strip of nine points from its tab to its end, slack in waves and a droop, and a sticky pad. */
const tapeStrip = (model: Rig.Model, g: Geometry): Places["tape"] => {
  const start = tapeStart(g)
  const end = tapeEnd(model, g)
  const span = Math.hypot(end.x - start.x, end.y - start.y)
  const d = span < 1e-6 ? { x: 0, y: 1 } : { x: (end.x - start.x) / span, y: (end.y - start.y) / span }
  const n = { x: -d.y, y: d.x }
  const slack = model.tape.slack
  const wave = slack * Math.min(span * 0.12, g.size * 0.22)
  const points = Array.from({ length: 9 }, (_, i) => {
    const u = i / 8
    const off = wave * Math.sin(Math.PI * u) * Math.sin(3 * Math.PI * u)
    const droop = slack * span * 0.12 * Math.sin(Math.PI * u)
    return { x: start.x + (end.x - start.x) * u + n.x * off, y: start.y + (end.y - start.y) * u + n.y * off + droop }
  })
  const [first = start, ...rest] = points
  // The end as packing tape tears: square across the strip, cut in three teeth, never a pad or a hand.
  const width = g.size * 0.13
  const last = points[7] ?? start
  const along = Math.hypot(end.x - last.x, end.y - last.y) < 1e-6 ? d : { x: (end.x - last.x) / Math.hypot(end.x - last.x, end.y - last.y), y: (end.y - last.y) / Math.hypot(end.x - last.x, end.y - last.y) }
  const across = { x: -along.y, y: along.x }
  const at = (a: number, b: number): Mark.Point => ({ x: end.x + across.x * a * width + along.x * b * width, y: end.y + across.y * a * width + along.y * b * width })
  const teeth = [at(0.5, 0), at(0.33, 0.28), at(0.17, 0), at(0, 0.28), at(-0.17, 0), at(-0.33, 0.28), at(-0.5, 0)]
  const [tooth = end, ...more] = teeth
  return {
    strip: [["M", first.x, first.y], ...rest.map((p): Mark.Segment => ["L", p.x, p.y])],
    pad: [["M", at(0.5, -0.7).x, at(0.5, -0.7).y], ["L", tooth.x, tooth.y], ...more.map((p): Mark.Segment => ["L", p.x, p.y]), ["L", at(-0.5, -0.7).x, at(-0.5, -0.7).y], ["Z"]],
    width,
    shown: Math.min(1, model.tape.reach / 0.04)
  }
}

/** Where the beam comes from: the label's middle, or the stamp's where it wears one. */
const beamSource = (model: Rig.Model, g: Geometry): Mark.Point =>
  model.postage.kind === "label"
    ? Shapes.project(g.view, { x: g.hw, y: -g.hh * 0.18, z: 0 })
    : Shapes.onPlane(g.view, FRONT(g))({ x: g.hw * 0.66, y: g.hh * 0.62 })

const beamLine = (model: Rig.Model, g: Geometry): readonly [Mark.Point, Mark.Point] => {
  const c = fromMiddle(g, model.beam.x, model.beam.y)
  const half = model.beam.spread * g.size
  return [{ x: c.x - half, y: c.y }, { x: c.x + half, y: c.y }]
}

const beam = (model: Rig.Model, g: Geometry): Places["beam"] => {
  const source = beamSource(model, g)
  const [a, b] = beamLine(model, g)
  return {
    fan: [["M", source.x, source.y], ["L", a.x, a.y], ["L", b.x, b.y], ["Z"]],
    line: Shapes.capsule(a, b, g.size * 0.028),
    shown: model.beam.on
  }
}

/**
 * The box's middle on the picture, which the tape and the beam are aimed from.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const middleAt = (model: Rig.Model): Mark.Point => fromMiddle(geometry(model), 0, 0)

/**
 * Where the tape's end is on the picture, its sticky pad's middle: at the foot of its tab when it is in.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const tapeEndAt = (model: Rig.Model): Mark.Point => tapeEnd(model, geometry(model))

/**
 * The tape's `x` and `y` that run its end out to a point of the picture when its reach is 1.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const tapeFor = (model: Rig.Model, point: Mark.Point): Readonly<{ x: number; y: number }> => {
  const g = geometry(model)
  const middle = fromMiddle(g, 0, 0)
  return { x: (point.x - middle.x) / g.size, y: (middle.y - point.y) / g.size }
}

/**
 * Where the beam's line falls on the picture: its two ends.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const beamAt = (model: Rig.Model): readonly [Mark.Point, Mark.Point] => beamLine(model, geometry(model))

/**
 * Where a top flap's free edge is on the picture, at its middle: what bites when the flaps shut on something.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const flapTipAt = (model: Rig.Model, side: "left" | "right"): Mark.Point => {
  const g = geometry(model)
  return Shapes.project(g.view, flapPlane(g, side === "left" ? -1 : 1, model.flaps[side].open).tip)
}

/**
 * The point of the box's outline the eye sees that reaches furthest one way: the corner or edge that touches first
 * when the box moves that way. `toward` is a direction on the picture, y down.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const extremeAt = (model: Rig.Model, toward: Mark.Point): Mark.Point => {
  const points = outlinePoints(model, geometry(model))
  return points.reduce((best, p) => (p.x * toward.x + p.y * toward.y > best.x * toward.x + best.y * toward.y ? p : best), points[0] ?? { x: PICTURE.cx, y: PICTURE.ground })
}

const eye = (model: Rig.Model, g: Geometry, side: number, open: number, shown: number, grow: number): Places["eye"] => {
  const { size, hh, view } = g
  const front = Shapes.onPlane(view, FACE(model, g))
  const ex = side * model.eyes.apart * size
  const cy = model.eyes.height * hh
  const rx = model.eyes.size * size * grow
  const ry = rx * model.eyes.tall
  const ryOpen = Math.max(ry * 0.05, ry * open)
  // The lids close toward a line a little under the eye's middle.
  const cyOpen = cy - ry * (1 - Math.min(open, 1)) * 0.3
  const rp = rx * model.eyes.pupil
  const rpy = Math.min(rp, ryOpen * 0.95)
  const px = ex + model.eyes.gazeX * (rx - rp) * 0.9
  const py = cyOpen + model.eyes.gazeY * Math.max(0, ryOpen - rpy) * 0.9
  // The grip a reader takes the eye by sits on the pupil, so it moves as the eye looks and a drag can follow it.
  const grip = Math.max(rp, 13) + 2
  return {
    white: Shapes.mapped(Shapes.ellipse({ x: ex, y: cyOpen }, rx, ryOpen), front),
    pupil: Shapes.mapped(Shapes.ellipse({ x: px, y: py }, rp, rpy), front),
    glint: Shapes.mapped(Shapes.ellipse({ x: px - rp * 0.35, y: py + rpy * 0.35 }, rp * 0.28, Math.min(rp * 0.28, rpy * 0.5)), front),
    grip: Shapes.mapped(Shapes.ellipse({ x: px, y: py }, grip, grip), front),
    shown,
    pupilShown: Math.max(0, Math.min(1, (open - 0.08) / 0.12)),
    glintShown: Math.max(0, Math.min(1, (open - 0.2) / 0.2))
  }
}

const brow = (model: Rig.Model, g: Geometry, side: number, raise: number, shown: number, grow: number): Places["brow"] => {
  const { size, hh, view } = g
  const front = Shapes.onPlane(view, FACE(model, g))
  const ex = side * model.eyes.apart * size
  const ry = model.eyes.size * size * model.eyes.tall
  const cy = model.eyes.height * hh + ry + model.brows.gap * size + raise * size * 0.1
  const half = (model.brows.length * size * grow) / 2
  // Worried lifts the inner ends, cross drops them: the inner end is the one toward the middle.
  const angle = -side * model.brows.angle * 0.42
  const d = { x: Math.cos(angle) * half, y: Math.sin(angle) * half }
  const path = Shapes.capsule({ x: ex - d.x, y: cy - d.y }, { x: ex + d.x, y: cy + d.y }, (model.brows.weight * size) / 2)
  return { path: Shapes.mapped(path, front), shown }
}

const mouth = (model: Rig.Model, g: Geometry, shown: number, grow: number): Places["mouth"] => {
  const { size, hh, view } = g
  const front = Shapes.onPlane(view, FACE(model, g))
  const center = { x: 0, y: model.mouth.height * hh }
  // Wide pulls the corners out by up to a third, and drawn in, as an O is, by as much.
  const half = (model.mouth.width * size * grow * (1 + 0.3 * model.mouth.wide)) / 2
  const { smile, open, round, teeth } = model.mouth
  // The grip sits on the lower lip's middle, which drops as the mouth opens, so a drag down can follow it.
  const lip = center.y + smile * half * 0.32 - smile * half * 0.62 + open * half * 0.12 - 0.75 * open * half * (0.95 + 0.7 * round)
  return {
    path: Shapes.mapped(Shapes.mouth(center, half, smile, open, round), front),
    // The teeth fill more of the opening the more they show, and show only as far as the mouth is open.
    teeth: Shapes.mapped(Shapes.teeth(center, half, smile, open, round, 0.3 + 0.6 * teeth), front),
    grip: Shapes.mapped(Shapes.ellipse({ x: 0, y: lip }, Math.max(half, 13) + 2, 14), front),
    open: model.mouth.open,
    shown,
    teethShown: Math.min(1, teeth * 3) * Math.min(1, open / 0.08)
  }
}

/**
 * Where a hand beside the box floats from: the box's middle on the picture, how far out its outline reaches, and how
 * far past it the spread puts a hand, in pixels.
 */
const besideOf = (model: Rig.Model, g: Geometry): Readonly<{ middle: Mark.Point; reach: number }> => {
  const { size, hw, hd, view } = g
  const outline = hw * Math.abs(Math.cos(view.yaw)) + hd * Math.abs(Math.sin(view.yaw))
  return { middle: Shapes.project(view, { x: 0, y: 0, z: 0 }), reach: outline + model.hands.spread * size }
}

/** A hand's middle on the picture. */
const handMiddle = (model: Rig.Model, g: Geometry, side: number, h: Rig.Model["hands"]["left"]): Mark.Point => {
  const { size, hd, view } = g
  // Beside the box, a hand floats out from its outline as the eye sees it, `x` past the spread, and leans with it.
  // In front, it sits on the face, `x` from its middle. `front` blends the two, so a hand comes round to the face.
  const { middle, reach } = besideOf(model, g)
  const out = { x: side * (reach + h.x * size), y: h.y * size }
  const [cl, sl] = [Math.cos(view.lean + (view.tip ?? 0)), Math.sin(view.lean + (view.tip ?? 0))]
  const beside = { x: middle.x + out.x * cl - out.y * sl, y: middle.y - (out.x * sl + out.y * cl) }
  const onFace = Shapes.project(view, { x: side * h.x * size, y: h.y * size, z: hd + 4 })
  return { x: beside.x + (onFace.x - beside.x) * h.front, y: beside.y + (onFace.y - beside.y) * h.front }
}

/**
 * Where a hand is on the picture: its palm's middle.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const handAt = (model: Rig.Model, side: "left" | "right"): Mark.Point =>
  handMiddle(model, geometry(model), side === "left" ? -1 : 1, model.hands[side])

/**
 * The hand's `x` and `y` that float it beside the box with its middle at a point of the picture, as `handAt` would
 * give it back, the inverse of where a hand beside the box is drawn, and the `turn` that points its fingers from the
 * box's middle toward the point. `x` and `y` may land outside their rows' ranges.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const handFor = (model: Rig.Model, side: "left" | "right", point: Mark.Point): Readonly<{ x: number; y: number; turn: number }> => {
  const g = geometry(model)
  const { middle, reach } = besideOf(model, g)
  const own = side === "left" ? -1 : 1
  // The lean undone: the point's offset from the middle, y up, turned back by it.
  const d = { x: point.x - middle.x, y: middle.y - point.y }
  const [cl, sl] = [Math.cos(g.view.lean + (g.view.tip ?? 0)), Math.sin(g.view.lean + (g.view.tip ?? 0))]
  const out = { x: d.x * cl + d.y * sl, y: -d.x * sl + d.y * cl }
  // A mitten is drawn fingers up and turned on the picture, mirrored for the left hand: this turn points them along d.
  return { x: (own * out.x - reach) / g.size, y: out.y / g.size, turn: Math.atan2(-own * d.x, d.y) }
}

/** The roots of a t² + b t + c between 0 and 1, open at both ends. */
const rootsIn = (a: number, b: number, c: number): ReadonlyArray<number> => {
  if (Math.abs(a) < 1e-12) return Math.abs(b) < 1e-12 ? [] : [-c / b].filter((t) => t > 0 && t < 1)
  const d = b * b - 4 * a * c
  if (d < 0) return []
  const r = Math.sqrt(d)
  return [(-b - r) / (2 * a), (-b + r) / (2 * a)].filter((t) => t > 0 && t < 1)
}

/** The points a path passes through where it turns back across or down: each end, and each curve's own extremes, not its handles. */
const extremes = (segments: Segments): ReadonlyArray<Mark.Point> => {
  const out: Array<Mark.Point> = []
  let at: Mark.Point = { x: 0, y: 0 }
  for (const segment of segments) {
    if (segment[0] === "M" || segment[0] === "L") {
      at = { x: segment[1], y: segment[2] }
      out.push(at)
    } else if (segment[0] === "C") {
      const [p0, p1, p2, p3] = [at, { x: segment[1], y: segment[2] }, { x: segment[3], y: segment[4] }, { x: segment[5], y: segment[6] }]
      const on = (t: number): Mark.Point => {
        const s = 1 - t
        const [k0, k1, k2, k3] = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t]
        return { x: k0 * p0.x + k1 * p1.x + k2 * p2.x + k3 * p3.x, y: k0 * p0.y + k1 * p1.y + k2 * p2.y + k3 * p3.y }
      }
      // A cubic's slope over three is A (1 - t)² + 2 B (1 - t) t + C t², a quadratic in t for each axis.
      for (const axis of ["x", "y"] as const) {
        const [a, b, c] = [p1[axis] - p0[axis], p2[axis] - p1[axis], p3[axis] - p2[axis]]
        for (const t of rootsIn(a - 2 * b + c, 2 * (b - a), a)) out.push(on(t))
      }
      at = p3
      out.push(at)
    }
  }
  return out
}

/**
 * Where the box stands on the picture: `foot`, across the middle of its bottom and down the lowest point of its
 * outline, the point to put on a floor; `lowest`, that point of the outline itself; `corners`, the bottom face's four
 * square corners as the eye sees them, back left, back right, front right, front left; and `left` and `right`, how
 * far the box's outline reaches across.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Footing = Readonly<{ foot: Mark.Point; lowest: Mark.Point; corners: ReadonlyArray<Mark.Point>; left: number; right: number }>

/** How much of a face must show for its outline to count in full toward the lowest point. */
const SEEN = 0.1

/**
 * The lowest point of the outline the eye sees. A face turning into view counts as much as it shows until a tenth of
 * it does, so the point never jumps as a face comes round: where a face only just seen reaches lower than the others,
 * as a rounded or puffed corner does, the box sinks onto it as the face turns into view, where counting it all at once
 * moved the whole picture 1.3 px in a frame.
 */
const lowestOf = (model: Rig.Model, g: Geometry): Mark.Point => {
  const lower = (at: Mark.Point, point: Mark.Point): Mark.Point => (point.y > at.y ? point : at)
  const none = { x: PICTURE.cx, y: -Infinity }
  const seen = faces(model, g).flatMap((face) => (face.shown > 0 ? [{ shown: face.shown, low: extremes(face.path).reduce(lower, none) }] : []))
  const full = seen.filter((face) => face.shown >= SEEN)
  const base = (full.length > 0 ? full : seen).map((face) => face.low).reduce(lower, none)
  if (!Number.isFinite(base.y)) return { x: PICTURE.cx, y: PICTURE.ground }
  return seen.reduce((at, { shown, low }) => lower(at, { x: low.x, y: base.y + (low.y - base.y) * Math.min(1, shown / SEEN) }), base)
}

/** The points the outline the eye sees passes through where it turns back across or down. */
const outlinePoints = (model: Rig.Model, g: Geometry): ReadonlyArray<Mark.Point> =>
  faces(model, g).filter((face) => face.shown > 0.01).flatMap((face) => extremes(face.path))

/**
 * Where the box stands, at any squash, turn, lean, tip and hop: its lowest point is that of the faces the eye sees,
 * their rounded corners counted as drawn, and a hop lifts it with the box. Across, the foot is where the middle of its
 * bottom stands untipped, so a tip turns the box over its edge and the edge stays where it was.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const footingOf = (model: Rig.Model): Footing => {
  const g = geometry(model)
  const points = outlinePoints(model, g)
  const lowest = lowestOf(model, g)
  const at = (x: number, z: number): Mark.Point => Shapes.project(g.view, { x, y: -g.hh, z })
  const untipped = g.view.tip === undefined ? g.view : { ...g.view, tip: 0 }
  return {
    foot: { x: Shapes.project(untipped, { x: 0, y: -g.hh, z: 0 }).x, y: lowest.y },
    lowest,
    corners: [at(-g.hw, -g.hd), at(g.hw, -g.hd), at(g.hw, g.hd), at(-g.hw, g.hd)],
    left: Math.min(...points.map((point) => point.x)),
    right: Math.max(...points.map((point) => point.x))
  }
}

/**
 * The point under the box to stand on a floor: across, the middle of its bottom; down, the lowest point of its
 * outline. Place the picture so this point is on the floor and the box stands on it, squashed or not, never sunk in.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const footAt = (model: Rig.Model): Mark.Point => footingOf(model).foot

/**
 * The point under the box to stand on a floor with its hop showing: the foot of the same box with no hop, so a
 * picture placed by it rises by the hop, where one placed by `footAt` stays on the floor.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const groundAt = (model: Rig.Model): Mark.Point => (model.body.hop === 0 ? footAt(model) : footAt({ ...model, body: { ...model.body, hop: 0 } }))

/**
 * The head's crown, where a mark over it goes: `top`, the highest point of the outline the eye sees; `corners`, the
 * top face's four square corners as the eye sees them, back left, back right, front right, front left; and `left`
 * and `right`, the outermost of those corners on each side.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Crown = Readonly<{ top: Mark.Point; corners: ReadonlyArray<Mark.Point>; left: Mark.Point; right: Mark.Point }>

/**
 * The head's crown at any squash, turn, lean, tip and hop.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const crownOf = (model: Rig.Model): Crown => {
  const g = geometry(model)
  const points = outlinePoints(model, g)
  const top = points.reduce((high, point) => (point.y < high.y ? point : high), points[0] ?? { x: PICTURE.cx, y: PICTURE.ground - 2 * g.hh })
  const at = (x: number, z: number): Mark.Point => Shapes.project(g.view, { x, y: g.hh, z })
  const corners = [at(-g.hw, -g.hd), at(g.hw, -g.hd), at(g.hw, g.hd), at(-g.hw, g.hd)]
  const outermost = (sign: number): Mark.Point => corners.reduce((far, point) => (sign * point.x > sign * far.x ? point : far))
  return { top, corners, left: outermost(-1), right: outermost(1) }
}

/**
 * Where the eyes look from on the picture: the middle of the eye line, on the box's front.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const eyesAt = (model: Rig.Model): Mark.Point => {
  const g = geometry(model)
  return Shapes.onPlane(g.view, FACE(model, g))({ x: 0, y: model.eyes.height * g.hh })
}

/** A point of a mitten, drawn fingers up in units of its radius, turned, mirrored for the left hand so its thumb is toward the box, and put in place. */
const placer = (model: Rig.Model, g: Geometry, side: number, h: Rig.Model["hands"]["left"], grow: number) => {
  const at = handMiddle(model, g, side, h)
  const r = model.hands.size * g.size * grow * h.scale
  const [ct, st] = [Math.cos(h.turn), Math.sin(h.turn)]
  return (p: Mark.Point): Mark.Point => {
    const x = (p.x * ct - p.y * st) * side
    const y = p.x * st + p.y * ct
    return { x: at.x + x * r, y: at.y - y * r }
  }
}

const SPREADS = [-0.42, 0, 0.42] as const

/** A finger's base and tip, in units of the mitten's radius: the one nearest the thumb, the first, points. */
const finger = (h: Rig.Model["hands"]["left"], index: number): readonly [Mark.Point, Mark.Point] => {
  const spread = SPREADS[index] ?? 0
  const base = { x: Math.sin(spread) * 0.62, y: Math.cos(spread) * 0.62 }
  const own = 0.32 + 0.82 * (1 - h.curl)
  const length = index === 0 ? Math.max(own, 0.32 + 1.05 * h.point) : own
  return [base, { x: base.x + Math.sin(spread * 1.2) * length, y: base.y + Math.cos(spread * 1.2) * length }]
}

/**
 * Where a hand's pointing finger ends on the picture: the far edge of its round tip, what a poke touches with.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const fingertipAt = (model: Rig.Model, side: "left" | "right"): Mark.Point => {
  const h = model.hands[side]
  const [base, tip] = finger(h, 0)
  const length = Math.hypot(tip.x - base.x, tip.y - base.y)
  const d = length < 1e-6 ? { x: 0, y: 1 } : { x: (tip.x - base.x) / length, y: (tip.y - base.y) / length }
  return placer(model, geometry(model), side === "left" ? -1 : 1, h, 1)({ x: tip.x + d.x * 0.27, y: tip.y + d.y * 0.27 })
}

const hand = (model: Rig.Model, g: Geometry, side: number, h: Rig.Model["hands"]["left"], grow: number): Places["hand"] => {
  const place = placer(model, g, side, h, grow)
  const fingers = SPREADS.map((_, index) => {
    const [base, tip] = finger(h, index)
    return Shapes.mapped(Shapes.capsule(base, tip, 0.27), place)
  })
  const angle = ((200 - 100 * h.thumb) * Math.PI) / 180
  const thumbBase = { x: -0.7, y: -0.05 }
  const thumbLength = 0.42 + 0.38 * h.thumb
  const thumbTip = { x: thumbBase.x + Math.cos(angle) * thumbLength, y: thumbBase.y + Math.sin(angle) * thumbLength }
  return {
    palm: Shapes.mapped(Shapes.ellipse({ x: 0, y: 0 }, 0.92, 0.85), place),
    fingers,
    thumb: Shapes.mapped(Shapes.capsule(thumbBase, thumbTip, 0.27), place)
  }
}

/**
 * The character laid out: each instance's place, in the instances' order, and none where a rule hides it.
 *
 * @stability unstable
 * @category layouts
 * @since 0.1.0
 */
export const layout = (model: Rig.Model, laying: Type.Laying): Type.Placement => {
  const g = geometry(model)
  const all = faces(model, g)
  const frontShown = all.find((face) => face.side === "front")?.shown ?? 0
  const places = laying.instances.map((instance, at): unknown => {
    const set = laying.layout[at] ?? {}
    if (set.hidden === true) return undefined
    const grow = set.grow ?? 1
    const side = sideOf(instance)
    switch (instance.part) {
      case "diagram": {
        const rx = (g.hw * Math.abs(Math.cos(g.view.yaw)) + g.hd * Math.abs(Math.sin(g.view.yaw))) * 1.08 * (1 - model.body.hop * 0.4)
        // A tipped box's shadow goes with its middle, over the edge it stands on.
        const cx = g.view.tip === undefined ? PICTURE.cx : PICTURE.cx + Shapes.project(g.view, { x: 0, y: 0, z: 0 }).x - Shapes.project({ ...g.view, tip: 0 }, { x: 0, y: 0, z: 0 }).x
        return { width: PICTURE.width, height: PICTURE.height, shadow: { cx, cy: PICTURE.ground, rx, ry: rx * 0.17 + 2, opacity: Math.max(0.25, 1 - model.body.hop * 1.6) } }
      }
      case "body":
        return { faces: all, guides: guides(model, g, all), inside: inside(model, g, all), dents: dents(model, g, all) }
      case "flap":
        return flap(model, g, side, side < 0 ? model.flaps.left.open : model.flaps.right.open, all, grow)
      case "tape":
        return tapeStrip(model, g)
      case "beam":
        return beam(model, g)
      case "postage":
        return postage(model, g, all, grow)
      case "eye":
        return eye(model, g, side, (side < 0 ? model.eyes.left.open : model.eyes.right.open) * (1 - model.eyes.lid), frontShown, grow)
      case "brow":
        return brow(model, g, side, side < 0 ? model.brows.left.raise : model.brows.right.raise, frontShown, grow)
      case "mouth":
        return mouth(model, g, frontShown, grow)
      case "hand":
        return hand(model, g, side, side < 0 ? model.hands.left : model.hands.right, grow)
      default:
        return undefined
    }
  })
  return { width: PICTURE.width, height: PICTURE.height, places }
}
