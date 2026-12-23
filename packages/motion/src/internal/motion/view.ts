/**
 * The camera and the page's scroll, each an actor (DESIGN-3 §14). A view is solved, never written: the smallest that
 * fits what must show into the frame's focus, within the zoom limits, and kept inside the picture when it is drawn.
 * Every shot is a box of the page read at a time (`shotAt`), so `plan` directs a script by reading each shot at the
 * times it needs, once or at every landing or frame, into views on times. It plans the camera's line from those and
 * lays a shake over it: a press with force answered in closed form. Both actors move alike (`moving`): along a curve,
 * for longer the farther they go. The scroll is the page's own line.
 */
import * as Problem from "@effect-diagram/doc/Problem"
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Scene from "@effect-diagram/scene/Scene"
import type { Size } from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Struct from "effect/Struct"
import { curveOf } from "./curve.ts"
import type { Cast } from "./filmTypes.ts"
import { frameAtOrAfter, frameMillis } from "./frames.ts"
import * as Lines from "./line.ts"
import { BLEND_LENGTH } from "./manner.ts"
import * as Moves from "./move.ts"
import { Box, Page, type Point, type Snapshot } from "./pageTypes.ts"
import * as Scripts from "./script.ts"
import {
  type Actor,
  type Contact,
  Fact as ScriptFact,
  FrameRate,
  isFact,
  type Manner,
  type Script,
  type ScriptError,
  UnknownFact,
  UnknownPart,
  UnknownWay,
  Unreachable
} from "./scriptTypes.ts"
import { ms } from "./step.ts"
import {
  type CameraOptions,
  Fact,
  type Framing,
  type Pace,
  type ScrollerOptions,
  type Shake,
  type Shot,
  View
} from "./viewTypes.ts"

const { lerp } = Geometry
const isFollowed = /*#__PURE__*/ Data.taggedEnum<Fact>().$is("Followed")
const isPressed = /*#__PURE__*/ isFact("Pressed")
const isScrolled = /*#__PURE__*/ isFact("Scrolled")
const isBox = /*#__PURE__*/ Schema.is(Box)
const isView = /*#__PURE__*/ Schema.is(View)

const positive = (n: number | undefined, otherwise: number): number =>
  n !== undefined && globalThis.Number.isFinite(n) && n > 0 ? n : otherwise

// ── views ────────────────────────────────────────────────────────────────────────────────────────────

/** The smallest view that fits a box of the page into a frame's focus, padded, within the zoom limits. */
export const solve = (box: Box, frame: Size, framing?: Framing): View => {
  const min = positive(framing?.zoom?.min, 1)
  const max = Math.max(min, positive(framing?.zoom?.max, min))
  const padding = Math.max(0, framing?.padding ?? 0)
  const focus = framing?.focus ?? { x: 0, y: 0, ...frame }
  const w = box.width + 2 * padding
  const h = box.height + 2 * padding
  const fits = w > 0 && h > 0 ? Math.min(focus.width / w, focus.height / h) : max
  const zoom = Number.clamp(globalThis.Number.isFinite(fits) ? fits : max, { minimum: min, maximum: max })
  const dx = focus.x + focus.width / 2 - frame.width / 2
  const dy = focus.y + focus.height / 2 - frame.height / 2
  return { x: box.x + box.width / 2 - dx / zoom, y: box.y + box.height / 2 - dy / zoom, zoom }
}

/**
 * The part of the frame a view shows, in the frame's px, with the page scrolled by `scroll`: kept inside the picture,
 * and centred when it is wider than the picture.
 */
export const crop = (view: View, scroll: number, frame: Size): Box => {
  const w = frame.width / view.zoom
  const h = frame.height / view.zoom
  const keep = (at: number, size: number, room: number) =>
    size > room ? (room - size) / 2 : Number.clamp(at - size / 2, { minimum: 0, maximum: room - size })
  return { x: keep(view.x, w, frame.width), y: keep(view.y - scroll, h, frame.height), width: w, height: h }
}

/** The map from the frame to the screen that shows a view's crop: a scene's camera. */
export const matrix = (view: View, scroll: number, frame: Size): Scene.Matrix => {
  const c = crop(view, scroll, frame)
  return [view.zoom, 0, 0, view.zoom, -view.zoom * c.x, -view.zoom * c.y]
}

/** Whether a box of the page shows inside an area of the screen (the whole frame unless given) under a view. */
export const shows = (view: View, scroll: number, frame: Size, box: Box, area?: Box): boolean => {
  const c = crop(view, scroll, frame)
  const z = view.zoom
  const x0 = (box.x - c.x) * z
  const y0 = (box.y - scroll - c.y) * z
  const a = area ?? { x: 0, y: 0, width: frame.width, height: frame.height }
  const slop = 0.5
  return x0 >= a.x - slop && y0 >= a.y - slop && x0 + box.width * z <= a.x + a.width + slop &&
    y0 + box.height * z <= a.y + a.height + slop
}

// ── moves ────────────────────────────────────────────────────────────────────────────────────────────

const baseOf = (pace: Pick<Pace, "base"> | undefined): number => pace?.base === undefined ? BLEND_LENGTH : ms(pace.base)

/**
 * A manner of one move along a pace's curve, for `far` seconds more than its base, giving down to nothing; a cut when
 * asked for by name, or when there is nowhere to go.
 */
const moving = <S>(
  pace: Pick<Pace, "base" | "curve"> | undefined,
  far: (from: S, to: S, frame: Size) => number,
  mix: (from: S, to: S, share: number) => S
): Manner<S> => {
  const ease = curveOf(pace?.curve, 1000)
  return (from, to, room) =>
    Effect.gen(function*() {
      const cut = Option.isSome(room.by)
      if (cut && room.by.value !== "cut") return yield* new UnknownWay({ way: room.by.value })
      const seconds = far(from, to, (yield* (yield* Page).now).view)
      if (cut || seconds === 0) return Moves.make(from, [Moves.key(to)])
      return Moves.make(from, [Moves.key(to, {
        length: Moves.length(baseOf(pace) + 1000 * seconds, { min: 0 }),
        join: {
          carries: false,
          at: (a, b, { share }) => Effect.succeed(share <= 0 ? a : share >= 1 ? b : mix(a, b, ease(share)))
        }
      })])
    })
}

/** The camera's manner: the middle in a straight line and the zoom on a log scale, never past either view. */
const panning = ({ pace }: Framing): Manner<View> =>
  moving(
    pace,
    (from, to, frame) =>
      Math.max(
        (Math.hypot(to.x - from.x, to.y - from.y) * Math.max(from.zoom, to.zoom)) / frame.width /
          positive(pace?.pan, 1),
        Math.abs(Math.log2(to.zoom / from.zoom)) / positive(pace?.zoom, 1)
      ),
    (from, to, share) =>
      share <= 0 ? from : share >= 1 ? to : {
        x: lerp(from.x, to.x, share),
        y: lerp(from.y, to.y, share),
        zoom: Math.exp(lerp(Math.log(from.zoom), Math.log(to.zoom), share))
      }
  )

// ── shots ────────────────────────────────────────────────────────────────────────────────────────────

/** What shots are read from: the page as read, where it scrolls to, and the actors watched. */
interface Watched<R> extends Pick<CameraOptions<R>, "scroll"> {
  readonly snapshot: Snapshot
  readonly watching: ReadonlyArray<Cast<R>>
}

/** What an actor draws at a time, as a box of the page: nothing, or one. */
const drawnAt = <R>(cast: Cast<R>, t: number): Effect.Effect<ReadonlyArray<Box>, never, R> =>
  Effect.map(cast.scene(Math.max(0, t)), (scene) => {
    const b = Scene.extent(scene)
    return b.width === 0 && b.height === 0 && b.x === 0 && b.y === 0 ? [] : [b]
  })

/** An actor or a part, at the times it is asked for: an actor watched by its line's name, else a part of the page. */
const boxesAt = <R>(
  { snapshot, watching }: Watched<R>,
  part: string,
  times: ReadonlyArray<number>
): Effect.Effect<ReadonlyArray<Box>, UnknownPart, R> => {
  const cast = Array.findFirst(watching, (c) => c.name === part)
  if (Option.isSome(cast)) {
    return Effect.map(Effect.forEach(times, (t) => drawnAt(cast.value, t), { concurrency: 1 }), Array.flatten)
  }
  return Option.match(HashMap.get(snapshot.parts, part), {
    onNone: () => Effect.fail(new UnknownPart({ part })),
    onSome: ({ box }) => Effect.succeed([box])
  })
}

/** Where a path is read along: its start, its end and between. */
const SAMPLES = [0, 0.25, 0.5, 0.75, 1] as const

/**
 * The action at `t`: each actor watched where it is, the path of its move under way or next (before `until`), and the
 * part that move's fact names.
 */
const actionAt = /*#__PURE__*/ Effect.fnUntraced(function*<R>(w: Watched<R>, t: number, until: number) {
  const boxes: Array<Box> = []
  for (const cast of w.watching) {
    const next = Array.findFirst(
      cast.spans,
      ({ end, start }) => Duration.toMillis(end) > t && Duration.toMillis(start) < until
    )
    const path = Option.match(next, {
      onNone: () => [],
      onSome: ({ end, start }) =>
        Array.map(SAMPLES, (k) => lerp(Math.max(t, Duration.toMillis(start)), Duration.toMillis(end), k))
    })
    for (const at of [t, ...path]) boxes.push(...yield* drawnAt(cast, at))
    const part = Option.flatMap(
      Option.flatMap(next, (span) => Option.fromUndefinedOr(span.part)),
      (name) => HashMap.get(w.snapshot.parts, name)
    )
    if (Option.isSome(part)) boxes.push(part.value.box)
  }
  return Geometry.union(boxes) ?? w.snapshot.view
})

/** The whole frame at `t`, as a box of the page: where the page has scrolled to then. */
const pageAt = <R>({ scroll, snapshot: { view } }: Watched<R>, t: number): Effect.Effect<Box, never, R> =>
  scroll === undefined ? Effect.succeed(view) : Effect.map(scroll.at(t), (y) => ({ ...view, y }))

/** The box a shot shows at `t`: the action before `until`, the page where it has scrolled to, parts and actors. */
const shotAt = <R>(w: Watched<R>, shot: Shot, t: number, until: number): Effect.Effect<Box, UnknownPart, R> => {
  if (shot === "action") return actionAt(w, t, until)
  if (shot === "page") return pageAt(w, t)
  if (isBox(shot)) return Effect.succeed(shot)
  return Effect.flatMap(Effect.forEach(shot, (part) => boxesAt(w, part, [t]), { concurrency: 1 }), (boxes) => {
    const box = Geometry.union(Array.flatten(boxes))
    return box === undefined ? Effect.fail(new UnknownPart({ part: shot[0] })) : Effect.succeed(box)
  })
}

/** A followed part's box at `t`: an actor's averaged over its path back `smooth`. */
const followAt = <R>(w: Watched<R>, part: string, t: number, smooth: number): Effect.Effect<Box, UnknownPart, R> =>
  Effect.flatMap(boxesAt(w, part, Array.map(SAMPLES, (k) => t - smooth * k)), (seen) => {
    if (seen.length === 0) return Effect.fail(new UnknownPart({ part }))
    const mean = (read: (b: Box) => number) => Number.sumAll(Array.map(seen, read)) / seen.length
    return Effect.succeed({
      x: mean((b) => b.x),
      y: mean((b) => b.y),
      width: mean((b) => b.width),
      height: mean((b) => b.height)
    })
  })

/** The view of a shot of the page alone, as an actor's own state: what moves is read by `plan`. */
const still = (shot: Shot, framing: Framing): Effect.Effect<View, ScriptError, Page> =>
  Effect.gen(function*() {
    const snapshot = yield* (yield* Page).now
    const alone: Watched<never> = { snapshot, watching: [], scroll: undefined }
    return solve(yield* shotAt(alone, shot, 0, 0), snapshot.view, framing)
  })

const unwatched = () =>
  Effect.fail(
    new Unreachable({
      reason: "the action and a follow are read from the lines a camera watches: plan the camera with View.plan"
    })
  )

/**
 * The camera as an actor: its states are views, solved from what a fact says to look at (some of the page's parts, a box,
 * the whole page), and its moves pan and zoom. The action and a follow need the lines it watches: `plan` reads them.
 */
export const camera = (framing: Framing = {}): Actor<View, Fact> => ({
  name: "camera",
  state: View,
  facts: Fact,
  update: (_state, fact) =>
    Fact.match(fact, {
      LookedAt: ({ at }) => at === "action" ? unwatched() : still(at, framing),
      Followed: unwatched
    }),
  manner: panning(framing),
  draw: () => Effect.succeed(Scene.empty(0, 0))
})

/** The view of some parts of the page, as a camera with this framing solves it: a film's first view. */
export const lookingAt = (
  parts: Array.NonEmptyReadonlyArray<string>,
  framing: Framing = {}
): Effect.Effect<View, ScriptError, Page> => still(parts, framing)

// ── the camera's plan ────────────────────────────────────────────────────────────────────────────────

/**
 * Directs a camera's script: each shot read into a view of a box at each time it needs, with the shot's own index.
 * One on no time is read once, where the shot before it is. On a time, the action is read again at each landing of an
 * actor watched and arrives a lag after it, and a follow is read a frame at a time until it lets go for the next shot.
 */
const direct = /*#__PURE__*/ Effect.fnUntraced(function*<R>(
  { entries }: Script<Fact>,
  w: Watched<R>,
  options: CameraOptions<R>
) {
  const rate = yield* FrameRate
  const lag = ms(options.lag ?? 0)
  const spans = Array.flatMap(w.watching, (cast) => cast.spans)
  const ends = Array.dedupe(Array.sort(Array.map(spans, (span) => Duration.toMillis(span.end)), Number.Order))
  const over = Math.max(0, ...Array.map(w.watching, (cast) => Duration.toMillis(cast.duration)))
  /** Each later time a shot on time `t` is read again, and when that view is arrived at. */
  const again = (fact: Fact, t: number, until: number): ReadonlyArray<readonly [read: number, arrive: number]> => {
    if (!isFollowed(fact)) {
      return fact.at === "action"
        ? Array.map(Array.filter(ends, (end) => end > t && end + lag < until), (end) => [end, end + lag])
        : []
    }
    const stop = until === Infinity ? over : until - baseOf(options.pace)
    const times: Array<readonly [number, number]> = []
    for (let f = frameAtOrAfter(rate, t) + 1; frameMillis(rate, f) < stop; f++) {
      times.push([frameMillis(rate, f), frameMillis(rate, f)])
    }
    return times
  }
  const out: Array<{ readonly fact: Fact; readonly at: Duration.Duration | undefined; readonly source: number }> = []
  let t = 0
  for (const [source, { at, fact }] of entries.entries()) {
    t = at === undefined ? t : ms(at)
    const until = Option.match(Array.findFirst(entries.slice(source + 1), (e) => e.at !== undefined), {
      onNone: () => Infinity,
      onSome: (e) => ms(e.at ?? 0)
    })
    const later = at === undefined ? [] : again(fact, t, until)
    const read = (time: number) =>
      isFollowed(fact) ? followAt(w, fact.part, time, ms(options.smooth ?? 0)) : shotAt(w, fact.at, time, until)
    const boxes = yield* Effect.option(
      Effect.forEach([t, ...Array.map(later, ([time]) => time)], read, { concurrency: 1 })
    )
    // A part no one knows is left for the camera to report at its shot.
    const [first, ...rest] = Option.getOrElse(boxes, () => [isFollowed(fact) ? Array.of(fact.part) : fact.at])
    out.push({ fact: { _tag: "LookedAt", at: first, ...Struct.pick(fact, ["by", "id"]) }, at, source })
    for (const [box, [, arrive]] of Array.zip(rest, later)) {
      out.push({ fact: { _tag: "LookedAt", at: box }, at: Duration.millis(arrive), source })
    }
  }
  return out
})

/** How far a shake has moved the camera at `t`, in the frame's px: every hit it answers, dying away. */
const shaken = (shake: Shake, hits: ReadonlyArray<Contact>, t: number): Point => {
  const length = ms(shake.length)
  const w = 2 * Math.PI * shake.frequency
  return Array.reduce(hits, { x: 0, y: 0 }, (sum, hit) => {
    const age = t - ms(hit.time)
    if (age < 0 || age >= length) return sum
    const a = Math.min(shake.most ?? Infinity, shake.amount * hit.force) * (1 - age / length) ** 2
    // Two rates a little apart, so it never shakes along one line.
    return { x: sum.x + a * Math.sin((w * age) / 1000), y: sum.y + a * Math.cos((w * 0.86 * age) / 1000) }
  })
}

/**
 * Plans a film's camera: its shots directed against the lines it watches (`direct`), planned as the camera's line from
 * its opening view, with a shake laid over it for every press with force. Its moments and Problems are at the shots
 * written.
 */
export const plan = /*#__PURE__*/ Effect.fn("effect-diagram/View/plan")(function*<R = never>(
  shots: Script<Fact>,
  options: CameraOptions<R> = {}
) {
  const snapshot = yield* (yield* Page).now
  const w: Watched<R> = { snapshot, watching: options.watching ?? [], scroll: options.scroll }
  const { opening, shake } = options
  const problems: Array<Problem.Problem> = []
  const first = opening !== undefined && isView(opening) ? opening : solve(
    yield* Effect.catch(shotAt(w, opening ?? "page", 0, 0), () => {
      problems.push(Problem.make("script/unknown-part", "", "The camera opens on a part the page doesn't have."))
      return pageAt(w, 0)
    }),
    snapshot.view,
    options
  )
  const directed = yield* direct(shots, w, options)
  const line = yield* Scripts.plan(Scripts.make(directed), camera(options), first)
  const sourceOf = (k: number) => directed[k]?.source ?? k
  const back = <A extends { readonly fact: number }>(list: ReadonlyArray<A>) =>
    Array.map(list, (a) => ({ ...a, fact: sourceOf(a.fact) }))
  const hits = Array.filter(
    Array.flatMap(w.watching, (cast) => cast.contacts),
    ({ fact, force }) => shake !== undefined && isPressed(fact) && force >= shake.threshold
  )
  return Lines.of<View, never>({
    ...line,
    at: (time) =>
      Effect.map(line.at(time), (view) => {
        if (shake === undefined) return view
        const by = shaken(shake, hits, ms(time))
        return { ...view, x: view.x - by.x / view.zoom, y: view.y - by.y / view.zoom }
      }),
    moments: back(line.moments),
    spans: back(line.spans),
    keys: back(line.keys),
    problems: [
      ...problems,
      ...Array.map(line.problems, (p) => {
        const found = /^\/(\d+)(.*)$/.exec(p.at)
        return found === null ? p : { ...p, at: `/${sourceOf(globalThis.Number(found[1]))}${found[2] ?? ""}` }
      })
    ]
  })
})

// ── scroll ───────────────────────────────────────────────────────────────────────────────────────────

/**
 * The page's scroll as an actor (DESIGN-3 §14): its state is how far the page has scrolled (px from its top), a
 * `Scrolled` fact the scroll that rests its part where the scroller is told to, and its move a scroll along its curve,
 * for longer the farther it goes. The actors on the page ride it; the camera crops the frame where it has scrolled to.
 */
export const scroller = ({ align = "start", margin = 0, most = Infinity, pace }: ScrollerOptions = {}): Actor<
  number
> => ({
  name: "scroll",
  state: Schema.Finite,
  facts: ScriptFact,
  update: (scroll, fact) =>
    Effect.gen(function*() {
      if (!isScrolled(fact)) return yield* new UnknownFact({ fact: fact._tag })
      const { parts, view } = yield* (yield* Page).now
      const part = HashMap.get(parts, fact.to)
      if (Option.isNone(part)) return yield* new UnknownPart({ part: fact.to })
      const { height, y } = part.value.box
      const start = y - margin
      const end = y + height + margin - view.height
      const to = {
        start,
        center: y + height / 2 - view.height / 2,
        end,
        nearest: start < scroll ? start : Math.max(end, scroll)
      }
      return Number.clamp(to[align], { minimum: 0, maximum: most })
    }),
  manner: moving(pace, (from, to) => Math.abs(to - from) / positive(pace?.speed, 1500), lerp),
  draw: () => Effect.succeed(Scene.empty(0, 0))
})

/** The page at its top: a scroll's first state. */
export const top = 0
