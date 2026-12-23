/**
 * The scene laws: a type's drawings keep to the scene's own algebra. Groups compose (`groupsCompose`): a drawing put
 * in one more group is moved, scaled and faded by it, as `Scene.parts` and `Scene.effectiveOpacity` report it.
 * The geometry laws (`./traceLaws.ts`) hold for any scene: a trace stops on the outline, farthest along
 * (`traceOnBoundary`), moves with the mark's map (`traceAffine`) and is never a point that is not a number
 * (`traceTotal`); the index agrees with a brute force (`indexAgrees`).
 *
 * The plain laws of Layer 0 (spec 02 §4): zoom keeps the point under the pointer (`zoomAnchorLaw`), unproject
 * undoes project (`projectUnprojectRoundTripLaw`) and a camera flies van Wijk and Nuij's closed form (`flightLaw`); blends move as little as their weights (`mixContinuous`), two
 * colours blend one way (`mixOklabAgrees`), and every colour written shows in its gamut (`inGamut`); a viewport
 * survives JSON (`viewportSchemaRoundTrip`). Each draws its cases from a Schema, so each is an Effect.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Camera from "@effect-diagram/scene/Camera"
import * as Color from "@effect-diagram/scene/Color"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Viewport from "@effect-diagram/scene/Viewport"
import type * as Text from "@effect-diagram/text/Text"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import type * as Combiner from "effect/Combiner"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { dist } from "../internal/testing/measure.ts"
import * as Oracle from "../internal/testing/oklab.ts"
import { broken, brokenIf, check, overModelsWith } from "../internal/testing/run.ts"
import { finite, int } from "../internal/testing/schemas.ts"
import type { CheckOptions, LawError, LawOptions } from "./models.ts"

export { clipAwareHitLaw, type HitTest } from "./clipHitLaw.ts"
export { indexAgrees, traceAffine, traceOnBoundary, traceTotal } from "./traceLaws.ts"

/** The group a drawing is put in: a scale on each axis and a move (a box stays a box), and an opacity. */
const Wrap = /*#__PURE__*/ Schema.Struct({
  sx: /*#__PURE__*/ finite(0.25, 4),
  sy: /*#__PURE__*/ finite(0.25, 4),
  tx: /*#__PURE__*/ finite(-1000, 1000),
  ty: /*#__PURE__*/ finite(-1000, 1000),
  opacity: /*#__PURE__*/ finite(0, 1)
})
type Wrap = typeof Wrap.Type

/** Equal but for `slack` and a millionth of their size, what a map's rounding leaves. */
const near = (a: number, b: number, slack = 0): boolean =>
  Math.abs(a - b) <= slack + 1e-6 * (1 + Math.abs(a) + Math.abs(b))

/**
 * The same box, each edge to the half pixel a curve's box is measured to (`Scene.bounds` cuts a cubic into chords
 * within half a pixel as drawn): half a pixel in the group, and half a pixel out of it, through the group's scale.
 */
const sameBox = (a: Scene.Box, b: Scene.Box, w: Wrap): boolean => {
  const x = 0.5 * (1 + w.sx)
  const y = 0.5 * (1 + w.sy)
  return near(a.x, b.x, x) && near(a.y, b.y, y) && near(a.x + a.width, b.x + b.width, x) &&
    near(a.y + a.height, b.y + b.height, y)
}

const shown = (b: Scene.Box): string =>
  Array.join(Array.map([b.x, b.y, b.width, b.height], (n) => `${Number.round(n, 2)}`), ", ")

/** A box through the group's map. */
const mapped = (b: Scene.Box, w: Wrap): Scene.Box => ({
  x: w.sx * b.x + w.tx,
  y: w.sy * b.y + w.ty,
  width: w.sx * b.width,
  height: w.sy * b.height
})

/** The scene in one more group, outermost, named apart from its own: every mark and group in no group joins it. */
const wrapped = (scene: Scene.Scene, w: Wrap): Scene.Scene => {
  const taken = new Set(Array.map(scene.groups ?? [], (g) => g.id))
  let id = "law"
  while (taken.has(id)) id = `${id}~`
  const root: Scene.Group = { id, transform: [w.sx, 0, 0, w.sy, w.tx, w.ty], opacity: w.opacity }
  return {
    ...scene,
    groups: [root, ...Array.map(scene.groups ?? [], (g) => (g.parent === undefined ? { ...g, parent: id } : g))],
    marks: Array.map(scene.marks, (m) => (m.group === undefined ? { ...m, group: id } : m))
  }
}

/** Why a drawing does not compose with a group around it: a mark's opacity, or a part's box. */
const uncomposed = (scene: Scene.Scene, w: Wrap): Option.Option<string> => {
  const put = wrapped(scene, w)
  const faded = Array.findFirst(
    Array.zip(scene.marks, put.marks),
    ([m, n]) => !near(Scene.effectiveOpacity(put, n), Scene.effectiveOpacity(scene, m) * w.opacity)
  )
  if (Option.isSome(faded)) {
    const [m, n] = faded.value
    return Option.some(
      `${m.id} is drawn at opacity ${Scene.effectiveOpacity(put, n)} in a group of ${w.opacity}, not ${
        Scene.effectiveOpacity(scene, m) * w.opacity
      }`
    )
  }
  const before = new Map(Array.map(Scene.parts(scene), (p) => [p.part, p] as const))
  const after = Scene.parts(put)
  if (after.length !== before.size) return Option.some(`${after.length} parts in the group, not ${before.size}`)
  return Option.map(
    Array.findFirst(after, (p) => {
      const q = before.get(p.part)
      return q === undefined || q.role !== p.role || q.label !== p.label || !sameBox(p.box, mapped(q.box, w), w)
    }),
    (p) => {
      const q = before.get(p.part)
      return q === undefined
        ? `${p.part} is a part only in the group`
        : `${p.part} is at ${shown(p.box)} in the group, not ${shown(mapped(q.box, w))}`
    }
  )
}

const WrapArbitrary = /*#__PURE__*/ Arbitrary.schema(Wrap)

/**
 * Groups compose: every mark of a drawing is drawn at an opacity within [0, 1], its own times its groups', and the
 * drawing put in one more group (a scale on each axis, a move and an opacity, drawn from a Schema) has each part's
 * box moved by the group's map (to the half pixel a curve's box is measured to), its role and label kept, and each
 * mark's opacity times the group's. A mark in a group the scene lacks, or groups in a loop, break it. The camera is
 * left out: a group's map is the law.
 */
export const groupsCompose = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  options?: LawOptions
): Effect.Effect<void, LawError, Text.TextMetrics> =>
  overModelsWith(
    "groupsCompose",
    diagram,
    WrapArbitrary,
    { sx: 2, sy: 0.5, tx: 40, ty: -30, opacity: 0.5 },
    ([model, w]) =>
      Effect.gen(function*() {
        const { camera: _camera, ...scene } = (yield* Diagram.drawTotal(diagram, model, { look: options?.look })).scene
        const off = Array.findFirst(scene.marks, (m) => {
          const o = Scene.effectiveOpacity(scene, m)
          return !Number.between(o, { minimum: 0, maximum: 1 })
        })
        if (Option.isSome(off)) {
          const o = Scene.effectiveOpacity(scene, off.value)
          return yield* broken({ model }, `${off.value.id} is drawn at opacity ${o}, outside [0, 1]`)
        }
        const why = uncomposed(scene, w)
        yield* brokenIf({ model, group: w }, why)
      }),
    options
  )

/** How a plain law is checked (`CheckOptions` of `./models.ts`). */
export type { CheckOptions }

/** A camera a host might hold, a viewport it might show in, a point of that viewport, and a zoom factor. */
const Zoom = /*#__PURE__*/ Schema.Struct({
  x: /*#__PURE__*/ finite(-10_000, 10_000),
  y: /*#__PURE__*/ finite(-10_000, 10_000),
  zoom: /*#__PURE__*/ finite(0.1, 8),
  rotate: /*#__PURE__*/ finite(-360, 360),
  width: /*#__PURE__*/ finite(100, 4000),
  height: /*#__PURE__*/ finite(100, 4000),
  across: /*#__PURE__*/ finite(0, 1),
  down: /*#__PURE__*/ finite(0, 1),
  factor: /*#__PURE__*/ finite(0.1, 10),
  px: /*#__PURE__*/ finite(-10_000, 10_000),
  py: /*#__PURE__*/ finite(-10_000, 10_000)
})
type Zoom = typeof Zoom.Type

const zoomExample: Zoom = {
  x: 120,
  y: -40,
  zoom: 1.7,
  rotate: 33,
  width: 800,
  height: 600,
  across: 0.8,
  down: 0.2,
  factor: 2.5,
  px: 17,
  py: 230
}

const cameraOf = (z: Zoom): Camera.Camera => Camera.make({ x: z.x, y: z.y, zoom: z.zoom, rotate: z.rotate })

const ZoomArbitrary = /*#__PURE__*/ Arbitrary.schema(Zoom)

/**
 * Zoom keeps the point under the pointer: after `Camera.zoomAt` by any factor about any point of the viewport, the
 * world point that showed there shows there still, to within half a pixel.
 */
export const zoomAnchorLaw = (options?: CheckOptions): Effect.Effect<void, LawError> =>
  check("zoomAnchor", ZoomArbitrary, [zoomExample], (z) => {
    const camera = cameraOf(z)
    const viewport = { width: z.width, height: z.height }
    const anchor = { x: z.across * z.width, y: z.down * z.height }
    const zoomed = Camera.zoomAt(camera, z.factor, anchor, viewport)
    return Option.match(Camera.unproject(camera, viewport, anchor), {
      onNone: () => broken(z, "no world point under the anchor"),
      onSome: (world) => {
        const after = Camera.project(zoomed, viewport, world)
        return dist(after, anchor) < 0.5
          ? Effect.void
          : broken(z, `the anchor moved ${dist(after, anchor)} px, from ${shownPoint(anchor)} to ${shownPoint(after)}`)
      }
    })
  }, options)

/**
 * Unproject undoes project: a world point shown through any camera and brought back is where it was, to within a
 * millionth of a pixel (and of its size).
 */
export const projectUnprojectRoundTripLaw = (options?: CheckOptions): Effect.Effect<void, LawError> =>
  check("projectUnprojectRoundTrip", ZoomArbitrary, [zoomExample], (z) => {
    const camera = cameraOf(z)
    const viewport = { width: z.width, height: z.height }
    const world = { x: z.px, y: z.py }
    return Option.match(Camera.unproject(camera, viewport, Camera.project(camera, viewport, world)), {
      onNone: () => broken(z, "unproject gave nothing for a camera that zooms"),
      onSome: (back) =>
        dist(back, world) <= 1e-6 * (1 + Math.abs(world.x) + Math.abs(world.y))
          ? Effect.void
          : broken(z, `${shownPoint(world)} came back as ${shownPoint(back)}`)
    })
  }, options)

const shownPoint = (p: Scene.Point): string => `(${p.x}, ${p.y})`

/**
 * Two cameras a flight goes between, by powers of ten: zooms from 1e-4 to 1e4, a pan from 1e-3 to 1e6 px along an
 * angle (none when `still`), a screen 10 to 1e4 px wide (or, when `vast`, 1e300 px, where the flight's numbers
 * overflow); and the share of the way flown.
 */
const Flight = /*#__PURE__*/ Schema.Struct({
  x: /*#__PURE__*/ finite(-10_000, 10_000),
  y: /*#__PURE__*/ finite(-10_000, 10_000),
  from: /*#__PURE__*/ finite(-4, 4),
  to: /*#__PURE__*/ finite(-4, 4),
  pan: /*#__PURE__*/ finite(-3, 6),
  angle: /*#__PURE__*/ finite(0, 6.28),
  still: Schema.Boolean,
  span: /*#__PURE__*/ finite(1, 4),
  vast: Schema.Boolean,
  t: /*#__PURE__*/ finite(0, 1)
})
type Flight = typeof Flight.Type

/** Zoom 1 to 0.001 with a 1 px pan, half way. */
const deepFlight: Flight = {
  x: 0,
  y: 0,
  from: 0,
  to: -3,
  pan: 0,
  angle: 0,
  still: false,
  span: 3,
  vast: false,
  t: 0.5
}

/** Zoom 1 to 0.0001 with a 10 px pan on a screen 1e300 px wide, half way. */
const vastFlight: Flight = {
  x: 0,
  y: 0,
  from: 0,
  to: -4,
  pan: 1,
  angle: 0,
  still: false,
  span: 3,
  vast: true,
  t: 0.5
}

const flightEnds = (f: Flight) => {
  const length = f.still ? 0 : 10 ** f.pan
  return {
    from: Camera.make({ x: f.x, y: f.y, zoom: 10 ** f.from }),
    to: Camera.make({ x: f.x + length * Math.cos(f.angle), y: f.y + length * Math.sin(f.angle), zoom: 10 ** f.to }),
    span: f.vast ? 1e300 : 10 ** f.span
  }
}

const RHO = 1.42

/**
 * Where van Wijk and Nuij's flight (ρ 1.42) is at `t`, from its closed form: the share `u` of the way its centre has
 * gone and its zoom, with `r = -asinh(b)` and `u = w0 sinh(ρs) / (ρ² d cosh(ρs + r0))`, nothing large taken from
 * large; a zoom alone (its view `w0 (w1 / w0)^t` wide) when the two centres are one. None when its numbers overflow.
 */
const closedForm = (from: Camera.Camera, to: Camera.Camera, span: number, t: number) => {
  const w0 = span / from.zoom
  const w1 = span / to.zoom
  const d = dist(to, from)
  const rho2 = RHO * RHO
  const rho4 = RHO ** 4
  const b0 = (w1 * w1 - w0 * w0 + rho4 * d * d) / (2 * w0 * rho2 * d)
  const b1 = (w1 * w1 - w0 * w0 - rho4 * d * d) / (2 * w1 * rho2 * d)
  const r0 = -Math.asinh(b0)
  const r1 = -Math.asinh(b1)
  const a = t * (r1 - r0)
  const [u, w] = d === 0
    ? [t, w0 * (w1 / w0) ** t]
    : [(w0 * Math.sinh(a)) / (rho2 * d * Math.cosh(a + r0)), (w0 * Math.cosh(r0)) / Math.cosh(a + r0)]
  return globalThis.Number.isFinite(u) && globalThis.Number.isFinite(w) && w > 0
    ? Option.some({ u, zoom: span / w })
    : Option.none()
}

/** Why a flown camera is not where the closed form (or, past it, the log-zoom) puts it, if it is not. */
const offFlight = (f: Flight): string | undefined => {
  const { from, span, to } = flightEnds(f)
  const got = Camera.interpolate(from, to, f.t, { span })
  const dx = to.x - from.x
  const dy = to.y - from.y
  const want = Option.getOrElse(closedForm(from, to, span, f.t), () => ({
    u: f.t,
    zoom: Math.exp(Math.log(from.zoom) + (Math.log(to.zoom) - Math.log(from.zoom)) * f.t)
  }))
  const off = Math.hypot(got.x - (from.x + want.u * dx), got.y - (from.y + want.u * dy))
  if (!(Array.every([got.x, got.y, got.zoom], globalThis.Number.isFinite) && got.zoom > 0)) {
    return `flew to ${shownPoint(got)} at zoom ${got.zoom}`
  }
  if (got.zoom > Number.max(from.zoom, to.zoom) * (1 + 1e-9)) return `zoomed in to ${got.zoom}, past both ends`
  if (!(off <= 1e-6 * (1 + Math.hypot(dx, dy)))) return `the centre is ${off} px from the closed form's`
  return Math.abs(got.zoom / want.zoom - 1) <= 1e-6 ? undefined : `zoom ${got.zoom}, not ${want.zoom}`
}

const FlightArbitrary = /*#__PURE__*/ Arbitrary.schema(Flight)

/**
 * A camera flies van Wijk and Nuij's path (`Camera.interpolate`'s default): at any share of the way, between zooms
 * from 1e-4 to 1e4 with pans up to 1e6 px (a deep zoom too), its camera is finite, its zoom above 0 and no more than
 * the larger end's (it zooms out to pan, never in past either end), and its centre and zoom within a millionth of the
 * closed form's; where the closed form's numbers overflow (a screen 1e300 px wide), the log-zoom's: the centre moved
 * evenly and the zoom's logarithm too.
 */
export const flightLaw = (options?: CheckOptions): Effect.Effect<void, LawError> =>
  check("flight", FlightArbitrary, [deepFlight, vastFlight], (f) => {
    const why = offFlight(f)
    return why === undefined ? Effect.void : broken(f, why)
  }, options)

/** One channel of a colour away from black (where one 8-bit step stays under 0.005 in OKLab). */
const channel = /*#__PURE__*/ int(32, 255)

/** A colour with alpha from 0.5 to 1, as `rgba()`. */
const Paint = /*#__PURE__*/ Schema.Struct({
  r: channel,
  g: channel,
  b: channel,
  alpha: /*#__PURE__*/ finite(0.5, 1)
})
type Paint = typeof Paint.Type

const css = (p: Paint): string => `rgba(${p.r}, ${p.g}, ${p.b}, ${p.alpha})`

const share = /*#__PURE__*/ finite(0.01, 1)

/** Two to four colours, and two sets of weights for them. */
const Blend = /*#__PURE__*/ Schema.Struct({
  colors: /*#__PURE__*/ Schema.Tuple([Paint, Paint, Paint, Paint]),
  count: /*#__PURE__*/ int(2, 4),
  weights: /*#__PURE__*/ Schema.Tuple([share, share, share, share]),
  others: /*#__PURE__*/ Schema.Tuple([share, share, share, share]),
  nudge: /*#__PURE__*/ Schema.Boolean
})
type Blend = typeof Blend.Type

const blendExample: Blend = {
  colors: [
    { r: 68, g: 176, b: 32, alpha: 0.729 },
    { r: 242, g: 199, b: 57, alpha: 0.872 },
    { r: 40, g: 60, b: 220, alpha: 1 },
    { r: 255, g: 255, b: 255, alpha: 0.5 }
  ],
  count: 3,
  weights: [0.2, 0.5, 0.3, 1],
  others: [0.21, 0.5, 0.29, 1],
  nudge: true
}

/** Weights scaled to sum to one, as `mixMany` scales them. */
const shares = (ws: ReadonlyArray<number>): ReadonlyArray<number> => {
  const sum = Number.sumAll(ws)
  return Array.map(ws, (w) => w / sum)
}

/** The OKLab distance between two colours, alpha added in: none when either does not read. */
const apart = (a: string, b: string): Option.Option<number> =>
  Option.zipWith(
    Color.toOklab(a),
    Color.toOklab(b),
    (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) + Math.abs(p[3] - q[3])
  )

const BlendArbitrary = /*#__PURE__*/ Arbitrary.schema(Blend)

/**
 * Blends move as little as their weights: for two to four colours with alpha from 0.5 to 1 (away from black),
 * `Color.mixMany` at two sets of weights lands no further apart in OKLab (alpha added) than 2 times how far the
 * weights moved (the L1 distance of the weights scaled to sum to one), and the 0.01 an 8-bit result rounds by. The 2
 * is what premultiplying costs: no colour weighs more than twice another when every alpha is at least a half, and
 * sRGB's colours lie within 1 of each other in OKLab.
 */
export const mixContinuous = (options?: CheckOptions): Effect.Effect<void, LawError> =>
  check("mixContinuous", BlendArbitrary, [blendExample], (b) => {
    const colors = Array.map(Array.take(b.colors, b.count), css)
    const one = shares(Array.take(b.weights, b.count))
    const nudged = b.nudge ? Array.map(one, (w, i) => w + ((b.others[i] ?? 0.5) - 0.5) * 0.02) : b.others
    const two = shares(Array.map(Array.take(nudged, b.count), (w) => Number.max(w, 1e-6)))
    const moved = Array.reduce(Array.zip(one, two), 0, (s, [p, q]) => s + Math.abs(p - q))
    if (!Array.isReadonlyArrayNonEmpty(colors)) return broken(b, "no colours")
    const far = Option.flatMap(
      Option.zipWith(Color.mixMany(colors, one), Color.mixMany(colors, two), (p, q) => [p, q] as const),
      ([p, q]) => Option.map(apart(p, q), (d) => [p, q, d] as const)
    )
    return Option.match(far, {
      onNone: () => broken(b, "a blend did not read"),
      onSome: ([p, q, d]) =>
        d <= 2 * moved + 0.01
          ? Effect.void
          : broken({ colors, one, two }, `${p} and ${q} are ${d} apart in OKLab for weights ${moved} apart`)
    })
  }, options)

/** Two colours and a share of the way between them. */
const Pair = /*#__PURE__*/ Schema.Struct({ from: Paint, to: Paint, t: /*#__PURE__*/ finite(0, 1) })
type Pair = typeof Pair.Type

const pairExample: Pair = {
  from: { r: 255, g: 32, b: 32, alpha: 1 },
  to: { r: 32, g: 32, b: 255, alpha: 0.6 },
  t: 0.5
}

/** A paint's OKLab and alpha, by the oracle. */
const oracleOf = (p: Paint) => ({ lab: Oracle.labOfSrgb([p.r / 255, p.g / 255, p.b / 255]), alpha: p.alpha })

/**
 * Two colours mixed at `t` in premultiplied OKLab, by the oracle: each colour's OKLab taken at its alpha, the sums by
 * weight divided by the mixed alpha.
 */
const premultiplied = (p: Pair): { readonly lab: Oracle.Lab; readonly alpha: number } => {
  const a = oracleOf(p.from)
  const b = oracleOf(p.to)
  const wa = (1 - p.t) * a.alpha
  const wb = p.t * b.alpha
  const alpha = wa + wb
  const at = (k: 0 | 1 | 2) => (wa * a.lab[k] + wb * b.lab[k]) / alpha
  return { lab: [at(0), at(1), at(2)], alpha }
}

/** Whether encoded channels lie in the gamut, to a millionth. */
const inside = (rgb: Oracle.Rgb): boolean =>
  Array.every(rgb, (v) => Number.between(v, { minimum: -1e-6, maximum: 1 + 1e-6 }))

/** Why a mix is not what the oracle's premultiplied OKLab mix writes, if it is not. */
const offOracle = (p: Pair, mixed: string): string | undefined => {
  const want = premultiplied(p)
  return Option.match(Oracle.readWritten(mixed), {
    onNone: () => `it wrote ${mixed}, which is no colour it writes`,
    onSome: (w) => {
      const d = Oracle.deltaE(Oracle.labOfWritten(w), want.lab)
      // Written to the byte, a colour in sRGB is within 0.006 of its OKLab; one the mix takes outside sRGB is mapped
      // back within a just-noticeable difference (0.02), as CSS Color 4 maps it.
      const bound = inside(Oracle.srgbOfLab(want.lab)) ? 0.006 : 0.026
      if (!(d <= bound)) return `it wrote ${mixed}, ${d} from the oracle's premultiplied OKLab mix`
      return Math.abs(w.alpha - want.alpha) <= 1e-4 ? undefined : `it wrote alpha ${w.alpha}, not ${want.alpha}`
    }
  })
}

const PairArbitrary = /*#__PURE__*/ Arbitrary.schema(Pair)

/**
 * Two colours blend one way, premultiplied OKLab: `Color.mixMany` of two colours at `1 - t` and `t` is, to the
 * character, `Color.mix` of them at `t` in OKLab, given or by default; and what it writes is, to its byte, the mix an
 * oracle works apart from the library (Ottosson's matrices, each colour's OKLab taken at its alpha), its alpha to the
 * fourth place.
 */
export const mixOklabAgrees = (options?: CheckOptions): Effect.Effect<void, LawError> =>
  check("mixOklabAgrees", PairArbitrary, [pairExample], (p) => {
    const from = css(p.from)
    const to = css(p.to)
    const many = Color.mixMany([from, to], [1 - p.t, p.t])
    const given = Color.mix(from, to, p.t, { space: "oklab" })
    const plain = Color.mix(from, to, p.t)
    const same = (o: Option.Option<string>) => Option.getOrUndefined(o) === Option.getOrUndefined(many)
    if (!(Option.isSome(many) && same(given) && same(plain))) {
      return broken({ from, to, t: p.t }, `mixMany gave ${shownOption(many)}, mix ${shownOption(given)}`)
    }
    const off = offOracle(p, many.value)
    return off === undefined ? Effect.void : broken({ from, to, t: p.t }, off)
  }, options)

const shownOption = (o: Option.Option<string>): string => Option.getOrElse(o, () => "nothing")

/** A colour anywhere in OKLCH, most of them outside sRGB, and a gamut. */
const Wide = /*#__PURE__*/ Schema.Struct({
  lightness: /*#__PURE__*/ finite(0, 1),
  chroma: /*#__PURE__*/ finite(0, 0.5),
  hue: /*#__PURE__*/ finite(0, 360),
  other: Paint,
  t: /*#__PURE__*/ finite(0, 1),
  gamut: /*#__PURE__*/ Schema.Literals(["srgb", "p3"])
})
type Wide = typeof Wide.Type

const wideExample: Wide = {
  lightness: 0.7,
  chroma: 0.4,
  hue: 30,
  other: { r: 32, g: 200, b: 255, alpha: 1 },
  t: 0.3,
  gamut: "srgb"
}

const wideP3: Wide = {
  lightness: 0.7,
  chroma: 0.4,
  hue: 30,
  other: { r: 32, g: 200, b: 255, alpha: 1 },
  t: 0.3,
  gamut: "p3"
}

/**
 * Why a colour written for a gamut does not show there, read by the oracle, if it does not: it is not written for that
 * gamut, a channel lies past 0 or 1, or (where `lightness` is the lightness asked) it is not as light as asked to
 * within the just-noticeable difference CSS Color 4 maps by (0.02) and a byte: a gamut map keeps lightness and gives
 * up chroma, where clipping each channel would not.
 */
const notShown = (c: string, gamut: "srgb" | "p3", lightness: number | undefined): string | undefined =>
  Option.match(Oracle.readWritten(c), {
    onNone: () => `${c} is no colour it writes`,
    onSome: (w) => {
      if (w.gamut !== gamut || !inside(w.rgb)) return `${c} is not inside ${gamut}`
      if (lightness === undefined) return undefined
      const [L] = Oracle.labOfWritten(w)
      const want = Number.clamp(lightness, { minimum: 0, maximum: 1 })
      return Math.abs(L - want) <= 0.025 ? undefined : `${c} has lightness ${L}, not ${want}`
    }
  })

const WideArbitrary = /*#__PURE__*/ Arbitrary.schema(Wide)

/**
 * Every colour the library writes shows: `Color.toGamut` of any OKLCH colour, and `Color.mix` and `Color.mixMany` of
 * it with another, written for sRGB or Display P3, read back by an oracle apart from the library, lie inside that
 * gamut (no channel past 0 or 1 by more than a millionth); and the gamut map keeps lightness: `toGamut` as light as
 * the colour, and the mixes in OKLab as light as the oracle's premultiplied mix.
 */
export const inGamut = (options?: CheckOptions): Effect.Effect<void, LawError> =>
  check("inGamut", WideArbitrary, [wideExample, wideP3], (w) => {
    const wide = `oklch(${w.lightness} ${w.chroma} ${w.hue})`
    const lab = Oracle.labOfLch(w.lightness, w.chroma, w.hue)
    const other = oracleOf(w.other)
    const mixedL = ((1 - w.t) * lab[0] + w.t * other.alpha * other.lab[0]) / ((1 - w.t) + w.t * other.alpha)
    const written: ReadonlyArray<readonly [string, Option.Option<string>, number | undefined]> = [
      ["toGamut", Color.toGamut(wide, w.gamut), w.lightness],
      ["mix", Color.mix(wide, css(w.other), w.t, { gamut: w.gamut }), mixedL],
      ["mix in OKLCH", Color.mix(wide, css(w.other), w.t, { space: "oklch", gamut: w.gamut }), undefined],
      ["mixMany", Color.mixMany([wide, css(w.other)], [1 - w.t, w.t], { gamut: w.gamut }), mixedL]
    ]
    const outside = Array.findFirst(written, ([how, c, L]) =>
      Option.match(c, {
        onNone: () => Option.some(`${how} wrote nothing`),
        onSome: (s) => Option.map(Option.fromNullishOr(notShown(s, w.gamut, L)), (why) => `${how}: ${why}`)
      }))
    return Option.match(outside, {
      onNone: () => Effect.void,
      onSome: (why) => broken({ color: wide, ...w }, why)
    })
  }, options)

const ViewportJson = /*#__PURE__*/ Schema.fromJsonString(Viewport.Schema)
const encodeViewport = /*#__PURE__*/ Schema.encodeUnknownResult(ViewportJson)
const decodeViewport = /*#__PURE__*/ Schema.decodeUnknownResult(ViewportJson)

const ViewportArbitrary = /*#__PURE__*/ Arbitrary.schema(Viewport.Schema)

/**
 * A viewport survives JSON: any viewport its Schema draws, written as JSON (without its brand) and read back, is a
 * viewport again, equal to the one written but for its `undefined` fields, which are left out; a preset is too.
 */
export const viewportSchemaRoundTrip = (options?: CheckOptions): Effect.Effect<void, LawError> =>
  check(
    "viewportSchemaRoundTrip",
    ViewportArbitrary,
    [Viewport.vertical(), Viewport.slide({ fit: "cover", backdrop: "#101010" }), {
      ...Viewport.slide(),
      safe: { top: undefined, left: 8 },
      fit: undefined
    }],
    (v) => {
      const json = encodeViewport(v)
      const back = Result.flatMap(json, decodeViewport)
      if (Result.isFailure(back)) return broken(v, `the round trip failed: ${globalThis.String(back.failure)}`)
      if (Result.isSuccess(json) && String.includes("~effect-diagram")(json.success)) {
        return broken(v, `the JSON keeps the brand: ${json.success}`)
      }
      return Viewport.isViewport(back.success) && Equal.equals(back.success, asJson(v))
        ? Effect.void
        : broken(v, `it came back as ${shownViewport(back.success)}`)
    },
    options
  )

const set = (o: Readonly<Record<string, number | undefined>>) => Record.filter(o, Predicate.isNotUndefined)

/** A viewport as JSON can hold it: a field that is `undefined` is a field left out. */
const asJson = (v: Viewport.Viewport): Viewport.Viewport => Viewport.make({ ...v, safe: v.safe && set({ ...v.safe }) })

/** A viewport as its JSON, for a law's message. */
const shownViewport = (v: Viewport.Viewport): string =>
  Result.match(encodeViewport(v), { onFailure: () => "a viewport JSON cannot write", onSuccess: (s) => s })

/** Up to three names a family of defs gives, each to a def or to none. */
const named = <S extends Schema.Top>(def: S) =>
  Schema.Struct({ a: Schema.optionalKey(def), b: Schema.optionalKey(def), c: Schema.optionalKey(def) })

/** Defs with either family or neither, a few names and a few defs, so two of them often give one name two defs. */
const SomeDefs = /*#__PURE__*/ Schema.Struct({
  fills: /*#__PURE__*/ Schema.optionalKey(/*#__PURE__*/ named(/*#__PURE__*/ Schema.Struct({
    _tag: /*#__PURE__*/ Schema.tag("LinearGradient"),
    angle: /*#__PURE__*/ Schema.Literals([0, 45, 90]),
    stops: /*#__PURE__*/ Schema.Tuple([])
  }))),
  effects: /*#__PURE__*/ Schema.optionalKey(/*#__PURE__*/ named(/*#__PURE__*/ Schema.Struct({
    _tag: /*#__PURE__*/ Schema.tag("Blur"),
    radius: /*#__PURE__*/ Schema.Literals([1, 2, 3])
  })))
})
const ThreeDefs = /*#__PURE__*/ Schema.Tuple([SomeDefs, SomeDefs, SomeDefs])

const FAMILIES: ReadonlyArray<"fills" | "effects"> = ["fills", "effects"]
const NAMES: ReadonlyArray<string> = ["a", "b", "c"]

/** What `combine` gets wrong of `a` and `b`: a family or a name it adds or drops, or a name the second does not win. */
const miscombined = (combine: Combiner.Combiner<Scene.Defs>["combine"], a: Scene.Defs, b: Scene.Defs) => {
  const both = combine(a, b)
  for (const family of FAMILIES) {
    const first: Record.ReadonlyRecord<string, unknown> | undefined = a[family]
    const second: Record.ReadonlyRecord<string, unknown> | undefined = b[family]
    const got: Record.ReadonlyRecord<string, unknown> | undefined = both[family]
    if ((got === undefined) !== (first === undefined && second === undefined)) {
      return `${family} is ${got === undefined ? "dropped" : "added"}`
    }
    if (!Array.every(Record.keys(got ?? {}), (name) => NAMES.includes(name))) return `${family} has a name neither gave`
    const off = Array.findFirst(NAMES, (name) => !Equal.equals(got?.[name], second?.[name] ?? first?.[name]))
    if (Option.isSome(off)) {
      return `${family}.${off.value} is not the second's def, or the first's where the second has none`
    }
  }
  return undefined
}

const ThreeDefsArbitrary = /*#__PURE__*/ Arbitrary.schema(ThreeDefs)

/**
 * `Scene.CombinerDefs` merges defs by name (spec 02 §3.5 item 6): of three defs drawn with a few names each, combining
 * is associative, `{}` changes nothing on either side, and of two each family is absent only when both leave it out
 * and holds exactly the names either gives, a name both give with the second's def.
 *
 * `combiner` is the combiner checked, `Scene.CombinerDefs` unless given.
 */
export const combinerDefsLaw = (
  options?: CheckOptions,
  combiner: Combiner.Combiner<Scene.Defs> = Scene.CombinerDefs
): Effect.Effect<void, LawError> =>
  check("combinerDefs", ThreeDefsArbitrary, [[{}, {}, {}]], ([a, b, c]) => {
    const { combine } = combiner
    if (!Equal.equals(combine(combine(a, b), c), combine(a, combine(b, c)))) return broken([a, b, c], "not associative")
    if (!Equal.equals(combine({}, a), a) || !Equal.equals(combine(a, {}), a)) return broken(a, "{} changes it")
    const wrong = miscombined(combine, a, b) ?? miscombined(combine, b, c)
    return wrong === undefined ? Effect.void : broken([a, b, c], wrong)
  }, options)
