/**
 * The morph laws (spec 03 §4): what `@effect-diagram/morph` promises of any blend, spring and curve, each checked over
 * cases drawn from a Schema.
 *
 * Blends: a mark blended with itself turned by any angle, a half turn too, keeps its area (`noCollapseLaw`); every
 * mark of the union fades in and out with the weights and never pops (`unionContinuityLaw`); two star-shaped
 * polygons morph through simple polygons only, whichever way round and from whichever corner each is written
 * (`noBowTieLaw`); and a guarded text stays at its contrast against the fill under it all the way
 * (`contrastNeverBelowLaw`).
 *
 * Springs and curves: stepping twice is stepping once by the sum (`stepSemigroupLaw`); a new target keeps the value
 * and the velocity exactly (`retargetC1Law`); and a sprung curve starts at its spring's velocity and lands on 1
 * (`curveStartVelocityLaw`).
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Curve from "@effect-diagram/morph/Curve"
import * as Morph from "@effect-diagram/morph/Morph"
import * as Spring from "@effect-diagram/morph/Spring"
import * as Transition from "@effect-diagram/morph/Transition"
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { approx, dist } from "../internal/testing/measure.ts"
import { linearOf } from "../internal/testing/oklab.ts"
import { broken, brokenIf, check } from "../internal/testing/run.ts"
import { finite, int } from "../internal/testing/schemas.ts"
import type { CheckOptions, LawError } from "./models.ts"

const four = <S extends Schema.Top>(s: S) => Schema.Tuple([s, s, s, s])
const six = <S extends Schema.Top>(s: S) => Schema.Tuple([s, s, s, s, s, s])
const twelve = <S extends Schema.Top>(s: S) => Schema.Tuple([s, s, s, s, s, s, s, s, s, s, s, s])

/** Equal to a billionth of their size. */
const close = (a: number, b: number): boolean => approx(a, b, 1e-9)

/** One scene of `marks`, 400 by 300. */
const sceneOf = (marks: ReadonlyArray<Scene.Mark>): Scene.Scene => ({ ...Scene.empty(400, 300), marks })

const markOf = (scene: Scene.Scene, id: string): Scene.Mark | undefined =>
  Array.findFirst(scene.marks, (m) => m.id === id).pipe(Option.getOrUndefined)

// ---------------------------------------------------------------------------------------------------------------
// noCollapse
// ---------------------------------------------------------------------------------------------------------------

/** A map that keeps its handedness (a turn, a scale on each axis and a shear), and up to two more turns of it. */
const Turned = /*#__PURE__*/ Schema.Struct({
  phi: /*#__PURE__*/ finite(-Math.PI, Math.PI),
  sx: /*#__PURE__*/ finite(0.25, 4),
  sy: /*#__PURE__*/ finite(0.25, 4),
  shear: /*#__PURE__*/ finite(-1, 1),
  turns: /*#__PURE__*/ Schema.Tuple([/*#__PURE__*/ finite(-Math.PI, Math.PI), /*#__PURE__*/ finite(-Math.PI, Math.PI)]),
  count: /*#__PURE__*/ int(1, 2),
  weights: /*#__PURE__*/ Schema.Tuple([
    /*#__PURE__*/ finite(0.01, 1),
    /*#__PURE__*/ finite(0.01, 1),
    /*#__PURE__*/ finite(0.01, 1)
  ])
})
type Turned = typeof Turned.Type

/** A half turn, the case a blend of each entry collapses to a point at its middle. */
const halfTurn: Turned = { phi: 0.3, sx: 2, sy: 0.5, shear: 0.4, turns: [Math.PI, 0], count: 1, weights: [0.5, 0.5, 1] }

const turn = (
  theta: number
): Scene.Matrix => [Math.cos(theta), Math.sin(theta), -Math.sin(theta), Math.cos(theta), 0, 0]

/**
 * No collapse: a mark drawn through a map, blended with itself drawn through that map turned by any angles (a half
 * turn too) at any weights, has the map's area: the blended map's determinant is the map's, to a billionth.
 */
export const noCollapseLaw = (options?: CheckOptions): Effect.Effect<void, LawError> =>
  check("noCollapse", Arbitrary.schema(Turned), [halfTurn], (c) => {
    const base = Geometry.times(turn(c.phi), [c.sx, 0, c.shear * c.sx, c.sy, 30, -20])
    const maps = [base, ...Array.map(Array.take(c.turns, c.count), (t) => Geometry.times(turn(t), base))]
    const weights = Array.take(c.weights, maps.length)
    const box: Scene.Mark = { _tag: "Rect", id: "box", role: "node", x: -20, y: -10, width: 40, height: 20 }
    const states = Array.map(maps, (transform) => sceneOf([{ ...box, transform }]))
    const blended = markOf(Morph.blend(states, weights), "box")?.transform
    const direct = Morph.blendTransforms(maps, weights)
    const want = Geometry.det(base)
    if (blended === undefined) return broken(c, "the blended box has no map")
    return close(Geometry.det(blended), want) && close(Geometry.det(direct), want)
      ? Effect.void
      : broken(c, `the area went from ${want} to ${Geometry.det(blended)} (blendTransforms: ${Geometry.det(direct)})`)
  }, options)

// ---------------------------------------------------------------------------------------------------------------
// unionContinuity
// ---------------------------------------------------------------------------------------------------------------

const IDS = ["a", "b", "c", "d", "e", "f"] as const

/** One state's marks: which of six ids it holds, where, and how opaque each is. */
const Held = /*#__PURE__*/ Schema.Struct({
  holds: /*#__PURE__*/ six(Schema.Boolean),
  x: /*#__PURE__*/ six(/*#__PURE__*/ finite(0, 300)),
  opacity: /*#__PURE__*/ six(/*#__PURE__*/ finite(0, 1))
})
type Held = typeof Held.Type

/** Two to four states, weights for them, and a nudge of each weight. */
const Union = /*#__PURE__*/ Schema.Struct({
  states: /*#__PURE__*/ Schema.Tuple([Held, Held, Held, Held]),
  count: /*#__PURE__*/ int(2, 4),
  weights: /*#__PURE__*/ four(/*#__PURE__*/ finite(0, 1)),
  nudge: /*#__PURE__*/ four(/*#__PURE__*/ finite(-0.01, 0.01))
})
type Union = typeof Union.Type

const held = (holds: ReadonlyArray<boolean>, opacity: number): Held => ({
  holds: [
    holds[0] ?? false,
    holds[1] ?? false,
    holds[2] ?? false,
    holds[3] ?? false,
    holds[4] ?? false,
    holds[5] ?? false
  ],
  x: [10, 60, 110, 160, 210, 260],
  opacity: [opacity, opacity, opacity, opacity, opacity, opacity]
})

/** A mark only one state holds, at no weight: it is there at no opacity, and fades in with the first nudge. */
const unionExample: Union = {
  states: [
    /*#__PURE__*/ held([true, true, false, false, false, false], 1),
    /*#__PURE__*/ held([false, true, true, false, false, false], 0.8),
    /*#__PURE__*/ held([false, false, true, true, false, false], 0.6),
    /*#__PURE__*/ held([true, false, false, false, true, true], 0.4)
  ],
  count: 3,
  weights: [0.5, 0.5, 0, 0],
  nudge: [0, -0.01, 0.01, 0]
}

const stateOf = (h: Held): Scene.Scene =>
  sceneOf(Array.flatMap(IDS, (id, i): ReadonlyArray<Scene.Mark> =>
    h.holds[i] === true
      ? [{
        _tag: "Rect",
        id,
        role: "node",
        x: h.x[i] ?? 0,
        y: 40,
        width: 30,
        height: 20,
        paint: { fill: "#3366cc", opacity: h.opacity[i] ?? 1 }
      }]
      : []))

/** Each id's opacity in a blend: none where the blend draws no mark of it. */
const opacities = (scene: Scene.Scene): ReadonlyMap<string, number> =>
  new Map(Array.map(scene.marks, (m) => [m.id, m.paint?.opacity ?? 1] as const))

/** Weights scaled to sum to one. */
const shares = (ws: ReadonlyArray<number>): ReadonlyArray<number> => {
  const sum = Number.sumAll(ws)
  return sum > 0 ? Array.map(ws, (w) => w / sum) : ws
}

/**
 * Union continuity: two to four states holding any of six marks, blended at weights and at the weights nudged by up to
 * 0.01 each, give every mark of the union an opacity no further apart than the weights moved (scaled to sum to one,
 * L1), a mark a blend leaves out counted at 0: nothing pops in or out. A mark no weighted state holds is at 0.
 */
export const unionContinuityLaw = (options?: CheckOptions): Effect.Effect<void, LawError> =>
  check("unionContinuity", Arbitrary.schema(Union), [unionExample], (u) => {
    const states = Array.map(Array.take(u.states, u.count), stateOf)
    const one = Array.take(u.weights, u.count)
    const two = Array.map(one, (w, i) => Math.max(0, w + (u.nudge[i] ?? 0)))
    if (Number.sumAll(one) <= 0.05 || Number.sumAll(two) <= 0.05) return Effect.void
    const moved = Number.sumAll(Array.map(Array.zip(shares(one), shares(two)), ([p, q]) => Math.abs(p - q)))
    const a = opacities(Morph.blend(states, one))
    const b = opacities(Morph.blend(states, two))
    // Each asks for what must hold, so an opacity that is no number breaks the law too.
    const jump = Array.findFirst(IDS, (id) => !(Math.abs((a.get(id) ?? 0) - (b.get(id) ?? 0)) <= moved + 1e-9))
    if (Option.isSome(jump)) {
      const id = jump.value
      return broken(u, `${id} went from opacity ${a.get(id) ?? 0} to ${b.get(id) ?? 0} for weights ${moved} apart`)
    }
    const unheld = Array.findFirst(
      IDS,
      (id, i) =>
        !Array.some(Array.take(u.states, u.count), (h, k) => h.holds[i] === true && (one[k] ?? 0) > 0) &&
        !((a.get(id) ?? 0) <= 1e-9)
    )
    return Option.match(unheld, {
      onNone: () => Effect.void,
      onSome: (id) => broken(u, `${id} is drawn at opacity ${a.get(id)} though no weighted state holds it`)
    })
  }, options)

// ---------------------------------------------------------------------------------------------------------------
// noBowTie
// ---------------------------------------------------------------------------------------------------------------

const radii = /*#__PURE__*/ twelve(/*#__PURE__*/ finite(0.8, 1))
const jitter = /*#__PURE__*/ twelve(/*#__PURE__*/ finite(-0.3, 0.3))

/** A star-shaped polygon about its centre: 3 to 12 corners, each at 0.8 to 1 of the radius, in order round it. */
const Star = /*#__PURE__*/ Schema.Struct({
  corners: /*#__PURE__*/ int(3, 12),
  radii,
  jitter,
  start: /*#__PURE__*/ finite(0, 2 * Math.PI),
  shift: /*#__PURE__*/ int(0, 11),
  reversed: Schema.Boolean
})
type Star = typeof Star.Type

/** Two stars of radius 40 to 120 about centres up to 40 px apart. */
const Stars = /*#__PURE__*/ Schema.Struct({
  a: Star,
  b: Star,
  radius: /*#__PURE__*/ finite(40, 120),
  dx: /*#__PURE__*/ finite(-40, 40),
  dy: /*#__PURE__*/ finite(-40, 40)
})
type Stars = typeof Stars.Type

const plainStar = (corners: number, reversed: boolean, shift: number): Star => ({
  corners,
  radii: [1, 0.8, 1, 0.8, 1, 0.8, 1, 0.8, 1, 0.8, 1, 0.8],
  jitter: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  start: 0.2,
  shift,
  reversed
})

/** A triangle into a twelve-cornered star written the other way round from another corner. */
const starsExample: Stars = {
  a: /*#__PURE__*/ plainStar(3, false, 0),
  b: /*#__PURE__*/ plainStar(12, true, 5),
  radius: 80,
  dx: 10,
  dy: -5
}

/** The star's corners, in the order it is written: from its `shift`th corner, backward when `reversed`. */
const cornersOf = (s: Star, radius: number, cx: number, cy: number): ReadonlyArray<Scene.Point> => {
  const n = s.corners
  const round = Array.map(Array.range(0, n - 1), (i) => {
    const angle = s.start + ((i + (s.jitter[i] ?? 0)) * 2 * Math.PI) / n
    const r = radius * (s.radii[i] ?? 1)
    return { x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) }
  })
  const k = s.shift % n
  const turned = [...Array.drop(round, k), ...Array.take(round, k)]
  return s.reversed ? Array.reverse(turned) : turned
}

const starMark = (points: ReadonlyArray<Scene.Point>): Scene.Mark => ({
  _tag: "Path",
  id: "star",
  role: "node",
  outline: Scene.polyline(points, { closed: true }),
  paint: { fill: "#cc6633" }
})

/** A contour's corners: its start and each segment's end, the closing point dropped. */
const cornersOfContour = (c: Scene.Contour): ReadonlyArray<Scene.Point> => {
  const p = c.points
  const all = Array.map(
    Array.range(0, Math.floor((p.length - 2) / 6)),
    (k) => ({ x: p[6 * k] ?? 0, y: p[6 * k + 1] ?? 0 })
  )
  const first = all[0]
  const last = all[all.length - 1]
  return all.length > 1 && first !== undefined && last !== undefined &&
      dist(first, last) < 1e-9
    ? Array.dropRight(all, 1)
    : all
}

const orient = (a: Scene.Point, b: Scene.Point, c: Scene.Point): number =>
  (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)

/** Whether two segments cross, each strictly through the other. */
const cross = (a: Scene.Point, b: Scene.Point, c: Scene.Point, d: Scene.Point): boolean => {
  const eps = 1e-9 * (1 + Math.abs(a.x) + Math.abs(a.y) + Math.abs(c.x) + Math.abs(c.y)) ** 2
  const o1 = orient(a, b, c)
  const o2 = orient(a, b, d)
  const o3 = orient(c, d, a)
  const o4 = orient(c, d, b)
  return ((o1 > eps && o2 < -eps) || (o1 < -eps && o2 > eps)) && ((o3 > eps && o4 < -eps) || (o3 < -eps && o4 > eps))
}

/** Two edges of a closed polygon that cross, when there are any: the polygon is not simple. */
const selfCrossing = (ps: ReadonlyArray<Scene.Point>): Option.Option<readonly [number, number]> => {
  const n = ps.length
  // Every pair of edges that share no corner, the first that crosses.
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue
      const a = ps[i]
      const b = ps[(i + 1) % n]
      const c = ps[j]
      const d = ps[(j + 1) % n]
      if (a !== undefined && b !== undefined && c !== undefined && d !== undefined && cross(a, b, c, d)) {
        return Option.some([i, j] as const)
      }
    }
  }
  return Option.none()
}

const SAMPLES = 64

/**
 * No bow tie: two star-shaped polygons (3 to 12 corners each at 0.8 to 1 of a radius, either written backward and
 * from any corner, about centres up to 40 px apart) morph through simple polygons only: at 64 shares of the way from
 * 0 to 1, no two edges of the morph cross.
 */
export const noBowTieLaw = (options?: CheckOptions): Effect.Effect<void, LawError> =>
  check("noBowTie", Arbitrary.schema(Stars), [starsExample], (s) => {
    const from = sceneOf([starMark(cornersOf(s.a, s.radius, 200, 150))])
    const to = sceneOf([starMark(cornersOf(s.b, s.radius, 200 + s.dx, 150 + s.dy))])
    const bad = Array.findFirst(Array.range(0, SAMPLES - 1), (k) => {
      const m = markOf(Morph.between(from, to, k / (SAMPLES - 1)), "star")
      if (m === undefined || !Scene.isPath(m)) return true
      return Array.some(m.outline.contours, (c) => Option.isSome(selfCrossing(cornersOfContour(c))))
    })
    return Option.match(bad, {
      onNone: () => Effect.void,
      onSome: (k) => broken(s, `the morph crosses itself ${k} of ${SAMPLES - 1} of the way`)
    })
  }, options)

// ---------------------------------------------------------------------------------------------------------------
// contrastNeverBelow
// ---------------------------------------------------------------------------------------------------------------

const byte = /*#__PURE__*/ int(0, 255)
const Rgb = /*#__PURE__*/ Schema.Tuple([byte, byte, byte])
type Rgb = typeof Rgb.Type

/** Two states of a text on a card, each its own colours and the text's opacity (in hundredths, 50 to 100). */
const Card = /*#__PURE__*/ Schema.Struct({ card: Rgb, text: Rgb, opacity: /*#__PURE__*/ int(50, 100) })
/** The two states, their colours written out or each named by a palette token of the state's own (`tokened`). */
const Cards = /*#__PURE__*/ Schema.Struct({ from: Card, to: Card, tokened: Schema.Boolean })
type Cards = typeof Cards.Type

/** Black text on white into white text on black, as tokens: the grey between is where a plain blend reads worst. */
const cardsExample: Cards = {
  from: { card: [255, 255, 255], text: [0, 0, 0], opacity: 100 },
  to: { card: [0, 0, 0], text: [255, 255, 255], opacity: 100 },
  tokened: true
}

const MIN = 4.5
/** How far under its floor a text may read: a colour's step of a byte, where the guard's search stops. */
const SLACK = 0.01

const hex = ([r, g, b]: Rgb): string =>
  `#${Array.join(Array.map([r, g, b], (n) => String.padStart(n.toString(16), 2, "0")), "")}`

/** WCAG 2's relative luminance of an sRGB colour in bytes, worked here apart from `Color` (by the oracle's transfer). */
const luminanceOf = (rgb: ReadonlyArray<number>): number => {
  const lin = (v: number) => linearOf(v / 255)
  const r = lin(rgb[0] ?? 0)
  const g = lin(rgb[1] ?? 0)
  const b = lin(rgb[2] ?? 0)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** The WCAG 2 contrast of `text` at `opacity` laid over `card` (in sRGB bytes, as a browser composites) against it. */
const contrastOf = (text: ReadonlyArray<number>, card: ReadonlyArray<number>, opacity: number): number => {
  const a = Number.clamp(opacity, { minimum: 0, maximum: 1 })
  // A browser composites into 8 bits a channel.
  const drawn = Array.map(card, (c, k) => Math.round((text[k] ?? 0) * a + c * (1 - a)))
  const x = luminanceOf(drawn)
  const y = luminanceOf(card)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/** A `#rrggbb` colour's bytes. */
const bytesOf = (c: string): ReadonlyArray<number> | undefined => {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c)
  return m === null ? undefined : Array.map([m[1], m[2], m[3]], (h) => globalThis.Number.parseInt(h ?? "", 16))
}

/** The text's colour, or black or white (whichever reads better) when it stands under `MIN` on its card. */
const legibleOn = (card: Rgb, text: Rgb): Rgb =>
  contrastOf(text, card, 1) >= MIN
    ? text
    : contrastOf([0, 0, 0], card, 1) >= contrastOf([255, 255, 255], card, 1)
    ? [0, 0, 0]
    : [255, 255, 255]

const cardScene = (c: typeof Card.Type, tokened: boolean): Scene.Scene => {
  const card = hex(c.card)
  const text = hex(legibleOn(c.card, c.text))
  const scene = sceneOf([
    {
      _tag: "Rect",
      id: "card",
      role: "node",
      x: 100,
      y: 100,
      width: 200,
      height: 80,
      paint: { fill: tokened ? "paper" : card }
    },
    {
      _tag: "Text",
      id: "label",
      role: "label",
      x: 200,
      y: 145,
      lines: ["Hello"],
      widths: [40],
      font: { family: "sans-serif", size: 14 },
      anchor: "middle",
      paint: { fill: tokened ? "ink" : text, opacity: c.opacity / 100 }
    }
  ])
  return tokened ? { ...scene, palette: { paper: { light: card }, ink: { light: text } } } : scene
}

/**
 * The text's contrast on its card in a scene, at its opacity, read through the scene's palette, and the most black or
 * white text at that opacity would read there: none when either is unread, or the opacity is no number.
 */
const contrastIn = (scene: Scene.Scene): Option.Option<readonly [shown: number, best: number]> => {
  const read = (fill: string | undefined) =>
    fill === undefined ? undefined : bytesOf(Record.has(scene.palette, fill) ? scene.palette[fill]?.light ?? "" : fill)
  const card = markOf(scene, "card")
  const label = markOf(scene, "label")
  const back = read(card?.paint?.fill)
  const ink = read(label?.paint?.fill)
  const op = label?.paint?.opacity ?? 1
  return back === undefined || ink === undefined || !globalThis.Number.isFinite(op)
    ? Option.none()
    : Option.some([
      contrastOf(ink, back, op),
      Math.max(contrastOf([0, 0, 0], back, op), contrastOf([255, 255, 255], back, op))
    ])
}

/**
 * Contrast never below: a text on a card, each state's colours its own (the text at a WCAG contrast of at least 4.5
 * on its card in both, before its opacity), written out or as palette tokens and drawn at an opacity of 0.5 to 1,
 * blended with `contrast: { min: 4.5, policy: "hold" }` by `Morph.between` and (written out) by a `Transition`, stands
 * on the card, composited at its opacity and read by WCAG 2's maths worked here, at the floor or over it at 64 shares
 * of the way from 0 to 1: 4.5, or the lower end's own contrast when that is under it; or, where a text that faint can
 * reach no floor so high on the card under it, at the most black or white would read there. A frame with no text on a
 * card, or either with no colour to read, breaks the law too: nothing can be said of it.
 */
export const contrastNeverBelowLaw = (options?: CheckOptions): Effect.Effect<void, LawError> =>
  check("contrastNeverBelow", Arbitrary.schema(Cards), [cardsExample], (c) => {
    const from = cardScene(c.from, c.tokened)
    const to = cardScene(c.to, c.tokened)
    const contrast = { min: MIN, policy: "hold" } as const
    const tr = Transition.between(from, to, { duration: 1000, contrast, curve: "linear" })
    const floor = Array.reduce(
      Array.getSomes([contrastIn(from), contrastIn(to)]),
      MIN,
      (low, [shown]) => Math.min(low, shown)
    )
    /** Why a scene on the way breaks the law: its text stands under the floor, or nothing of it can be read. */
    const wrong = (name: string, scene: Scene.Scene): Option.Option<string> =>
      Option.match(contrastIn(scene), {
        onNone: () => Option.some(`the ${name} shows no text on a card in colours to read`),
        onSome: ([shown, best]) =>
          shown < Math.min(floor, best) - SLACK
            ? Option.some(
              `the ${name}'s text stands at ${shown.toFixed(4)} of at most ${best.toFixed(4)}, under ${floor}`
            )
            : Option.none()
      })
    const why = Array.findFirst(Array.range(0, SAMPLES - 1), (k) => {
      const t = k / (SAMPLES - 1)
      return Option.map(
        Option.orElse(
          wrong("blend", Morph.between(from, to, t, { contrast })),
          // A transition draws a token changed as two copies fading, card and text (spec 03, open): only written colours.
          () => c.tokened ? Option.none() : wrong("transition", tr.sample(t * 1000))
        ),
        (said) => `${k} of ${SAMPLES - 1} of the way ${said}`
      )
    })
    return brokenIf(c, why)
  }, options)

// ---------------------------------------------------------------------------------------------------------------
// stepSemigroup, retargetC1
// ---------------------------------------------------------------------------------------------------------------

const coords = /*#__PURE__*/ Schema.Tuple([
  /*#__PURE__*/ finite(-1000, 1000),
  /*#__PURE__*/ finite(-1000, 1000),
  /*#__PURE__*/ finite(-1000, 1000)
])
const speeds = /*#__PURE__*/ Schema.Tuple([
  /*#__PURE__*/ finite(-5000, 5000),
  /*#__PURE__*/ finite(-5000, 5000),
  /*#__PURE__*/ finite(-5000, 5000)
])

/** A channel of one to three dimensions, a spring, two steps and a new target. */
const Sprung = /*#__PURE__*/ Schema.Struct({
  dims: /*#__PURE__*/ int(1, 3),
  value: coords,
  velocity: speeds,
  target: coords,
  next: coords,
  frequency: /*#__PURE__*/ finite(0.2, 10),
  damping: /*#__PURE__*/ finite(0.05, 3),
  a: /*#__PURE__*/ finite(0, 2000),
  b: /*#__PURE__*/ finite(0, 2000)
})
type Sprung = typeof Sprung.Type

const sprungExample: Sprung = {
  dims: 2,
  value: [0, 100, 0],
  velocity: [800, -300, 0],
  target: [300, 0, 0],
  next: [-50, 40, 0],
  frequency: 2,
  damping: 1,
  a: 137,
  b: 411
}

const channelOf = (s: Sprung): Spring.Channel =>
  Spring.channel({
    key: "law",
    unit: "px",
    config: { frequency: s.frequency, damping: s.damping },
    value: Array.take(s.value, s.dims),
    velocity: Array.take(s.velocity, s.dims),
    target: Array.take(s.target, s.dims)
  })

/** How far two channels' values and velocities are apart, as a share of the larger: 0 for the same. */
const apart = (p: Spring.Channel, q: Spring.Channel, scale: number): number =>
  Math.max(
    ...Array.map(Array.zip(p.value, q.value), ([x, y]) => Math.abs(x - y) / scale),
    ...Array.map(Array.zip(p.velocity, q.velocity), ([x, y]) =>
      Math.abs(x - y) / (scale * (1 + p.config.frequency * 2 * Math.PI)))
  )

const numbers = (ns: ReadonlyArray<number>): string => Array.join(Array.map(ns, (n) => `${n}`), ", ")

/** Where a channel is and how fast it moves. */
const shownChannel = (c: Spring.Channel): string => `at (${numbers(c.value)}) moving (${numbers(c.velocity)})`

const scaleOf = (s: Sprung): number =>
  1 + Math.max(...Array.map([...s.value, ...s.target], Math.abs), ...Array.map(s.velocity, (v) => Math.abs(v) / 10))

/**
 * Steps make a semigroup: a channel of one to three dimensions on any spring (0.2 to 10 Hz, damping 0.05 to 3),
 * stepped `a` ms and then `b`, is where and as fast as stepped `a + b` ms at once, to a billionth of its size: a
 * spring that never snaps can be stepped at any frame rate.
 */
export const stepSemigroupLaw = (options?: CheckOptions): Effect.Effect<void, LawError> =>
  check("stepSemigroup", Arbitrary.schema(Sprung), [sprungExample], (s) => {
    const c = channelOf(s)
    const twice = Spring.step(Spring.step(c, s.a), s.b)
    const once = Spring.step(c, s.a + s.b)
    const off = apart(twice, once, scaleOf(s))
    return off <= 1e-9
      ? Effect.void
      : broken(
        s,
        `stepped twice it is ${shownChannel(twice)}, once ${shownChannel(once)}`
      )
  }, options)

/** The slope at 0 of `f`, by the five-point one-sided rule: exact for a quartic, to `h⁴` beyond. */
const slopeAt0 = (f: (x: number) => number, h: number): number =>
  (-25 * f(0) + 48 * f(h) - 36 * f(2 * h) + 16 * f(3 * h) - 3 * f(4 * h)) / (12 * h)

/** The step the slopes are read over, in ms. */
const SLOPE_MS = 0.01

/**
 * The path's velocity per second at a retarget, each side read from the path itself: after it, the right derivative
 * of the retargeted channel stepped on; before it, the left derivative of the channel stepped up to it (where it has
 * flown too short a time to read back over, its old path's own slope there, which is one smooth curve).
 */
const slopesAt = (s: Sprung, turned: Spring.Channel) => {
  const start = channelOf(s)
  const back = s.a >= 4 * SLOPE_MS
  return Array.map(Array.range(0, s.dims - 1), (k) => {
    const after = slopeAt0((x) => Spring.step(turned, x).value[k] ?? 0, SLOPE_MS) * 1000
    const before = back
      ? -slopeAt0((x) => Spring.step(start, s.a - x).value[k] ?? 0, SLOPE_MS) * 1000
      : slopeAt0((x) => Spring.step(start, s.a + x).value[k] ?? 0, SLOPE_MS) * 1000
    return [before, after] as const
  })
}

/**
 * Retarget is C¹: a channel stepped any time and given a new target keeps its value exactly, and its path's velocity
 * read right after the retarget (the right derivative of the retargeted channel stepped on, by the five-point rule)
 * is the velocity read right before it (the left derivative of the path that led there), to a millionth of its size:
 * the pull changes, the motion does not jump.
 */
export const retargetC1Law = (options?: CheckOptions): Effect.Effect<void, LawError> =>
  check("retargetC1", Arbitrary.schema(Sprung), [sprungExample], (s) => {
    const moving = Spring.step(channelOf(s), s.a)
    const turned = Spring.retarget(moving, Array.take(s.next, s.dims))
    if (!Array.every(Array.zip(moving.value, turned.value), ([x, y]) => x === y)) {
      return broken(s, `retarget moved it from ${shownChannel(moving)} to ${shownChannel(turned)}`)
    }
    const tolerance = 1e-6 * scaleOf(s) * (1 + s.frequency * 2 * Math.PI)
    const jump = Array.findFirst(slopesAt(s, turned), ([before, after]) => !(Math.abs(after - before) <= tolerance))
    return Option.match(jump, {
      onNone: () => Effect.void,
      onSome: ([before, after]) =>
        broken(s, `its path moves at ${before} per second before the retarget and ${after} after`)
    })
  }, options)

// ---------------------------------------------------------------------------------------------------------------
// curveStartVelocity
// ---------------------------------------------------------------------------------------------------------------

/** A spring curve over a motion of 200 to 800 ms. */
const Start = /*#__PURE__*/ Schema.Struct({
  frequency: /*#__PURE__*/ finite(0.5, 4),
  damping: /*#__PURE__*/ finite(0.2, 1.2),
  velocity: /*#__PURE__*/ finite(-10, 10),
  durationMs: /*#__PURE__*/ finite(200, 800)
})
type Start = typeof Start.Type

const startExample: Start = { frequency: 2, damping: 0.6, velocity: 4, durationMs: 400 }

/**
 * A sprung curve starts at its spring's velocity and lands on 1: over a motion of `T` s, `y'(0)` is `T · v0` to within
 * 1e-9, and `y(1)` is exactly 1.
 */
export const curveStartVelocityLaw = (options?: CheckOptions): Effect.Effect<void, LawError> =>
  check("curveStartVelocity", Arbitrary.schema(Start), [startExample], (s) => {
    const curve = Curve.spring({ frequency: s.frequency, damping: s.damping, velocity: s.velocity })
    const y = (x: number) => curve.sample(x, s.durationMs)
    const slope = slopeAt0(y, 2e-5)
    const want = (s.durationMs / 1000) * s.velocity
    if (y(1) !== 1) return broken(s, `it lands on ${y(1)}, not 1`)
    return Math.abs(slope - want) < 1e-9 ? Effect.void : broken(s, `it starts at a slope of ${slope}, not ${want}`)
  }, options)
