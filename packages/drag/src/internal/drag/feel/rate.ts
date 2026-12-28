/**
 * The rate a continuous drag's frames are held to (spec 04 §4.1 items 3 and 5): how much each mark of the listed
 * renders changes per screen px of the pointer, at most, any two of them over the distance between their anchors. A
 * mark moves by its box's move and, between two listed renders, by the move of any point of its outline where both draw
 * it of the same contours and points (a box's edge is its outermost point and moves no faster than its fastest point,
 * but a join moving each point straight may move it unevenly, and two renders keep a box it changes between them). It
 * fades by its opacity's change, a whole fade counted as the scene's diagonal. A mark two listed renders draw so that no
 * blend mixes the two (a text in other words or another face, another dash, head, effect, gradient, clip or picture) is
 * cross-faded from one to the other, a whole fade of it shown. A frame outruns the rate where some mark moves more than
 * twice what the listed renders move over the pointer's move, and half a px, or fades more than twice what they move or
 * fade: a fade explains no move, and a cross-fade explains the fade of a mark cross-faded, or of a text, alone. Two
 * listed renders whose anchors lie under a px apart give no rate: the pointer cannot tell them apart (`Twins`), and a
 * step that passes both may change each mark as much as they change it, besides. The rate is read at the press and,
 * where a frame outruns that, where the frame's state is (`marksAt`), and the larger holds. `jitter` reads it a mark at
 * a time where tremor rests (item 11, `marksNear`): tremor may move a mark 4 px times the larger of 1 and its own rate
 * (`outrunEach`). Plain, apart from the renders `marksAt` draws.
 */
import * as Morph from "@effect-diagram/morph/Morph"
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { memoize } from "effect/Function"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as String from "effect/String"
import type * as Drag from "../../../Drag.ts"
import { type Ctx, heldAt, listedFrom } from "./context.ts"
import type { Seen } from "./drive.ts"
import { type Shown, shownFrom, type Starts } from "./epochs.ts"
import { screenAnchors } from "./look.ts"
import { toSegment } from "./paths.ts"
import { type Changed, changeOf, drawnOf, hyp, idsOf, type Point, toScreen } from "./space.ts"

/** How much a mark changes from one drawing to another, in screen px; or per screen px of the pointer, as a rate. */
export interface Change {
  /** Its move, by its box or, between two listed renders, by any point of its outline. */
  readonly move: number
  /** Its fade, a whole fade counted as the scene's diagonal. */
  readonly fade: number
  /** What it shows in either where a blend of the two cross-fades it, a whole fade counted the same. */
  readonly crossed: number
}

/** Each mark's change, by its id. */
export type Changes = ReadonlyMap<string, Change>

const STILL: Change = { move: 0, fade: 0, crossed: 0 }
const NONE: Changes = /*#__PURE__*/ new Map()

/** Two changes as one: the larger of each. */
const larger = (a: Change, b: Change): Change => ({
  move: Math.max(a.move, b.move),
  fade: Math.max(a.fade, b.fade),
  crossed: Math.max(a.crossed, b.crossed)
})

/** The most any mark changes. */
const mostOf = (changes: Changes): Change => Array.reduce([...changes.values()], STILL, larger)

/** Each mark's change in either, the larger where both have it. */
const either = (a: Changes, b: Changes): Changes => {
  const out = new Map(a)
  for (const [id, change] of b) out.set(id, larger(out.get(id) ?? STILL, change))
  return out
}

/** A scene's texts, by id (once a scene: scenes are immutable). */
const textsOf = /*#__PURE__*/ memoize((scene: Scene.Scene): ReadonlyMap<string, Scene.Text> =>
  new Map(Array.map(Array.filter(scene.marks, Scene.isText), (m) => [m.id, m]))
)

/** Each mark's outline by its id: each contour's points, flat (`x0, y0, …`). */
type Outlines = ReadonlyMap<string, ReadonlyArray<ReadonlyArray<number>>>

/** Each mark's outline as drawn: its points through the mark's whole map (once a scene). */
const outlinesOf = /*#__PURE__*/ memoize((scene: Scene.Scene): Outlines =>
  new Map(Array.map(scene.marks, (mark) => {
    const map = Scene.worldTransform(scene, mark)
    return [mark.id, Array.map(Scene.outline(mark).contours, (c) => Geometry.mapFlat(map, c.points))]
  }))
)

/** A listed render as a rate is read off it: where the pointer finds it on the screen, and its scene. */
interface Listing {
  readonly at: Point
  readonly scene: Scene.Scene
  /** Its scene with those marks alone that a blend of all it is listed with draws twice. */
  readonly crossing: Scene.Scene
}

/** What `Morph.blend` adds to a mark's id to name a copy of it. */
const COPY = /~\d+$/

/** Which marks a blend of some scenes draws twice, by id: each copy in it is one's, under a name none of them has. */
const twiceIn = (scenes: ReadonlyArray<Scene.Scene>): ReadonlySet<string> => {
  const own = new Set(Array.flatMap(scenes, ({ marks }) => Array.map(marks, ({ id }) => id)))
  if (own.size === 0) return own
  const blended = Morph.blend(scenes, Array.map(scenes, () => 1), { match: "id" })
  return new Set(Array.flatMap(blended.marks, ({ id }) => (own.has(id) ? [] : [String.replace(id, COPY, "")])))
}

/** Listings of some renders. All are blended once, whole, so that each two are blended in the marks that cross alone. */
const listingsOf = (drawn: ReadonlyArray<Omit<Listing, "crossing">>): ReadonlyArray<Listing> => {
  const twice = twiceIn(Array.map(drawn, ({ scene }) => scene))
  return Array.map(drawn, ({ at, scene }) => ({
    at,
    scene,
    crossing: { ...scene, marks: Array.filter(scene.marks, ({ id }) => twice.has(id)) }
  }))
}

/**
 * The most any point of mark `id` moves from one listing to the other, along either axis (as a box's edges move): 0
 * where the two are not made alike, of other contours or other numbers of points.
 */
const pointsMoved = (a: Listing, b: Listing, id: string): number => {
  const p = outlinesOf(a.scene).get(id) ?? []
  const q = outlinesOf(b.scene).get(id) ?? []
  if (p.length !== q.length || Array.some(p, (c, k) => c.length !== q[k]?.length)) return 0
  return Math.max(0, ...Array.flatMap(p, (c, k) => Array.map(c, (v, i) => Math.abs(v - (q[k]?.[i] ?? 0)))))
}

/** How much each mark two listings draw changes from one to the other, `per` px. */
const changesBetween = <S, A, R, E>(ctx: Ctx<S, A, R, E>, a: Listing, b: Listing, per = 1): Changes => {
  const twice = twiceIn([a.crossing, b.crossing])
  return new Map(Array.map(idsOf(a.scene, b.scene), (id) => {
    const p = drawnOf(a.scene).get(id)
    const q = drawnOf(b.scene).get(id)
    const { fade, move } = changeOf(ctx, p, q)
    const crossed = twice.has(id) ? Math.max(p?.opacity ?? 0, q?.opacity ?? 0) * ctx.diag : 0
    return [
      id,
      { move: Math.max(move, pointsMoved(a, b, id) * ctx.zoom) / per, fade: fade / per, crossed: crossed / per }
    ]
  }))
}

/** What a mark of a frame changes: a copy a blend made (`id~1`), which no listed render draws, what its mark does. */
const changeIn = (changes: Changes, id: string): Change => {
  const own = changes.get(id)
  const of = String.replace(id, COPY, "")
  return own ?? (of === id ? STILL : changeIn(changes, of))
}

/** Every two of some listings, each two once, with how far apart their anchors lie. */
const pairsOf = (states: ReadonlyArray<Listing>): ReadonlyArray<readonly [Listing, Listing, number]> =>
  Array.flatMap(states, (a, i) => Array.map(states.slice(i + 1), (b) => [a, b, hyp(a.at, b.at)] as const))

/** What each mark changes per screen px of the pointer among some listed renders, at most: over every two a px apart. */
const marksAmong = <S, A, R, E>(ctx: Ctx<S, A, R, E>, states: ReadonlyArray<Listing>): Changes =>
  Array.reduce(pairsOf(states), NONE, (most, [a, b, d]) => d < 1 ? most : either(most, changesBetween(ctx, a, b, d)))

/**
 * Two listed renders whose anchors lie under a px apart, which the pointer cannot tell apart and no rate is read off: a
 * blend's weights between them swing as steeply as they lie close, so a step past them may show what one draws, and
 * the next the other. Where the pointer finds each, and how much each mark changes from one to the other.
 */
export interface Twins {
  readonly at: readonly [Point, Point]
  readonly changes: Changes
}

/** What the listed renders allow a frame: what each mark changes per px of the pointer, and their twins. */
export interface Leeway {
  readonly marks: Changes
  readonly twins: ReadonlyArray<Twins>
}

const leewaysOf = /*#__PURE__*/ memoize((_listed: object) => new Map<string, Leeway>())

/** What the listed states allow a frame, read once for each press at each zoom. No marks with none a px apart. */
export const leewayOf = <S, A, R, E>(ctx: Ctx<S, A, R, E>): Leeway => {
  const known = leewaysOf(ctx.listed)
  const key = `${ctx.zoom}:${ctx.diag}`
  const had = known.get(key)
  if (had !== undefined) return had
  const listings = listingsOf(Array.map(screenAnchors(ctx), (a) => ({ at: a.at, scene: a.listed.scene })))
  const twins = Array.map(
    Array.filter(pairsOf(listings), ([, , d]) => d < 1),
    ([a, b]): Twins => ({ at: [a.at, b.at], changes: changesBetween(ctx, a, b) })
  )
  const leeway = { marks: marksAmong(ctx, listings), twins }
  known.set(key, leeway)
  return leeway
}

/** Whether a leeway gives a rate to hold a frame to: two of its listed renders lie a px or more apart. */
export const isRated = (leeway: Leeway): boolean => leeway.marks.size > 0

/** A mark's change from one frame to another, and what it is allowed. */
export interface Outrun extends Changed {
  readonly allowed: number
}

/**
 * The mark that most outruns what `allows` gives it from one frame to another, its move or its fade; where none does,
 * the one nearest to.
 */
const furthest = <S, A, R, E>(
  ctx: Ctx<S, A, R, E>,
  a: Scene.Scene,
  b: Scene.Scene,
  allows: (id: string, isText: boolean) => readonly [move: number, fade: number]
): Outrun => {
  let worst: Outrun = { id: "", change: 0, allowed: allows("", false)[0] }
  for (const id of a === b ? [] : idsOf(a, b)) {
    const { fade, move } = changeOf(ctx, drawnOf(a).get(id), drawnOf(b).get(id))
    const [moved, faded] = allows(id, textsOf(a).has(id) || textsOf(b).has(id))
    if (move - moved > worst.change - worst.allowed) worst = { id, change: move, allowed: moved }
    if (fade - faded > worst.change - worst.allowed) worst = { id, change: fade, allowed: faded }
  }
  return worst
}

/** What a rate allows a mark's fade: what the listed renders move or fade, and what a cross-fade shows if it `crosses`. */
const fades = (rate: Change, crosses: boolean): number => Math.max(rate.move, rate.fade, crosses ? rate.crossed : 0)

/**
 * The mark that most outruns its own rate under tremor from one frame to another (`jitter`): its move, and its fade,
 * against `reach` px times the larger of 1 and what the listed renders change it a px.
 */
export const outrunEach = <S, A, R, E>(
  ctx: Ctx<S, A, R, E>,
  a: Scene.Scene,
  b: Scene.Scene,
  rates: Changes,
  reach: number
): Outrun =>
  furthest(ctx, a, b, (id) => {
    const rate = changeIn(rates, id)
    return [reach * Math.max(1, rate.move), reach * Math.max(1, fades(rate, true))]
  })

// ── Where the state is ────────────────────────────────────────────────────────

/**
 * The listed renders where a drag shows a state: its held part pressed again there, where the pointer finds it in the
 * state's render (where the grab sits on it, and the press's offset), and each state its spec reaches from there,
 * drawn by the target from that render and found where the pointer finds it; the state itself first, found where it is
 * pressed. None where its render does not draw the part.
 */
const listingsAt = <S, A, R, E>(ctx: Ctx<S, A, R, E>, at: Shown<S>): Effect.Effect<ReadonlyArray<Listing>, never, R> =>
  Effect.gen(function*() {
    const press = heldAt(ctx, at.scene, at.part)
    if (Option.isNone(press)) return []
    const spec = ctx.target.specAt(at.state, at.scene, at.part, press.value)
    const reached = yield* listedFrom(ctx, spec, at)
    return listingsOf(Array.getSomes(Array.map(
      [{ anchor: press, scene: at.scene }, ...reached],
      ({ anchor, scene }) => Option.map(anchor, (p) => ({ at: toScreen(ctx.zoom, p), scene }))
    )))
  })

/**
 * What each mark changes per screen px of the pointer where a preview's state is, drawn from its epoch's start: read
 * off the listed renders its spec reaches from there, or, where fewer than two of those lie a px apart (one past where
 * the held part goes edge-on, say, which the pointer cannot find), with the state itself among them. None where it
 * shows no state, or one that cannot be drawn from there.
 */
const marksAt = <S, A, R, E>(
  ctx: Ctx<S, A, R, E>,
  starts: Starts<S, A>,
  p: Drag.Preview<A>
): Effect.Effect<Changes, never, R> =>
  Effect.gen(function*() {
    const start = starts.get(p.epoch)
    if (start === undefined || Result.isFailure(start) || Option.isNone(p.shown)) return NONE
    const at = yield* shownFrom(ctx, start.success, p.shown.value)
    if (Result.isFailure(at)) return NONE
    const listings = yield* listingsAt(ctx, at.success)
    const reached = marksAmong(ctx, Array.drop(listings, 1))
    return reached.size > 0 ? reached : marksAmong(ctx, listings)
  })

/** `marksAt`, and each mark's among the listed renders at the press, the larger of each. */
export const marksNear = <S, A, R, E>(ctx: Ctx<S, A, R, E>, starts: Starts<S, A>, p: Drag.Preview<A>) =>
  Effect.map(marksAt(ctx, starts, p), (there) => either(leewayOf(ctx).marks, there))

/** What each mark changes per screen px where a seen preview's state is, or none. */
export type Near<A, R> = (s: Seen<A>) => Effect.Effect<Changes, never, R>

/** `marksAt`, read once a preview. */
export const ratesNear = <S, A, R, E>(ctx: Ctx<S, A, R, E>, starts: Starts<S, A>): Near<A, R> => {
  const known = new Map<Seen<A>, Changes>()
  return (s) =>
    Effect.gen(function*() {
      const marks = known.get(s) ?? (yield* marksAt(ctx, starts, s.preview))
      known.set(s, marks)
      return marks
    })
}

/**
 * The mark that most outruns the rate from one seen frame to the next, the pointer moving `d` px between them, against
 * twice the rate over `d`, half a px and `extra` px more, and as much as any twins whose anchors both lie within a px
 * of the step change it. The rate is the listed renders', or, where some mark outruns that, the largest of it and the
 * rates where the two frames' states are (`near`), whose listed renders may change faster there than at the press.
 */
export const outrunNear = <S, A, R, E>(
  ctx: Ctx<S, A, R, E>,
  near: Near<A, R>,
  [a, b]: readonly [Seen<A>, Seen<A>],
  [from, to]: readonly [Scene.Scene, Scene.Scene],
  d: number,
  extra = 0
): Effect.Effect<Outrun, never, R> =>
  Effect.gen(function*() {
    const leeway = leewayOf(ctx)
    const passed = Array.reduce(leeway.twins, NONE, (most, twins) =>
      Array.every(twins.at, (at) =>
          toSegment(at, a.sample.at, b.sample.at) <= 1)
        ? either(most, twins.changes)
        : most)
    const outrun = (marks: Changes) => {
      const rate = mostOf(marks)
      const bound = (r: number) =>
        2 * r * d + 0.5 + extra
      return furthest(ctx, from, to, (id, isText) => {
        const twins = changeIn(passed, id)
        const crosses = isText || changeIn(marks, id).crossed > 0
        return [bound(rate.move) + twins.move, bound(fades(rate, crosses)) + fades(twins, true)]
      })
    }
    const most = outrun(leeway.marks)
    if (most.change <= most.allowed) {
      return most
    }
    return outrun(either(leeway.marks, either(yield* near(a), yield* near(b))))
  })
