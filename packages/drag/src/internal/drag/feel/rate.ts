/**
 * The rate a continuous drag's frames are held to (spec 04 §4.1 items 3 and 5): how much the listed renders change per
 * screen px of the pointer, at most, any two of them over the distance between their anchors. A mark moves by its box's
 * move and, between two listed renders, by the move of any point of its outline where both draw it of the same contours
 * and points (a box's edge is its outermost point and moves no faster than its fastest point, but a join moving each
 * point straight may move it unevenly, and two renders keep a box it changes between them). It fades by its opacity's
 * change, a whole fade counted as the scene's diagonal. A text two listed renders draw in other words or another face
 * is crossfaded from one to the other, a whole fade of it shown. A frame outruns the rate where some mark moves more
 * than twice what the listed renders move over the pointer's move, and half a px, or fades more than twice what they
 * move or fade: a fade explains no move, and words changing explain a text's fade alone. Two listed renders whose
 * anchors lie under a px apart give no rate: the pointer cannot tell them apart (`Twins`), and a step that passes both
 * may change each mark as much as they change it, besides. The rate is read at the press and, where a frame outruns
 * that, where the frame's state is (`rateAt`), and the larger holds. `jitter` reads it a mark at a time where tremor
 * rests (item 11, `marksNear`): tremor may move a mark 4 px times the larger of 1 and its own rate (`outrunEach`).
 * Plain, apart from the renders `rateAt` and `marksNear` draw.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import type * as Drag from "../../../Drag.ts"
import { type Ctx, drawn, heldFrom } from "./context.ts"
import type { Seen } from "./drive.ts"
import { type Shown, shownFrom, type Starts } from "./epochs.ts"
import { screenAnchors } from "./look.ts"
import { toSegment } from "./paths.ts"
import { boxMove, type Drawn, drawnOf, gripIn, heldKey, hyp, isTextMark, type Point, toScreen } from "./space.ts"

/** How much the listed renders change per screen px of the pointer, at most. */
export interface Rate {
  /** Any mark's move: its box's, or a point's of its outline. */
  readonly moves: number
  /** Any mark's fade, a whole fade counted as the scene's diagonal. */
  readonly fades: number
  /** A text's fade, where two listed renders draw it in other words or another face. */
  readonly words: number
}

/** A drawing as a rate is read against it: its marks as drawn, by id, and its texts, by id. */
export interface Frame {
  readonly drawn: ReadonlyMap<string, Drawn>
  readonly texts: ReadonlyMap<string, Scene.Text>
}

const frameCache = /*#__PURE__*/ new WeakMap<Scene.Scene, Frame>()

/** A scene as a rate is read against it (cached per immutable scene). */
export const frameOf = (scene: Scene.Scene): Frame => {
  const cached = frameCache.get(scene)
  if (cached !== undefined) return cached
  const texts = new Map<string, Scene.Text>()
  for (const m of scene.marks) if (isTextMark(m)) texts.set(m.id, m)
  const frame: Frame = { drawn: drawnOf(scene), texts }
  frameCache.set(scene, frame)
  return frame
}

/** An outline as drawn: each contour's points through the mark's whole map, flat (`x0, y0, x1, y1, …`). */
type Points = ReadonlyArray<ReadonlyArray<number>>

/** A mark's outline through its whole map (its transform, its pose, its groups' and the camera's), as drawn. */
const pointsOf = (scene: Scene.Scene, mark: Scene.Mark): Points => {
  const [a, b, c, d, e, f] = Scene.worldTransform(scene, mark)
  return Array.map(Scene.outline(mark).contours, (contour) => {
    const out: Array<number> = []
    for (let i = 0; i + 1 < contour.points.length; i += 2) {
      const x = contour.points[i] ?? 0
      const y = contour.points[i + 1] ?? 0
      out.push(a * x + c * y + e, b * x + d * y + f)
    }
    return out
  })
}

/**
 * The most any point of an outline moves from one drawing to the other, along either axis (as a box's edges move):
 * none where the two are not made alike, of other contours or other numbers of points.
 */
const pointsMove = (p: Points, q: Points): Option.Option<number> => {
  if (p.length !== q.length) return Option.none()
  let most = 0
  for (let k = 0; k < p.length; k++) {
    const a = p[k] ?? []
    const b = q[k] ?? []
    if (a.length !== b.length) return Option.none()
    for (let i = 0; i < a.length; i++) most = Math.max(most, Math.abs((a[i] ?? 0) - (b[i] ?? 0)))
  }
  return Option.some(most)
}

/** A listed render as a rate is read off it: where the pointer finds it on the screen, its frame, and its outlines. */
interface Listing {
  readonly at: Point
  readonly frame: Frame
  readonly points: ReadonlyMap<string, Points>
}

const pointsCache = /*#__PURE__*/ new WeakMap<Scene.Scene, ReadonlyMap<string, Points>>()

const pointsMapOf = (scene: Scene.Scene): ReadonlyMap<string, Points> => {
  const cached = pointsCache.get(scene)
  if (cached !== undefined) return cached
  const points = new Map<string, Points>()
  for (const m of scene.marks) points.set(m.id, pointsOf(scene, m))
  pointsCache.set(scene, points)
  return points
}

/** A render the pointer finds at `at`, as a rate is read off it. */
const listingOf = (at: Point, scene: Scene.Scene): Listing => ({
  at,
  frame: frameOf(scene),
  points: pointsMapOf(scene)
})

/** The most any point of mark `id` moves from one listing to the other, in screen px at `zoom` (`pointsMove`). */
const pointsMoved = (a: Listing, b: Listing, id: string, zoom: number): number => {
  const p = a.points.get(id)
  const q = b.points.get(id)
  return p === undefined || q === undefined ? 0 : Option.getOrElse(pointsMove(p, q), () => 0) * zoom
}

/** The most any point of a mark two listings draw alike moves, in screen px at `zoom`. */
const pointsChange = (a: Listing, b: Listing, zoom: number): number =>
  Array.reduce([...a.points.keys()], 0, (most, id) => Math.max(most, pointsMoved(a, b, id, zoom)))

/** Whether two texts draw the same words in the same face: their lines, and their font but for its size. */
const sameWords = (a: Scene.Text, b: Scene.Text): boolean =>
  a.font.family === b.font.family && (a.font.weight ?? 400) === (b.font.weight ?? 400) &&
  (a.font.style ?? "normal") === (b.font.style ?? "normal") && a.font.src === b.font.src &&
  a.lines.length === b.lines.length && Array.every(a.lines, (line, i) => line === b.lines[i])

/**
 * How much of text `id` two frames show in either where they draw it in other words or another face, a whole fade
 * counted as `fade`: none where they draw it alike, or one does not draw it as a text.
 */
const wordsShown = (a: Frame, b: Frame, id: string, fade: number): number => {
  const p = a.texts.get(id)
  const q = b.texts.get(id)
  if (p === undefined || q === undefined || sameWords(p, q)) return 0
  return Math.max(a.drawn.get(id)?.opacity ?? 0, b.drawn.get(id)?.opacity ?? 0) * fade
}

/** The most a text two frames draw in other words or another face shows in either, a whole fade counted as `fade`. */
const wordsChange = (a: Frame, b: Frame, fade: number): number =>
  Array.reduce([...a.texts.keys()], 0, (most, id) => Math.max(most, wordsShown(a, b, id, fade)))

/** Two rates as one: the larger of each. */
const larger = (a: Rate, b: Rate): Rate => ({
  moves: Math.max(a.moves, b.moves),
  fades: Math.max(a.fades, b.fades),
  words: Math.max(a.words, b.words)
})

/** How a mark changes between two frames: its box's move in screen px, and its fade, a whole one as `fade` px. */
const changeOf = (p: Drawn | undefined, q: Drawn | undefined, zoom: number, fade: number) => ({
  move: p === undefined || q === undefined ? 0 : boxMove(p.box, q.box) * zoom,
  fade: Math.abs((p?.opacity ?? 0) - (q?.opacity ?? 0)) * fade
})

/** Each mark two frames draw, by id, either drawing it: one lacks a mark the other draws, faded out there. */
const idsOf = (a: Frame, b: Frame): ReadonlyArray<string> => [
  ...a.drawn.keys(),
  ...Array.filter([...b.drawn.keys()], (id) => !a.drawn.has(id))
]

/** The most any mark two frames draw moves, by its box, and the most any fades, a whole fade counted as `fade` px. */
const changesOf = (
  a: Frame,
  b: Frame,
  zoom: number,
  fade: number
): { readonly moves: number; readonly fades: number } =>
  Array.reduce(idsOf(a, b), { moves: 0, fades: 0 }, (most, id) => {
    const change = changeOf(a.drawn.get(id), b.drawn.get(id), zoom, fade)
    return { moves: Math.max(most.moves, change.move), fades: Math.max(most.fades, change.fade) }
  })

/** Every two of some listings, each two once. */
const pairsOf = (states: ReadonlyArray<Listing>): ReadonlyArray<readonly [Listing, Listing]> =>
  Array.flatMap(states, (a, i) => Array.map(states.slice(i + 1), (b) => [a, b] as const))

/**
 * What some listed renders change per screen px of the pointer, at most: over every two whose anchors lie a px or
 * more apart, the most any mark moves, by its box or its points, the most any fades, and the most a text whose words
 * change shows. None with fewer than two such.
 */
const rateAmong = <S, A, R, E>(ctx: Ctx<S, A, R, E>, states: ReadonlyArray<Listing>): Option.Option<Rate> =>
  Array.reduce(pairsOf(states), Option.none<Rate>(), (most, [a, b]) => {
    const d = hyp(a.at, b.at)
    if (d < 1) return most
    const changes = changesOf(a.frame, b.frame, ctx.zoom, ctx.diag)
    const rate = {
      moves: Math.max(changes.moves, pointsChange(a, b, ctx.zoom)) / d,
      fades: changes.fades / d,
      words: wordsChange(a.frame, b.frame, ctx.diag) / d
    }
    return Option.some(Option.match(most, { onNone: () => rate, onSome: (r) => larger(r, rate) }))
  })

/** How much a mark changes from one drawing to another, in screen px. */
export interface Change {
  /** Its move, by its box or its points. */
  readonly move: number
  /** Its fade, a whole fade counted as the scene's diagonal; its move, or what a text's other words show, if more. */
  readonly fade: number
}

/**
 * Two listed renders whose anchors lie under a px apart, which the pointer cannot tell apart and `rateAmong` reads no
 * rate off: a blend's weights between them swing as steeply as they lie close, so a step past them may show what one
 * draws, and the next the other. Where the pointer finds each, and how much each mark changes from one to the other.
 */
export interface Twins {
  readonly at: readonly [Point, Point]
  readonly changes: ReadonlyMap<string, Change>
}

/** How much each mark two listings draw changes from one to the other, by id (`Change`). */
const changesBetween = <S, A, R, E>(ctx: Ctx<S, A, R, E>, a: Listing, b: Listing): ReadonlyMap<string, Change> =>
  new Map(Array.map(idsOf(a.frame, b.frame), (id) => {
    const box = changeOf(a.frame.drawn.get(id), b.frame.drawn.get(id), ctx.zoom, ctx.diag)
    const move = Math.max(box.move, pointsMoved(a, b, id, ctx.zoom))
    return [id, { move, fade: Math.max(move, box.fade, wordsShown(a.frame, b.frame, id, ctx.diag)) }] as const
  }))

/** What the listed renders allow a frame: what they change per screen px of the pointer, and their twins. */
export interface Leeway {
  readonly rate: Rate
  readonly twins: ReadonlyArray<Twins>
}

const leewayCache = /*#__PURE__*/ new WeakMap<object, Map<string, Option.Option<Leeway>>>()

/**
 * What the listed states allow a frame: their rate (`rateAmong`), and every two of them that are twins (`Twins`).
 * None with fewer than two whose anchors lie a px or more apart. Cached per `(ctx.listed, zoom, diag)`.
 */
export const leewayOf = <S, A, R, E>(ctx: Ctx<S, A, R, E>): Option.Option<Leeway> => {
  let byZoom = leewayCache.get(ctx.listed)
  if (byZoom === undefined) {
    byZoom = new Map()
    leewayCache.set(ctx.listed, byZoom)
  }
  const key = `${ctx.zoom}:${ctx.diag}`
  const cached = byZoom.get(key)
  if (cached !== undefined) return cached
  const listings = Array.map(screenAnchors(ctx), (a) => listingOf(a.at, a.listed.scene))
  const twins = Array.flatMap(
    pairsOf(listings),
    ([a, b]): ReadonlyArray<Twins> =>
      hyp(a.at, b.at) < 1 ? [{ at: [a.at, b.at], changes: changesBetween(ctx, a, b) }] : []
  )
  const result = Option.map(rateAmong(ctx, listings), (rate) => ({ rate, twins }))
  byZoom.set(key, result)
  return result
}

const NO_TWINS: ReadonlyMap<string, Change> = /*#__PURE__*/ new Map()

/**
 * How much each mark may change as the pointer steps from `p` to `q` past twins, by id: the most any twins whose
 * anchors both lie within a px of the step change it.
 */
const passedBy = (twins: ReadonlyArray<Twins>, p: Point, q: Point): ReadonlyMap<string, Change> => {
  if (twins.length === 0) return NO_TWINS
  const most = new Map<string, Change>()
  for (const twin of twins) {
    if (!Array.every(twin.at, (at) => toSegment(at, p, q) <= 1)) continue
    for (const [id, change] of twin.changes) {
      const had = most.get(id) ?? { move: 0, fade: 0 }
      most.set(id, { move: Math.max(had.move, change.move), fade: Math.max(had.fade, change.fade) })
    }
  }
  return most
}

/** A mark's change from one frame to another, and what it is allowed. */
export interface Outrun {
  readonly id: string
  readonly change: number
  readonly allowed: number
}

/**
 * The mark that most outruns `rate` from one frame to the next, the pointer moving `d` px between them, against twice
 * the rate over `d`, half a px and `extra` px more, and as much as the twins the pointer passes change it (`passed`):
 * its move against what the listed renders move; its fade, a whole fade counted as the scene's diagonal, against what
 * they move or fade, and a text's against what its words show too. Where none outruns it, the one nearest to.
 */
export const outrun = <S, A, R, E>(
  ctx: Ctx<S, A, R, E>,
  a: Frame,
  b: Frame,
  rate: Rate,
  d: number,
  extra = 0,
  passed: ReadonlyMap<string, Change> = NO_TWINS
): Outrun => {
  const bound = (r: number) => 2 * r * d + 0.5 + extra
  const moved = bound(rate.moves)
  const faded = bound(Math.max(rate.moves, rate.fades))
  if (a === b) return { id: "", change: 0, allowed: moved }
  const worded = bound(Math.max(rate.moves, rate.fades, rate.words))
  let worst: Outrun = { id: "", change: 0, allowed: moved }
  const visit = (id: string) => {
    const { fade, move } = changeOf(a.drawn.get(id), b.drawn.get(id), ctx.zoom, ctx.diag)
    const text = a.texts.has(id) || b.texts.has(id)
    const twins = passed.get(id)
    const okMove = moved + (twins?.move ?? 0)
    if (move - okMove > worst.change - worst.allowed) worst = { id, change: move, allowed: okMove }
    const okFade = (text ? worded : faded) + (twins?.fade ?? 0)
    if (fade - okFade > worst.change - worst.allowed) worst = { id, change: fade, allowed: okFade }
  }
  for (const id of a.drawn.keys()) visit(id)
  for (const id of b.drawn.keys()) if (!a.drawn.has(id)) visit(id)
  return worst
}

// ── Where the state is ────────────────────────────────────────────────────────

/** The listed renders where a drag shows a state: those its spec reaches from there, and the state itself. */
interface There {
  readonly reached: ReadonlyArray<Listing>
  readonly itself: Listing
}

/**
 * The listed renders where a drag shows a state: its held part pressed again there, where the pointer finds it in the
 * state's render (where the grab sits on it, and the press's offset), and each state its spec reaches from there,
 * drawn by the target from that render and found where the pointer finds it; and the state itself, found where it is
 * pressed. None where its render does not draw the part.
 */
const listingsAt = <S, A, R, E>(ctx: Ctx<S, A, R, E>, at: Shown<S>): Effect.Effect<Option.Option<There>, never, R> =>
  Effect.gen(function*() {
    const press = Option.map(gripIn(ctx.driver, at.scene, at.key, ctx.grab), (g) => heldFrom(g, ctx.offset))
    if (Option.isNone(press)) return Option.none()
    const reached: Array<Listing> = []
    for (const action of ctx.driver.reach(ctx.target.specAt(at.state, at.scene, at.key, press.value), ctx.target)) {
      const next = ctx.target.apply(at.state, action)
      if (Option.isNone(next)) continue
      const scene = yield* drawn(ctx.target, next.value, at.scene)
      if (Option.isNone(scene)) continue
      const held = heldKey(ctx.target, at.key, ctx.grab, Option.some(action), at.state)
      const anchor = Option.map(gripIn(ctx.driver, scene.value, held, ctx.grab), (g) => heldFrom(g, ctx.offset))
      if (Option.isSome(anchor)) reached.push(listingOf(toScreen(ctx.zoom, anchor.value), scene.value))
    }
    return Option.some({ reached, itself: listingOf(toScreen(ctx.zoom, press.value), at.scene) })
  })

/**
 * What the listed renders change per screen px of the pointer where a drag shows a state (`rateAmong`), read off those
 * its spec reaches from there (`listingsAt`). Where fewer than two of those lie a px apart (one past where the held
 * part goes edge-on, say, which the pointer cannot find), the state itself is read with them. None where its render
 * does not draw the part.
 */
export const rateAt = <S, A, R, E>(ctx: Ctx<S, A, R, E>, at: Shown<S>): Effect.Effect<Option.Option<Rate>, never, R> =>
  Effect.map(
    listingsAt(ctx, at),
    Option.flatMap(({ itself, reached }) =>
      Option.orElse(rateAmong(ctx, reached), () => rateAmong(ctx, [itself, ...reached]))
    )
  )

/** The rate where a preview's state is (`rateAt`): none where it shows none, or its state cannot be drawn. */
const rateShown = <S, A, R, E>(
  ctx: Ctx<S, A, R, E>,
  starts: Starts<S, A>,
  p: Drag.Preview<A>
): Effect.Effect<Option.Option<Rate>, never, R> =>
  Effect.gen(function*() {
    const start = starts.get(p.epoch)
    if (start === undefined || Result.isFailure(start) || Option.isNone(p.shown)) return Option.none()
    const at = yield* shownFrom(ctx, start.success, p.shown.value)
    if (Result.isFailure(at)) return Option.none()
    return yield* rateAt(ctx, at.success)
  })

/** The rate where a seen preview's state is, or none. */
export type Near<A, R> = (s: Seen<A>) => Effect.Effect<Option.Option<Rate>, never, R>

/**
 * The rate where each preview's state is (`rateAt`), its state drawn from its epoch's start (`shownFrom`): read once a
 * preview, and the starts, which `starts` reads, once a run, when first asked.
 */
export const ratesNear = <S, A, R, E>(
  ctx: Ctx<S, A, R, E>,
  starts: Effect.Effect<Starts<S, A>, never, R>
): Near<A, R> => {
  let read: Starts<S, A> | undefined
  const known = new Map<Seen<A>, Option.Option<Rate>>()
  return (s) =>
    Effect.gen(function*() {
      const had = known.get(s)
      if (had !== undefined) return had
      read = read ?? (yield* starts)
      const rate = yield* rateShown(ctx, read, s.preview)
      known.set(s, rate)
      return rate
    })
}

/**
 * The mark that most outruns the rate from one seen frame to the next, the pointer moving `d` px between them
 * (`outrun`): the listed renders' rate, or, where some mark outruns that, the largest of it and the rates where the
 * two frames' states are (`near`), whose listed renders may change faster there than at the press; either with what
 * the twins the pointer passes from one frame's sample to the other's change (`passedBy`).
 */
export const outrunNear = <S, A, R, E>(
  ctx: Ctx<S, A, R, E>,
  leeway: Leeway,
  near: Near<A, R>,
  seen: readonly [Seen<A>, Seen<A>],
  frames: readonly [Frame, Frame],
  d: number,
  extra = 0
): Effect.Effect<Outrun, never, R> =>
  Effect.gen(function*() {
    const passed = passedBy(leeway.twins, seen[0].sample.at, seen[1].sample.at)
    const most = outrun(ctx, frames[0], frames[1], leeway.rate, d, extra, passed)
    if (most.change <= most.allowed) return most
    const there = Array.getSomes([yield* near(seen[0]), yield* near(seen[1])])
    return outrun(ctx, frames[0], frames[1], Array.reduce(there, leeway.rate, larger), d, extra, passed)
  })

// ── Each mark's own ───────────────────────────────────────────────────────────

/**
 * What each mark changes per screen px of the pointer among some listed renders, at most, by id: `rateAmong`'s, one
 * mark at a time.
 */
const marksAmong = <S, A, R, E>(ctx: Ctx<S, A, R, E>, states: ReadonlyArray<Listing>): Map<string, Rate> => {
  const most = new Map<string, Rate>()
  for (const [a, b] of pairsOf(states)) {
    const d = hyp(a.at, b.at)
    if (d < 1) continue
    for (const id of idsOf(a.frame, b.frame)) {
      const { fade, move } = changeOf(a.frame.drawn.get(id), b.frame.drawn.get(id), ctx.zoom, ctx.diag)
      const rate = {
        moves: Math.max(move, pointsMoved(a, b, id, ctx.zoom)) / d,
        fades: fade / d,
        words: wordsShown(a.frame, b.frame, id, ctx.diag) / d
      }
      const had = most.get(id)
      most.set(id, had === undefined ? rate : larger(had, rate))
    }
  }
  return most
}

const baseMarksCache = /*#__PURE__*/ new WeakMap<object, Map<string, ReadonlyMap<string, Rate>>>()

const baseMarksOf = <S, A, R, E>(ctx: Ctx<S, A, R, E>): ReadonlyMap<string, Rate> => {
  let byZoom = baseMarksCache.get(ctx.listed)
  if (byZoom === undefined) {
    byZoom = new Map()
    baseMarksCache.set(ctx.listed, byZoom)
  }
  const key = `${ctx.zoom}:${ctx.diag}`
  const cached = byZoom.get(key)
  if (cached !== undefined) return cached
  const computed = marksAmong(ctx, Array.map(screenAnchors(ctx), (a) => listingOf(a.at, a.listed.scene)))
  byZoom.set(key, computed)
  return computed
}

/**
 * What each mark changes per screen px of the pointer where a preview's state is, by id: read as `rateAt` reads the
 * listed renders there, one mark at a time (`marksAmong`), and among those at the press, the larger of each. The
 * press's alone where the preview shows no state, or its state cannot be drawn from its epoch's start.
 */
export const marksNear = <S, A, R, E>(
  ctx: Ctx<S, A, R, E>,
  starts: Starts<S, A>,
  p: Drag.Preview<A>
): Effect.Effect<ReadonlyMap<string, Rate>, never, R> =>
  Effect.gen(function*() {
    const base = baseMarksOf(ctx)
    const start = starts.get(p.epoch)
    if (start === undefined || Result.isFailure(start) || Option.isNone(p.shown)) return base
    const at = yield* shownFrom(ctx, start.success, p.shown.value)
    if (Result.isFailure(at)) return base
    const there = Option.map(yield* listingsAt(ctx, at.success), ({ itself, reached }) => {
      const own = marksAmong(ctx, reached)
      return own.size > 0 ? own : marksAmong(ctx, [itself, ...reached])
    })
    if (Option.isNone(there) || there.value.size === 0) return base
    const most = new Map(base)
    for (const [id, rate] of there.value) {
      const had = most.get(id)
      most.set(id, had === undefined ? rate : larger(had, rate))
    }
    return most
  })

/**
 * The mark that most outruns its own rate under tremor from one frame to another (`jitter`): its move against `reach`
 * px times the larger of 1 and what the listed renders move it a px (`rates`); its fade, a whole fade counted as the
 * scene's diagonal, against `reach` px times the larger of 1 and what they move or fade it, and a text's against what
 * its words show too. Where none outruns it, the one nearest to.
 */
export const outrunEach = <S, A, R, E>(
  ctx: Ctx<S, A, R, E>,
  a: Frame,
  b: Frame,
  rates: ReadonlyMap<string, Rate>,
  reach: number
): Outrun => {
  if (a === b) return { id: "", change: 0, allowed: reach }
  let worst: Outrun = { id: "", change: 0, allowed: reach }
  const visit = (id: string) => {
    const { fade, move } = changeOf(a.drawn.get(id), b.drawn.get(id), ctx.zoom, ctx.diag)
    const r = rates.get(id)
    const [moves, fades, words] = r === undefined
      ? [0, 0, 0]
      : [r.moves, r.fades, a.texts.has(id) || b.texts.has(id) ? r.words : 0]
    const moved = reach * Math.max(1, moves)
    if (move - moved > worst.change - worst.allowed) worst = { id, change: move, allowed: moved }
    const faded = reach * Math.max(1, moves, fades, words)
    if (fade - faded > worst.change - worst.allowed) worst = { id, change: fade, allowed: faded }
  }
  for (const id of a.drawn.keys()) visit(id)
  for (const id of b.drawn.keys()) if (!a.drawn.has(id)) visit(id)
  return worst
}
