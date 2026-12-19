/**
 * The camera and the page's scroll, each an actor (DESIGN-3 §14). A view is solved, never written: the smallest that
 * fits what must show into the frame's focus, within the zoom limits, and kept inside the picture when it is drawn.
 * The camera's moves pan and zoom (zoom on a log scale) for longer the farther they go. The action and a follow are
 * read from the lines the camera watches at the times they hold, so `plan` turns them into views on times before it
 * plans the camera's line, and lays a shake over it: a press with force answered in closed form. The scroll is the
 * page's own line: a part shown, scrolled to by a move of its own.
 */
import * as Problem from "@effect-diagram/doc/Problem"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { curveOf, lerp } from "./curve.ts"
import type { Cast } from "./filmTypes.ts"
import { frameAtOrAfter, frameMillis } from "./frames.ts"
import * as Lines from "./line.ts"
import { BLEND_LENGTH } from "./manner.ts"
import type { Join } from "./mix.ts"
import * as Moves from "./move.ts"
import { Box, Page, type Point, type Snapshot } from "./pageTypes.ts"
import * as Scripts from "./script.ts"
import {
  type Actor,
  type Entry,
  Fact as ScriptFact,
  FrameRate,
  isFact,
  type Line,
  type Manner,
  type Move,
  type Room,
  type Script,
  type ScriptError,
  UnknownFact,
  UnknownPart,
  UnknownWay,
  Unreachable
} from "./scriptTypes.ts"
import {
  type CameraOptions,
  Fact,
  type Followed,
  type Framing,
  type LookedAt,
  type ScrollerOptions,
  type Shake,
  type Shot,
  View
} from "./viewTypes.ts"

const isFollowed = /*#__PURE__*/ Data.taggedEnum<Fact>().$is("Followed")
const isPressed = /*#__PURE__*/ isFact("Pressed")
const isScrolled = /*#__PURE__*/ isFact("Scrolled")

/** A frame's size, in the page's px. */
export interface Size {
  readonly width: number
  readonly height: number
}

/** How a camera frames and moves, every default filled in, for one frame. */
interface Settings {
  readonly frame: Size
  readonly min: number
  readonly max: number
  readonly padding: number
  readonly focus: Box
  readonly base: number
  readonly pan: number
  readonly zoom: number
  readonly ease: (share: number) => number
}

export const ms = (d: Duration.Input): number => Duration.toMillis(Duration.fromInputUnsafe(d))

export const positive = (n: number | undefined, otherwise: number): number =>
  n !== undefined && globalThis.Number.isFinite(n) && n > 0 ? n : otherwise

const settingsOf = (framing: Framing | undefined, frame: Size): Settings => {
  const min = positive(framing?.zoom?.min, 1)
  return {
    frame,
    min,
    max: Math.max(min, positive(framing?.zoom?.max, min)),
    padding: Math.max(0, framing?.padding ?? 0),
    focus: framing?.focus ?? { x: 0, y: 0, width: frame.width, height: frame.height },
    base: framing?.pace?.base === undefined ? BLEND_LENGTH : ms(framing.pace.base),
    pan: positive(framing?.pace?.pan, 1),
    zoom: positive(framing?.pace?.zoom, 1),
    ease: curveOf(framing?.pace?.curve, 1000)
  }
}

const sizeOf = (snapshot: Snapshot): Size => ({ width: snapshot.view.width, height: snapshot.view.height })

const isBox = /*#__PURE__*/ Schema.is(Box)
const isView = /*#__PURE__*/ Schema.is(View)

/** The box round some boxes; none for none. */
const union = (boxes: ReadonlyArray<Box>): Option.Option<Box> =>
  Option.map(Array.head(boxes), (first) => {
    const [x0, y0, x1, y1] = Array.reduce(
      boxes,
      [first.x, first.y, first.x + first.width, first.y + first.height],
      ([a, b, c, d], box) => [
        Math.min(a, box.x),
        Math.min(b, box.y),
        Math.max(c, box.x + box.width),
        Math.max(d, box.y + box.height)
      ]
    )
    return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
  })

/** The smallest view that fits a box into the frame's focus, padded, within the zoom limits. */
const fitBox = (box: Box, s: Settings): View => {
  const w = box.width + 2 * s.padding
  const h = box.height + 2 * s.padding
  const fits = w > 0 && h > 0 ? Math.min(s.focus.width / w, s.focus.height / h) : s.max
  const zoom = Number.clamp(globalThis.Number.isFinite(fits) ? fits : s.max, { minimum: s.min, maximum: s.max })
  const dx = s.focus.x + s.focus.width / 2 - s.frame.width / 2
  const dy = s.focus.y + s.focus.height / 2 - s.frame.height / 2
  return { x: box.x + box.width / 2 - dx / zoom, y: box.y + box.height / 2 - dy / zoom, zoom }
}

/** The smallest view that fits a box of the page into a frame's focus, padded, within the zoom limits. */
export const solve = (box: Box, frame: Size, framing?: Framing): View => fitBox(box, settingsOf(framing, frame))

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

export const partBox = (snapshot: Snapshot, part: string): Option.Option<Box> =>
  Option.map(HashMap.get(snapshot.parts, part), (shape) => shape.box)

const FOLLOW = "the action and a follow are read from the lines a camera watches: plan the camera with View.plan"

/** The view a shot asks for, from the page as read. */
const lookAt = (s: Settings, snapshot: Snapshot, shot: Shot): Effect.Effect<View, ScriptError> => {
  if (shot === "page") return Effect.succeed(fitBox(snapshot.view, s))
  if (shot === "action") return Effect.fail(new Unreachable({ reason: FOLLOW }))
  if (isBox(shot)) return Effect.succeed(fitBox(shot, s))
  const missing = Array.findFirst(shot, (part) => Option.isNone(partBox(snapshot, part)))
  if (Option.isSome(missing)) return Effect.fail(new UnknownPart({ part: missing.value }))
  return Effect.succeed(
    Option.match(union(Array.getSomes(Array.map(shot, (part) => partBox(snapshot, part)))), {
      onNone: () => fitBox(snapshot.view, s),
      onSome: (box) => fitBox(box, s)
    })
  )
}

/** How long a move from one view to another takes: its base, longer for how far it pans and zooms. */
const lengthOf = (s: Settings, from: View, to: View): number => {
  const pan = (Math.hypot(to.x - from.x, to.y - from.y) * Math.max(from.zoom, to.zoom)) / s.frame.width
  const zoom = Math.abs(Math.log2(to.zoom / from.zoom))
  return s.base + 1000 * Math.max(pan / s.pan, zoom / s.zoom)
}

/** `share` of the way from one view to another: the middle in a straight line, the zoom on a log scale. */
const mixView = (from: View, to: View, share: number): View =>
  share <= 0 ? from : share >= 1 ? to : {
    x: lerp(from.x, to.x, share),
    y: lerp(from.y, to.y, share),
    zoom: Math.exp(lerp(Math.log(from.zoom), Math.log(to.zoom), share))
  }

const sameView = (a: View, b: View): boolean => a.x === b.x && a.y === b.y && a.zoom === b.zoom

/** One move to a state, at a length that grows with how far it goes and gives down to nothing, or a cut. */
export const moveTo = <S>(
  from: S,
  to: S,
  room: Room,
  same: boolean,
  length: number,
  join: Join<S>
): Effect.Effect<Move<S>, ScriptError> => {
  if (Option.isSome(room.by) && room.by.value !== "cut") return Effect.fail(new UnknownWay({ way: room.by.value }))
  if (same || Option.isSome(room.by)) return Effect.succeed(Moves.make(from, [Moves.key(to)]))
  return Effect.succeed(Moves.make(from, [Moves.key(to, { length: Moves.length(length, { min: 0 }), join })]))
}

/** The camera's manner: a pan and zoom along its curve, for longer the farther it goes; a cut when asked for. */
const mannerOf = (framing: Framing | undefined): Manner<View> => (from, to, room) =>
  Effect.gen(function*() {
    const s = settingsOf(framing, sizeOf(yield* (yield* Page).now))
    const join: Join<View> = {
      carries: false,
      at: (a, b, p) => Effect.succeed(mixView(a, b, s.ease(p.share)))
    }
    return yield* moveTo(from, to, room, sameView(from, to), lengthOf(s, from, to), join)
  })

/**
 * The camera as an actor: its states are views, solved from what a fact says to look at (some of the page's parts, a box,
 * the whole page), and its moves pan and zoom. The action and a follow need the lines it watches: `plan` reads them.
 */
export const camera = (framing?: Framing): Actor<View, Fact> => ({
  name: "camera",
  state: View,
  facts: Fact,
  update: (_state, fact) =>
    Effect.gen(function*() {
      const snapshot = yield* (yield* Page).now
      const s = settingsOf(framing, sizeOf(snapshot))
      return yield* Fact.match(fact, {
        LookedAt: (looked) => lookAt(s, snapshot, looked.at),
        Followed: () => Effect.fail(new Unreachable({ reason: FOLLOW }))
      })
    }),
  manner: mannerOf(framing),
  draw: () => Effect.succeed(Scene.empty(0, 0))
})

/** The view of some parts of the page, as a camera with this framing solves it: a film's first view. */
export const lookingAt = (
  parts: Array.NonEmptyReadonlyArray<string>,
  framing?: Framing
): Effect.Effect<View, ScriptError, Page> =>
  Effect.gen(function*() {
    const snapshot = yield* (yield* Page).now
    return yield* lookAt(settingsOf(framing, sizeOf(snapshot)), snapshot, parts)
  })

/** What an actor draws at a time, as a box of the page; none when it draws nothing. */
const extentAt = <R>(cast: Cast<R>, t: number): Effect.Effect<Option.Option<Box>, never, R> =>
  Effect.map(cast.scene(Math.max(0, t)), (scene) => {
    const b = Scene.extent(scene)
    return b.width === 0 && b.height === 0 && b.x === 0 && b.y === 0 ? Option.none() : Option.some(b)
  })

/** Where a move is read along to frame its path: its start, its end and between. */
const SAMPLES = [0, 0.25, 0.5, 0.75, 1] as const

/**
 * The action at `t`: each actor watched where it is, the path of its move under way or next (before `until`), and the
 * part that move's fact names.
 */
const actionAt = /*#__PURE__*/ Effect.fnUntraced(function*<R>(
  watching: ReadonlyArray<Cast<R>>,
  snapshot: Snapshot,
  t: number,
  until: number
) {
  const boxes: Array<Box> = []
  for (const cast of watching) {
    boxes.push(...Option.toArray(yield* extentAt(cast, t)))
    const next = Array.findFirst(
      cast.spans,
      (span) => Duration.toMillis(span.end) > t && Duration.toMillis(span.start) < until
    )
    if (Option.isNone(next)) continue
    const a = Math.max(t, Duration.toMillis(next.value.start))
    const b = Duration.toMillis(next.value.end)
    for (const k of SAMPLES) boxes.push(...Option.toArray(yield* extentAt(cast, lerp(a, b, k))))
    const part = next.value.part
    if (part !== undefined) boxes.push(...Option.toArray(partBox(snapshot, part)))
  }
  return union(boxes)
})

/** Each view of the action from `from` to `until`: at `from`, then a lag after each landing of an actor watched. */
const beatsOf = <R>(
  watching: ReadonlyArray<Cast<R>>,
  from: number,
  until: number,
  lag: number
): ReadonlyArray<{ readonly at: number; readonly arrive: number }> => {
  const ends = Array.dedupe(
    Array.sort(
      Array.filter(
        Array.flatMap(watching, (cast) => Array.map(cast.spans, (span) => Duration.toMillis(span.end))),
        (end) => end > from && end + lag < until
      ),
      Number.Order
    )
  )
  return [{ at: from, arrive: from }, ...Array.map(ends, (end) => ({ at: end, arrive: end + lag }))]
}

/** A followed part at `t`: an actor watched, its box averaged over its path back `smooth`; or a part of the page. */
const followAt = /*#__PURE__*/ Effect.fnUntraced(function*<R>(
  watching: ReadonlyArray<Cast<R>>,
  snapshot: Snapshot,
  part: string,
  t: number,
  smooth: number
) {
  const cast = Array.findFirst(watching, (c) => c.name === part)
  if (Option.isNone(cast)) return partBox(snapshot, part)
  const seen: Array<Box> = []
  for (const k of SAMPLES) seen.push(...Option.toArray(yield* extentAt(cast.value, t - smooth * k)))
  const n = seen.length
  if (n === 0) return Option.none<Box>()
  const mean = (read: (b: Box) => number) => Array.reduce(seen, 0, (sum, b) => sum + read(b)) / n
  return Option.some({
    x: mean((b) => b.x),
    y: mean((b) => b.y),
    width: mean((b) => b.width),
    height: mean((b) => b.height)
  })
})

/** The whole frame at `t`, as a box of the page: where the page has scrolled to then. */
const pageAt = <R>(
  snapshot: Snapshot,
  scroll: Line<number, R> | undefined,
  t: number
): Effect.Effect<Box, never, R> =>
  Effect.map(
    scroll === undefined ? Effect.succeed(snapshot.view.y) : scroll.at(Math.max(0, t)),
    (y) => ({ ...snapshot.view, y })
  )

/** Parts by name at `t`: an actor watched by its line's name, else a part of the page; none if any is unknown. */
const partsAt = /*#__PURE__*/ Effect.fnUntraced(function*<R>(
  watching: ReadonlyArray<Cast<R>>,
  snapshot: Snapshot,
  parts: ReadonlyArray<string>,
  t: number
) {
  const boxes: Array<Box> = []
  for (const part of parts) {
    const cast = Array.findFirst(watching, (c) => c.name === part)
    const box = yield* Option.match(cast, {
      onNone: () => Effect.succeed(partBox(snapshot, part)),
      onSome: (actor) => extentAt(actor, t)
    })
    if (Option.isNone(box) && Option.isNone(cast)) return Option.none<Box>()
    boxes.push(...Option.toArray(box))
  }
  return union(boxes)
})

/** A shot directed: views on times, each with the index of the written fact it came from. */
interface Directed {
  readonly entry: Entry<Fact>
  readonly source: number
}

/** A view of a shot, on a time or (untimed) after the one before. */
interface Put {
  readonly fact: Fact
  readonly at: number | undefined
}

const lookedAt = (at: Shot, by: string | undefined, id: string | undefined): Fact => ({
  _tag: "LookedAt",
  at,
  ...(by === undefined ? {} : { by }),
  ...(id === undefined ? {} : { id })
})

/** A view of `at` that keeps the fact's own way and id: the first view a shot is directed into. */
const looked = (at: Shot, from: Fact): Fact => lookedAt(at, from.by, from.id)

/** One view on a time. */
const single = (fact: Fact, at: number | undefined): ReadonlyArray<Put> => [{ fact, at }]

/** What a camera's directing reads: the lines it watches, the page and its scroll, and its settings. */
interface Directing<R> {
  readonly watching: ReadonlyArray<Cast<R>>
  readonly scroll: Line<number, R> | undefined
  readonly snapshot: Snapshot
  readonly lag: number
  readonly smooth: number
  /** The least a move of the camera takes: a follow lets go this long before the next shot. */
  readonly base: number
  /** Where the lines it watches end. */
  readonly end: number
}

/** A follow, a frame at a time from `t` until it lets go for the next shot; the part's name kept if it is unknown. */
const directFollow = /*#__PURE__*/ Effect.fnUntraced(function*<R>(
  d: Directing<R>,
  fact: Followed,
  t: number,
  time: number | undefined,
  until: number
) {
  const rate = yield* FrameRate
  const stop = globalThis.Number.isFinite(until) ? until - d.base : Math.max(d.end, t)
  const first = frameAtOrAfter(rate, t)
  const out: Array<Put> = []
  for (let f = first; f === first || frameMillis(rate, f) < stop; f++) {
    const at = f === first ? t : frameMillis(rate, f)
    const box = yield* followAt(d.watching, d.snapshot, fact.part, at, d.smooth)
    if (Option.isNone(box)) return single(lookedAt([fact.part], fact.by, fact.id), time)
    out.push(
      f === first
        ? { fact: looked(box.value, fact), at: time }
        : { fact: lookedAt(box.value, undefined, undefined), at }
    )
    if (time === undefined) break
  }
  return out
})

/** A look: the action a view a landing, the page where it has scrolled to, parts and actors as their box then. */
const directLook = /*#__PURE__*/ Effect.fnUntraced(function*<R>(
  d: Directing<R>,
  fact: LookedAt,
  t: number,
  time: number | undefined,
  until: number
) {
  const shot = fact.at
  if (shot === "page") return single(looked(yield* pageAt(d.snapshot, d.scroll, t), fact), time)
  if (isBox(shot)) return single(fact, time)
  if (shot !== "action") {
    const box = yield* partsAt(d.watching, d.snapshot, shot, t)
    return single(Option.match(box, { onNone: (): Fact => fact, onSome: (b) => looked(b, fact) }), time)
  }
  const beats = time === undefined ? [{ at: t, arrive: t }] : beatsOf(d.watching, t, until, d.lag)
  const out: Array<Put> = []
  for (const [k, beat] of beats.entries()) {
    const view = Option.getOrElse(yield* actionAt(d.watching, d.snapshot, beat.at, until), () => d.snapshot.view)
    out.push(
      k === 0 ? { fact: looked(view, fact), at: time } : { fact: lookedAt(view, undefined, undefined), at: beat.arrive }
    )
  }
  return out
})

/**
 * Directs a camera's script: the action, a follow, the whole page and the actors it watches turned into views of
 * boxes on times, read from the lines it watches at the times they hold.
 */
const direct = /*#__PURE__*/ Effect.fnUntraced(function*<R>(shots: Script<Fact>, d: Directing<R>) {
  const entries = shots.entries
  const out: Array<Directed> = []
  let said = 0
  for (const [i, entry] of entries.entries()) {
    const time = entry.at === undefined ? undefined : Duration.toMillis(entry.at)
    const t = time ?? said
    said = t
    const until = Option.match(Array.findFirst(entries.slice(i + 1), (e) => e.at !== undefined), {
      onNone: () => Infinity,
      onSome: (e) => ms(e.at ?? 0)
    })
    const fact = entry.fact
    const puts = isFollowed(fact)
      ? yield* directFollow(d, fact, t, time, until)
      : yield* directLook(d, fact, t, time, until)
    for (const put of puts) {
      out.push({
        entry: put.at === undefined ? { fact: put.fact } : { at: Duration.millis(put.at), fact: put.fact },
        source: i
      })
    }
  }
  return out
})

/** How far a shake has moved the camera at `t`, in the frame's px: every hit it answers, dying away. */
const shakeOf = (shake: Shake | undefined, hits: ReadonlyArray<{ readonly time: number; readonly force: number }>) => {
  if (shake === undefined || hits.length === 0) return () => ({ x: 0, y: 0 })
  const length = ms(shake.length)
  const most = shake.most ?? Infinity
  const w = 2 * Math.PI * shake.frequency
  return (t: number): Point =>
    Array.reduce(hits, { x: 0, y: 0 }, (sum, hit) => {
      const age = (t - hit.time) / 1000
      if (age < 0 || age * 1000 >= length) return sum
      const a = Math.min(most, shake.amount * hit.force) * (1 - (age * 1000) / length) ** 2
      // Two rates a little apart, so it never shakes along one line.
      return { x: sum.x + a * Math.sin(w * age), y: sum.y + a * Math.cos(w * 0.86 * age) }
    })
}

/** A Problem's path at a written fact: the directed fact's index taken back to the shot it came from. */
const remap = (sources: ReadonlyArray<number>) => (at: string): string => {
  const found = /^\/(\d+)(.*)$/.exec(at)
  if (found === null) return at
  const index = sources[globalThis.Number(found[1])]
  return index === undefined ? at : `/${index}${found[2] ?? ""}`
}

/**
 * Plans a film's camera: its shots directed against the lines it watches (the action at each landing, a follow a
 * frame at a time, the whole page where the page has scrolled to), planned as the camera's line from its opening
 * view, with a shake laid over it for every press with force. Its moments and Problems are at the shots written.
 */
export const plan = /*#__PURE__*/ Effect.fn("effect-diagram/View/plan")(function*<R = never>(
  shots: Script<Fact>,
  options?: CameraOptions<R>
) {
  const snapshot = yield* (yield* Page).now
  const s = settingsOf(options, sizeOf(snapshot))
  const watching = options?.watching ?? []
  const directed = yield* direct(shots, {
    watching,
    scroll: options?.scroll,
    snapshot,
    lag: options?.lag === undefined ? 0 : ms(options.lag),
    smooth: options?.smooth === undefined ? 0 : ms(options.smooth),
    base: s.base,
    end: Array.reduce(watching, 0, (most, cast) => Math.max(most, Duration.toMillis(cast.duration)))
  })
  const opening = options?.opening
  const problems: Array<Problem.Problem> = []
  let first = fitBox(yield* pageAt(snapshot, options?.scroll, 0), s)
  if (opening !== undefined && isView(opening)) first = opening
  else if (opening !== undefined) {
    const box = yield* partsAt(watching, snapshot, opening, 0)
    if (Option.isSome(box)) first = fitBox(box.value, s)
    else problems.push(Problem.make("script/unknown-part", "", "The camera opens on a part the page doesn't have."))
  }
  const line = yield* Scripts.plan(Scripts.make(Array.map(directed, (d) => d.entry)), camera(options), first)
  const sources = Array.map(directed, (d) => d.source)
  const at = remap(sources)
  const threshold = options?.shake?.threshold ?? Infinity
  const hits = Array.map(
    Array.filter(
      Array.flatMap(watching, (cast) => cast.contacts),
      (contact) => isPressed(contact.fact) && contact.force >= threshold
    ),
    (contact) => ({ time: Duration.toMillis(contact.time), force: contact.force })
  )
  const shaken = shakeOf(options?.shake, hits)
  const shakenAt = (time: Duration.Input): Effect.Effect<View> =>
    Effect.map(line.at(time), (view) => {
      const by = shaken(ms(time))
      return by.x === 0 && by.y === 0 ? view : { ...view, x: view.x - by.x / view.zoom, y: view.y - by.y / view.zoom }
    })
  return Lines.of<View, never>({
    name: line.name,
    rate: line.rate,
    duration: line.duration,
    at: shakenAt,
    draw: line.draw,
    scene: line.scene,
    point: line.point,
    moments: Array.map(line.moments, (m) => ({ ...m, fact: sources[m.fact] ?? m.fact })),
    contacts: line.contacts,
    spans: Array.map(line.spans, (span) => ({ ...span, fact: sources[span.fact] ?? span.fact })),
    problems: [...problems, ...Array.map(line.problems, (p) => ({ ...p, at: at(p.at) }))],
    states: line.states,
    keys: Array.map(line.keys, (k) => ({ ...k, fact: sources[k.fact] ?? k.fact }))
  })
})

// ── scroll ───────────────────────────────────────────────────────────────────────────────────────────

/**
 * The page's scroll as an actor (DESIGN-3 §14): its state is how far the page has scrolled, a `Scrolled` fact the
 * scroll that shows its part where the scroller is told to rest it, and its move a scroll along its curve, for longer
 * the farther it goes. The actors on the page ride it; the camera crops the frame where it has scrolled to.
 */
/** Where a part comes to rest when the page scrolls to show it. */
const scrollTo = (
  align: NonNullable<ScrollerOptions["align"]>,
  box: Box,
  scroll: number,
  frame: number,
  margin: number
) => {
  switch (align) {
    case "start":
      return box.y - margin
    case "center":
      return box.y + box.height / 2 - frame / 2
    case "end":
      return box.y + box.height + margin - frame
    case "nearest":
      return box.y - margin < scroll
        ? box.y - margin
        : box.y + box.height + margin > scroll + frame
        ? box.y + box.height + margin - frame
        : scroll
  }
}

/**
 * The page's scroll as an actor: its state is how far the page has scrolled (px from its top), a `Scrolled` fact the
 * scroll that shows its part, and its move a scroll along its curve, for longer the farther it goes.
 */
export const scroller = (options?: ScrollerOptions): Actor<number> => {
  const align = options?.align ?? "start"
  const margin = options?.margin ?? 0
  const most = options?.most ?? Infinity
  const base = options?.pace?.base === undefined ? BLEND_LENGTH : ms(options.pace.base)
  const speed = positive(options?.pace?.speed, 1500)
  const ease = curveOf(options?.pace?.curve, 1000)
  const join: Join<number> = {
    carries: false,
    at: (from, to, p) => Effect.succeed(p.share >= 1 ? to : p.share <= 0 ? from : lerp(from, to, ease(p.share)))
  }
  return {
    name: "scroll",
    state: Schema.Finite,
    facts: ScriptFact,
    update: (scroll, fact) =>
      !isScrolled(fact)
        ? Effect.fail(new UnknownFact({ fact: fact._tag }))
        : Effect.gen(function*() {
          const snapshot = yield* (yield* Page).now
          const box = partBox(snapshot, fact.to)
          if (Option.isNone(box)) return yield* new UnknownPart({ part: fact.to })
          const to = scrollTo(align, box.value, scroll, snapshot.view.height, margin)
          return Number.clamp(to, { minimum: 0, maximum: most })
        }),
    manner: (from, to, room) => moveTo(from, to, room, from === to, base + (1000 * Math.abs(to - from)) / speed, join),
    draw: () => Effect.succeed(Scene.empty(0, 0))
  }
}

/** The page at its top: a scroll's first state. */
export const top = 0
