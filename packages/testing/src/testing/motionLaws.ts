/**
 * The motion laws: a camera that shrinks a type's text past reading is reported (`cameraText`), and with less motion
 * asked for, an edit's transition cuts or cross-fades and slides nothing (`reducedCuts`), played on the TestClock.
 * And the temporal algebra's own (spec 03 §4), over values drawn from a Schema with no diagram: `AfterPrevious` is
 * associative (`afterPreviousAssociative`), frames are exact and half-open at every rate (`frameExactBoundaries`),
 * overlapping clips on one channel say so (`noSilentOverlap`), signals map and extrapolate as their modes say
 * (`extrapolationModes`), a paint-only signal is laid out once (`paintOnlySignalsPrepareOnce`), a player plays,
 * shares its frames and leaves no fiber behind (`playerLifecycleAndZeroLeak`), a camera stays in its scene and keeps
 * up with what it follows (`cameraScopeAndFollow`), clips begun together on one mark compose
 * (`concurrentTargetClip`), and a timeline as data goes through JSON and back as itself (`specSchemaRoundTrip`).
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Part from "@effect-diagram/doc/Part"
import * as Patch from "@effect-diagram/doc/Patch"
import * as Curve from "@effect-diagram/morph/Curve"
import * as Transition from "@effect-diagram/morph/Transition"
import * as FrameClock from "@effect-diagram/motion/FrameClock"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Preferences from "@effect-diagram/motion/Preferences"
import * as Signal from "@effect-diagram/motion/Signal"
import * as Film from "@effect-diagram/render/Frames"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Units from "@effect-diagram/scene/Units"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Text from "@effect-diagram/text/Text"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TestClock from "effect/testing/TestClock"
import { leakFree } from "../internal/testing/leakFree.ts"
import { broken, brokenIf, check, countedOver, given, overModelsWith } from "../internal/testing/run.ts"
import { finite, int } from "../internal/testing/schemas.ts"
import { edits } from "./edits.ts"
import { arbitrary, type CheckOptions, type LawError, type LawOptions } from "./models.ts"
import * as TestMotion from "./motion.ts"
import { near, SHOWN } from "./motionClips.ts"

export { cameraScopeAndFollow, concurrentTargetClip, noSilentOverlap, specSchemaRoundTrip } from "./motionClips.ts"

/** A camera's zoom: how much it scales the drawing (1 for none). */
const zoomOf = (camera: Scene.Matrix | undefined): number => camera === undefined ? 1 : Math.hypot(camera[0], camera[1])

/** A text's size as drawn: its font's, through the fit and every map it sits in, the camera's too (`Scene.lint`'s). */
const drawnSize = (scene: Scene.Scene, m: Scene.Text): number => {
  const t = Scene.worldTransform(scene, m)
  return m.font.size * scene.fit.scale * Math.min(Math.hypot(t[0], t[1]), Math.hypot(t[2], t[3]))
}

/** Each id a message may say `${id} is ` of: the text before each " is " in it. */
const idsSaid = (message: string): ReadonlyArray<string> =>
  Array.flatMap(
    Array.range(0, message.length),
    (at) => String.startsWith(" is ", at)(message) ? [String.slice(message, 0, at)] : []
  )

const Zoom = /*#__PURE__*/ finite(0.1, 4)

const ZoomArbitrary = /*#__PURE__*/ Arbitrary.schema(Zoom)

/**
 * A camera's small text is reported: the type's guide example and the models `arbitrary` draws, each drawn and
 * framed whole by a camera held at one zoom from 0.1 to 4 (drawn from a Schema), end at that zoom; and every text the
 * camera leaves under the look's floor (`minText`) in the frame there is one `Motion.audit` reports as `small-text` at
 * the end. Text the camera crops away whole leaves nothing to read, and the audit does not check it.
 */
export const cameraText = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  options?: LawOptions
): Effect.Effect<void, LawError, Text.TextMetrics> => {
  const minText = (options?.look ?? Look.standard).metrics.minText
  return overModelsWith("cameraText", diagram, ZoomArbitrary, 0.5, ([model, zoom]) =>
    Effect.gen(function*() {
      const { scene } = yield* Diagram.drawTotal(diagram, model, { look: options?.look })
      const timeline = Motion.timeline([
        { _tag: "Show", scene },
        { _tag: "Camera", frame: "all", duration: 300, minZoom: zoom, maxZoom: zoom }
      ])
      const last = timeline.at(timeline.duration)
      const end = Scene.placed(last)
      const k = zoomOf(last.camera)
      if (!near(k, zoom)) return yield* broken({ model, zoom }, `the camera ends at zoom ${k}, not ${zoom}`)
      // Every id the audit's small text at the end may name, read once: a mark is said when a message starts
      // `${id} is `, so the ids are the text before each " is " in those messages.
      const ids = new Set(Array.flatMap(Motion.audit(timeline, { minText }), (f) =>
        f.problem.code === "small-text" && f.end >= timeline.durationMs ? idsSaid(f.problem.message) : []))
      const said = (m: Scene.Mark) =>
        ids.has(m.id)
      const small = Array.findFirst(end.marks, (m) => {
        if (!Scene.isText(m) || !Array.some(m.lines, String.isNonEmpty) || said(m)) return false
        const size = drawnSize(end, m)
        return globalThis.Number.isFinite(size) && size < minText && inFrame(end, Scene.bounds([m]))
      })
      if (Option.isSome(small) && Scene.isText(small.value)) {
        const size = Number.round(drawnSize(end, small.value), 1)
        return yield* broken(
          { model, zoom, mark: small.value.id },
          `${small.value.id} is drawn at ${size} px at zoom ${zoom}, under ${minText}, and the audit does not say so`
        )
      }
    }), options)
}

/** Whether any of a box is inside its scene's frame: what a camera, or the scene's edge, does not crop away whole. */
const inFrame = (scene: Scene.Scene, b: Scene.Box): boolean =>
  b.x < scene.width && b.y < scene.height && b.x + b.width > 0 && b.y + b.height > 0

const sameBox = (a: Scene.Box, b: Scene.Box): boolean =>
  near(a.x, b.x) && near(a.y, b.y) && near(a.width, b.width) && near(a.height, b.height)

/** Where each mark of a scene is drawn, by id (a scene that repeats an id has each). */
const boxesOf = (scene: Scene.Scene): ReadonlyMap<string, ReadonlyArray<Scene.Box>> => {
  const out = new Map<string, Array<Scene.Box>>()
  for (const m of Scene.placed(scene).marks) {
    const boxes = out.get(m.id)
    if (boxes === undefined) out.set(m.id, [Scene.bounds([m])])
    else boxes.push(Scene.bounds([m]))
  }
  return out
}

/** Spatial index over `from`'s boxes so `~from` membership checks stay O(1) on large scenes. */
interface StoodIndex {
  readonly all: ReadonlyArray<Scene.Box>
  readonly has: (box: Scene.Box) => boolean
}

const stoodIndex = (from: ReadonlyMap<string, ReadonlyArray<Scene.Box>>): StoodIndex => {
  const all: Array<Scene.Box> = []
  const grid = new Map<string, Array<Scene.Box>>()
  for (const boxes of from.values()) {
    for (const b of boxes) {
      all.push(b)
      if (Math.abs(b.x) < 1e5 && Math.abs(b.y) < 1e5) {
        const key = `${Math.round(b.x)},${Math.round(b.y)}`
        const list = grid.get(key)
        if (list === undefined) grid.set(key, [b])
        else list.push(b)
      }
    }
  }
  const has = (box: Scene.Box): boolean => {
    if (all.length <= 32 || Math.abs(box.x) >= 1e5 || Math.abs(box.y) >= 1e5) {
      return Array.some(all, (p) => sameBox(box, p))
    }
    const rx = Math.round(box.x)
    const ry = Math.round(box.y)
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const list = grid.get(`${rx + dx},${ry + dy}`)
        if (list !== undefined && Array.some(list, (p) => sameBox(box, p))) return true
      }
    }
    return false
  }
  return { all, has }
}

/**
 * The first mark of a frame between two scenes drawn neither where it starts nor where it ends. One that leaves is
 * `from`'s, renamed `id~from` when `to` has that id too; any other is `to`'s, or `from`'s that `to` lacks (`id~n`
 * is a mark's n-th copy). A pair's earlier look is `id~from` too, by the later mark's id whatever the earlier mark's
 * own was (the reduced form pairs two marks that stand in one place and draw alike, by part, key or row when their
 * ids differ): it is drawn where the later mark is, and a mark of `from` stands there.
 */
const slid = (
  from: ReadonlyMap<string, ReadonlyArray<Scene.Box>>,
  to: ReadonlyMap<string, ReadonlyArray<Scene.Box>>,
  stood: StoodIndex,
  frame: Scene.Scene
): Option.Option<string> => {
  const at = (box: Scene.Box, places: ReadonlyArray<Scene.Box>) => Array.some(places, (p) => sameBox(box, p))
  for (const m of Scene.placed(frame).marks) {
    // A mark one of the scenes draws under this very id is itself, whatever its id ends in: a part named `~0`.
    const own = from.has(m.id) || to.has(m.id) ? m.id : String.replace(m.id, /~(from|\d+)$/, "")
    const was = from.get(own) ?? []
    const now = to.get(own) ?? []
    if (was.length + now.length === 0) return Option.some(`${m.id} is in neither scene`)
    const box = Scene.bounds([m])
    if (at(box, was) || (at(box, now) && (!String.endsWith(m.id, "~from") || stood.has(box)))) continue
    const where = Array.join(
      Array.map([box.x, box.y, box.width, box.height], (n) => `${Number.round(n, 2)}`),
      ", "
    )
    return Option.some(`${m.id} is drawn at ${where}, neither where it starts nor where it ends`)
  }
  return Option.none()
}

/**
 * Every frame a motion shows at 30 fps (five in a 150 ms fade) on a TestClock of its own, played to its end: the law runs under any runner,
 * with no clock of the caller's.
 */
const played = (motion: Transition.Transition): Effect.Effect<ReadonlyArray<Scene.Scene>> =>
  Effect.scoped(Effect.gen(function*() {
    const playing = yield* TestMotion.make(motion, { fps: 30 })
    yield* playing.advance(motion.durationMs + 100)
    return yield* playing.frames
  })).pipe(
    // @effect-diagnostics-next-line strictEffectProvide:off -- the motion's own clock: each play is an entry point
    Effect.provide(TestClock.layer())
  )

/** A model with one of its parts taken out, the first that can go: an edit that shows. */
const without = <M, E>(diagram: Diagram.Diagram<M, E>, model: M): Option.Option<M> => {
  const apply = Patch.apply(diagram)
  const parts = Array.flatMap(
    diagram.collections,
    (coll) => Array.map(Part.keyed(model, coll), ([id]) => ({ collection: coll.key, id }))
  )
  return Array.findFirst(parts, (part) => Result.getSuccess(apply(model, Patch.remove(diagram)(model, part))))
}

/**
 * Reduced motion cuts: a model and the model some random valid edits leave (`edits`), each drawn, joined by
 * `Motion.reduced(Transition.between(...))` and played by `TestMotion` on a TestClock, show in every frame each mark where
 * it is drawn in the one scene or the other (a mark that stays, one that fades out, one that fades in), never
 * between: every move is a cut or a cross-fade. The guide example is checked against itself first, then against itself
 * without one of its parts; models given (`LawOptions.models`) are each checked against itself, then each against the
 * one after it, as an edit from the one to the other. A lone model given has nothing to move to: give two. A run in
 * which no edit changed what is drawn checked nothing, and fails.
 */
export const reducedCuts = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  options?: LawOptions
): Effect.Effect<void, LawError, Text.TextMetrics> => {
  const draw = (model: M) => Effect.map(Diagram.drawTotal(diagram, model, { look: options?.look }), (d) => d.scene)
  const pairs = Arbitrary.flatMap(arbitrary(diagram), (a) =>
    Arbitrary.map(
      edits(diagram, a, { count: 3 }),
      (list) => [a, Option.match(Array.last(list), { onNone: () => a, onSome: (e) => e.model })] as const
    ))
  return countedOver("reducedCuts", diagram, options, "no edit changed a drawing, so nothing could slide", (tally) => {
    const first = given(diagram, options)
    const edited = options?.models === undefined
      ? Array.flatMap(first, (m) => Array.map(Option.toArray(without(diagram, m)), (less) => [m, less] as const))
      : Array.zip(first, Array.drop(first, 1))
    return check(
      "reducedCuts",
      options?.models === undefined ? pairs : undefined,
      [...Array.map(first, (m) => [m, m] as const), ...edited],
      ([a, b]) =>
        Effect.gen(function*() {
          const from = yield* draw(a)
          const to = yield* draw(b)
          const frames = yield* played(Motion.reduced(Transition.between(from, to, { duration: 400 })))
          const was = boxesOf(from)
          const now = boxesOf(to)
          const stood = stoodIndex(was)
          for (const [i, frame] of frames.entries()) {
            // The first and the last frame are the two scenes themselves.
            if (frame === from || frame === to) continue
            const why = slid(was, now, stood, frame)
            yield* brokenIf({ from: a, to: b, frame: i }, why)
          }
          if (!Equal.equals(from.marks, to.marks)) tally.checked += 1
        }),
      options
    )
  })
}

// ---------------------------------------------------------------------------------------------------------------
// The temporal algebra's laws (spec 03 §4): clips, positions, frames, signals and the player, over values drawn from
// a Schema, with no diagram.

const Hops = /*#__PURE__*/ Schema.Struct({
  a: /*#__PURE__*/ int(0, 400),
  b: /*#__PURE__*/ int(0, 400),
  c: /*#__PURE__*/ int(0, 400),
  o: /*#__PURE__*/ int(-300, 300),
  p: /*#__PURE__*/ int(-300, 300)
})

type Window = readonly [start: number, end: number]

/** Each hold's window in a timeline, in the order they were written. */
const holdsOf = (timeline: Motion.Timeline): ReadonlyArray<Window> =>
  Array.map(
    Array.filter(Motion.windows(timeline), (w) => String.endsWith(w.id, ":hold")),
    (w): Window => [w.start, w.end]
  )

const sameWindows = (a: ReadonlyArray<Window>, b: ReadonlyArray<Window>): boolean =>
  a.length === b.length && Array.every(a, ([s, e], i) => s === b[i]?.[0] && e === b[i]?.[1])

const said = (windows: ReadonlyArray<Window>): string => Array.join(Array.map(windows, ([s, e]) => `${s}–${e}`), ", ")

const HopsArbitrary = /*#__PURE__*/ Arbitrary.schema(Hops)

/**
 * `AfterPrevious` is associative, negative offsets too: three holds, the second and third each `o` and `p` ms into
 * the end of the one before (`m.overlap`; a negative overlap is a gap), are placed alike grouped to the left
 * (`seq([seq([a, b]), c])`), to the right (`seq([a, seq([b, c])])`) or not at all.
 */
export const afterPreviousAssociative = (options?: CheckOptions): Effect.Effect<void, LawError> =>
  check(
    "afterPreviousAssociative",
    HopsArbitrary,
    [{ a: 200, b: 100, c: 300, o: 150, p: -100 }, { a: 100, b: 50, c: 50, o: 300, p: 300 }],
    (h) =>
      Effect.gen(function*() {
        const a = Motion.hold(h.a)
        const b = Motion.hold(h.b)
        const c = Motion.hold(h.c)
        const left = holdsOf(Motion.gen(function*(m) {
          yield m.seq([m.seq([a, m.overlap(h.o, b)]), m.overlap(h.p, c)])
        }))
        const right = holdsOf(Motion.gen(function*(m) {
          yield m.seq([a, m.seq([m.overlap(h.o, b), m.overlap(h.p, c)])])
        }))
        const flat = holdsOf(Motion.gen(function*(m) {
          yield a
          yield m.overlap(h.o, b)
          yield m.overlap(h.p, c)
        }))
        if (!sameWindows(left, right) || !sameWindows(left, flat)) {
          return yield* broken(h, `grouped left ${said(left)}, right ${said(right)}, flat ${said(flat)}`)
        }
      }),
    options
  )

const RATES: ReadonlyArray<Units.Fps> = [24, 25, 30, 50, 60, [24000, 1001], [30000, 1001], [60000, 1001]]

const Frames = /*#__PURE__*/ Schema.Struct({
  rate: /*#__PURE__*/ int(0, 7), // RATES' indexes
  frame: /*#__PURE__*/ int(0, 1_000_000)
})

/** Why `Frames` films a seekable as long as frame `i`'s time `t`, or a thousandth of a ms longer, off its frames. */
const filmedOff = (frame: number, fps: Units.Fps, t: number): string | undefined => {
  const [num, den] = typeof fps === "number" ? [fps, 1] : fps
  const film = (durationMs: number) => Film.times({ durationMs, sample: () => SHOWN }, fps)
  const onEnd = film(t)
  const past = film(t + 1e-3)
  const mid = Math.floor(frame / 2)
  const exact = BigInt(mid) * 1000n * BigInt(den)
  const whole = globalThis.Number(exact / BigInt(num))
  const rest = exact % BigInt(num)
  const midAt = onEnd[mid] ?? globalThis.Number.NaN
  if (onEnd.length !== frame + 1 || onEnd[frame] !== t) {
    return `a film ${t} ms long is filmed in ${onEnd.length} frames, the last at ${onEnd[onEnd.length - 1]} ms`
  }
  if (rest === 0n ? midAt !== whole : Math.floor(midAt) !== whole) {
    return `its frame ${mid} is filmed at ${midAt} ms, not ${whole} and ${rest}/${num} ms`
  }
  if (past.length !== frame + 2 || past[frame] !== t || past[frame + 1] !== t + 1e-3) {
    return `a film a thousandth of a ms longer is filmed in ${past.length} frames, ending ${past[past.length - 1]} ms`
  }
  return undefined
}

const FramesArbitrary = /*#__PURE__*/ Arbitrary.schema(Frames)

/**
 * A frame's time is exact and its frames half-open, at every rate, the NTSC ones too: frame `i` at `num/den` fps is
 * at `i·1000·den/num` ms, a whole ms exactly when that is whole and never drifting by a frame however far in; a film
 * as long as frame `i`'s time ends on frame `i` (`i + 1` frames) and one a thousandth of a ms longer takes frame `i + 1`; and a signal
 * read at frame `i` (`Signal.atFrame`) reads that time (`Units.frameTime`, `Units.frameCount`). Filmed (`Frames.times`,
 * the times `Frames.stream` draws at), a seekable as long as frame `i`'s time has `i + 1` frames, its last at that time
 * and its middle one at its exact time, and one a thousandth of a ms longer `i + 2`, the last at its end.
 */
export const frameExactBoundaries = (options?: CheckOptions): Effect.Effect<void, LawError> =>
  check(
    "frameExactBoundaries",
    FramesArbitrary,
    [{ rate: 6, frame: 1 }, { rate: 6, frame: 30 }, { rate: 6, frame: 107_892 }, { rate: 0, frame: 0 }],
    ({ frame, rate }) =>
      Effect.gen(function*() {
        const fps = RATES[rate] ?? 30
        const [num, den] = typeof fps === "number" ? [fps, 1] : fps
        const exact = BigInt(frame) * 1000n * BigInt(den)
        const whole = exact / BigInt(num)
        const rest = exact % BigInt(num)
        const t = Units.frameTime(frame, fps)
        const at = { fps: `${num}/${den}`, frame }
        if (rest === 0n ? t !== globalThis.Number(whole) : Math.floor(t) !== globalThis.Number(whole)) {
          return yield* broken(at, `frame ${frame} is at ${t} ms, not ${whole} and ${rest}/${num} ms`)
        }
        const ends = Units.frameCount(t, fps)
        const past = Units.frameCount(t + 1e-3, fps)
        if (ends !== frame + 1 || past !== frame + 2) {
          return yield* broken(at, `a film ${t} ms long has ${ends} frames and one a thousandth of a ms longer ${past}`)
        }
        const clock = Signal.extrapolate(Signal.number(0, 0, { duration: 0 }), { right: "identity" })
        const read = Signal.atFrame(clock, frame, fps)
        if (read !== t) return yield* broken(at, `a signal read at frame ${frame} reads ${read} ms, not ${t}`)
        const filmed = filmedOff(frame, fps, t)
        if (filmed !== undefined) return yield* broken(at, filmed)
      }),
    options
  )

const Reads = /*#__PURE__*/ Schema.Struct({
  d: /*#__PURE__*/ int(1, 1000),
  from: /*#__PURE__*/ int(-100, 100),
  to: /*#__PURE__*/ int(-100, 100),
  t: /*#__PURE__*/ int(-3000, 3000)
})

/** `ease-in` carried past its ends (`Curve.Extrapolate` `extend`): its end's slope on, `x` share of the time. */
const EASE_IN = /*#__PURE__*/ Curve.fromSpec("ease-in")
const CARRIED = { left: "extend", right: "extend" } as const

/** Why a signal carried on (`extend`) does not go on as its curve, or as what a combinator is built over, does. */
const carriedOn = (r: typeof Reads.Type, line: (ms: number) => number): string | undefined => {
  const { d, from, t, to } = r
  const extend = <A>(s: Signal.Signal<A>) => Signal.extrapolate(s, { left: "extend", right: "extend" })
  const curved = extend(Signal.number(from, to, { duration: d, curve: "ease-in" })).sample(t)
  const want = from + (to - from) * EASE_IN.sample(t / d, d, CARRIED)
  if (!near(curved, want)) return `an ease-in carried on reads ${curved}, not ${want}`
  const s = Signal.number(from, to, { duration: d })
  const reads: ReadonlyArray<readonly [string, number, number]> = [
    ["a map", extend(Signal.map(s, (x) => x * 2)).sample(t), line(t) * 2],
    // Inside its own range a delay reads its source as that reads: held before the source's start.
    [
      "a delay",
      extend(Signal.delay(s, 10)).sample(t),
      Number.between(t, { minimum: 0, maximum: d + 10 }) ? s.sample(t - 10) : line(t - 10)
    ],
    ["a stretch", extend(Signal.stretch(s, 2)).sample(t), line(t / 2)],
    ["a reverse", extend(Signal.reverse(s)).sample(t), line(d - t)]
  ]
  for (const [what, got, wanted] of reads) {
    if (!near(got, wanted)) return `${what} carried on reads ${got}, not ${wanted}`
  }
  return undefined
}

/** Why a loop, or a loop of a loop, does not read the line again every `d` ms, if it does not. */
const loopsRead = (
  r: typeof Reads.Type,
  s: Signal.Signal<number>,
  line: (ms: number) => number
): string | undefined => {
  const { d, from, t } = r
  const inLoop = (n: number) => (t < 0 ? from : t >= n * d ? line(d) : line(t - Math.floor(t / d) * d))
  const reads: ReadonlyArray<readonly [string, number, number]> = [
    ["a loop of 3", Signal.loop(s, 3).sample(t), inLoop(3)],
    ["a loop of 2 looped 3 times", Signal.loop(Signal.loop(s, 2), 3).sample(t), inLoop(6)],
    ["an endless loop looped", Signal.loop(Signal.loop(s)).sample(t), inLoop(Infinity)]
  ]
  for (const [what, got, wanted] of reads) {
    if (!near(got, wanted)) return `${what} reads ${got}, not ${wanted}`
  }
  return undefined
}

const ReadsArbitrary = /*#__PURE__*/ Arbitrary.schema(Reads)

/**
 * A signal is a functor that reads outside its length as its mode says (Remotion's four): a line from `from` to `to`
 * over `d` ms, read at `t`, holds its ends (`clamp`), goes on (`extend`), reads again from the other end (`wrap`) or
 * gives the time (`identity`) past them; mapping by the identity or by two functions in turn changes nothing a
 * composite would not; and a signal reversed reads from its end, twice reversed as itself. Carried on (`extend`), a
 * curved signal (`ease-in`, whose end is steep) goes on along its curve carried on, and a map, a delay, a stretch and
 * a reverse go on as what they are built over carried on does. A loop reads the line again every `d` ms, `n` times
 * then its end; a loop of a loop of `m` and `n` reads as one of `m·n`, and a loop of an endless loop as that loop.
 */
export const extrapolationModes = (options?: CheckOptions): Effect.Effect<void, LawError> =>
  check(
    "extrapolationModes",
    ReadsArbitrary,
    [{ d: 100, from: 0, to: 10, t: -50 }, { d: 100, from: 0, to: 10, t: 250 }],
    ({ d, from, t, to }) =>
      Effect.gen(function*() {
        const line = (ms: number) => from + ((to - from) * ms) / d
        const s = Signal.number(from, to, { duration: d })
        const inside = Number.between(t, { minimum: 0, maximum: d })
        const expected: ReadonlyArray<readonly [Signal.Extrapolate, number]> = [
          ["clamp", inside ? line(t) : t < 0 ? from : to],
          ["extend", line(t)],
          ["wrap", inside ? line(t) : line(t - Math.floor(t / d) * d)],
          ["identity", inside ? line(t) : t]
        ]
        for (const [mode, want] of expected) {
          const got = Signal.extrapolate(s, { left: mode, right: mode }).sample(t)
          if (!near(got, want)) return yield* broken({ d, from, to, t, mode }, `${mode} reads ${got}, not ${want}`)
        }
        const f = (x: number) => x * 3 - 1
        const g = (x: number) => x / 2 + 7
        const once = Signal.map(s, (x) => f(g(x))).sample(t)
        const twice = Signal.map(Signal.map(s, g), f).sample(t)
        if (Signal.map(s, (x) => x).sample(t) !== s.sample(t) || !near(once, twice)) {
          return yield* broken({ d, from, to, t }, `mapping in turn reads ${twice}, not ${once}`)
        }
        const back = Number.clamp(t, { minimum: 0, maximum: d })
        const reversed = Signal.reverse(s).sample(back)
        const again = Signal.reverse(Signal.reverse(s)).sample(back)
        if (!near(reversed, s.sample(d - back)) || !near(again, s.sample(back))) {
          return yield* broken({ d, from, to, t: back }, `reversed reads ${reversed}, twice ${again}`)
        }
        const carried = carriedOn({ d, from, t, to }, line)
        if (carried !== undefined) return yield* broken({ d, from, to, t }, carried)
        const looped = loopsRead({ d, from, t, to }, s, line)
        if (looped !== undefined) return yield* broken({ d, from, to, t }, looped)
      }),
    options
  )

const Paints = /*#__PURE__*/ Schema.Struct({ d: /*#__PURE__*/ int(100, 2000), frames: /*#__PURE__*/ int(2, 40) })

const PaintsArbitrary = /*#__PURE__*/ Arbitrary.schema(Paints)

/**
 * A signal that only repaints is laid out once a timeline: a `visualSignal` whose colour runs from red to blue over
 * `d` ms, its props left to `auto`, measures its text as often as laying out its first frame alone does, however
 * many frames are read; its fill does change; and the timeline's manifest keeps `dynamic` false.
 */
export const paintOnlySignalsPrepareOnce = (options?: CheckOptions): Effect.Effect<void, LawError> =>
  check(
    "paintOnlySignalsPrepareOnce",
    PaintsArbitrary,
    [{ d: 600, frames: 12 }],
    ({ d, frames }) =>
      Effect.gen(function*() {
        let calls = 0
        const measure: Text.Measure = (run) => {
          calls++
          return Text.measureBuiltin(run)
        }
        const signal = Signal.color("#d03030", "#3050d0", { duration: d })
        const drawn = (fill: string) =>
          Visual.row([Visual.rect({ width: 40, height: 20, fill }), Visual.text("paint", { fill })])
        const alone = yield* Effect.exit(Visual.prepare(drawn(signal.sample(0)), { measure }))
        const once = calls
        calls = 0
        const made = yield* Effect.exit(Motion.visualSignal(signal, drawn, { measure }))
        if (Exit.isFailure(alone) || Exit.isFailure(made)) {
          return yield* broken({ d, frames }, "the visual did not lay out")
        }
        const clip = made.value
        const timeline = Motion.gen(function*() {
          yield Motion.show(Scene.empty(200, 100))
          yield clip
        })
        const first = timeline.sample(0)
        const fills = new Set<string>()
        for (let i = 0; i <= frames; i++) {
          const scene = timeline.sample((timeline.durationMs * i) / frames)
          for (const m of scene.marks) {
            if (Scene.isRect(m) && typeof m.paint?.fill === "string") {
              fills.add(m.paint.fill)
            }
          }
        }
        if (once === 0 || calls !== once) {
          return yield* broken({ d, frames }, `${calls} measures for ${frames + 1} frames, ${once} for one`)
        }
        if (fills.size < 2) return yield* broken({ d, frames, marks: first.marks.length }, `the fill never changes`)
        if (timeline.manifest().dynamic) return yield* broken({ d, frames }, "a paint-only signal made it dynamic")
      }),
    options
  )

const Plays = /*#__PURE__*/ Schema.Struct({
  first: /*#__PURE__*/ int(1, 400),
  paused: /*#__PURE__*/ int(1, 200),
  seek: /*#__PURE__*/ int(100, 500),
  rate: /*#__PURE__*/ int(1, 4),
  reduced: /*#__PURE__*/ int(2, 50),
  more: /*#__PURE__*/ int(2, 150)
})
type Plays = typeof Plays.Type

const moved = (scene: Scene.Scene, x: number): Scene.Scene => ({
  ...scene,
  marks: Array.map(scene.marks, (m) => (Scene.isRect(m) ? { ...m, x } : m))
})

/** Where the square of a frame is: its `x`. */
const squareX = (scene: Scene.Scene | undefined): number => {
  const a = Array.findFirst(scene?.marks ?? [], Scene.isRect)
  return Option.match(a, { onNone: () => globalThis.Number.NaN, onSome: (m) => m.x })
}

/** How fast the square moves a second on the clock between two frames 1 ms apart. */
const speedOver = (from: Scene.Scene | undefined, to: Scene.Scene | undefined): number =>
  (squareX(to) - squareX(from)) * 1000

/** Lets the subscribers take what was published. */
const drain = /*#__PURE__*/ Effect.forEach(/*#__PURE__*/ Array.range(1, 4), () => Effect.yieldNow, {
  concurrency: 1,
  discard: true
})

/**
 * A player whose scope closes before it settles ends `awaitSettled` (it will never settle): why, if it does not.
 */
const awaitsClose = /*#__PURE__*/ Effect.gen(function*() {
  const scope = yield* Scope.make()
  const player = yield* Motion.player(Motion.hold(1000)).pipe(Scope.provide(scope))
  const waiting = yield* Effect.forkChild(player.awaitSettled)
  yield* TestClock.adjust(10)
  yield* Scope.close(scope, Exit.void)
  yield* drain
  return waiting.pollUnsafe() === undefined ? "awaitSettled still waits once its scope closed" : undefined
})

/**
 * The player's run: appended to, played, paused, sought, sped up or slowed, reduced motion turned on and off while
 * it plays, and interrupted mid-move by a scene that keeps the square where it is, with no reduced motion, so the
 * interrupt carries the square's velocity: on a 1000 fps clock, the square moves as fast in the millisecond after the
 * cut as in the one before (within the impulse's decay, `e^(−22.5 · 0.002)`, and 5%); then it settles there.
 */
const playerRun = (p: Plays, reducedMotion: SubscriptionRef.SubscriptionRef<boolean>) =>
  Effect.gen(function*() {
    const scope = yield* Scope.make()
    const player = yield* Motion.player(Motion.show(SHOWN), { autoplay: false }).pipe(Scope.provide(scope))
    const seen: [Array<Scene.Scene>, Array<Scene.Scene>] = [[], []]
    const listeners = yield* Effect.forEach(
      seen,
      (into) => Effect.forkChild(Stream.runForEach(player.frames, (s) => Effect.sync(() => into.push(s)))),
      { concurrency: 1 }
    )
    yield* Effect.yieldNow
    yield* player.append(Motion.show(moved(SHOWN, 120), { duration: 1000 }))
    yield* player.play
    yield* TestClock.adjust(p.first)
    yield* player.pause
    const held = (yield* SubscriptionRef.get(player.state)).timeMs
    yield* TestClock.adjust(p.paused)
    const after = yield* SubscriptionRef.get(player.state)
    if (after.timeMs !== held || after.status !== "paused") {
      return yield* broken(p, `paused at ${held} ms, ${after.status} at ${after.timeMs} ms`)
    }
    yield* player.seek(p.seek)
    const sought = yield* SubscriptionRef.get(player.state)
    if (sought.timeMs !== Math.min(p.seek, sought.durationMs)) {
      return yield* broken(p, `sought ${p.seek} ms, at ${sought.timeMs} ms`)
    }
    yield* player.setRate(p.rate / 2)
    yield* player.play
    yield* SubscriptionRef.set(reducedMotion, true)
    yield* TestClock.adjust(p.reduced)
    yield* SubscriptionRef.set(reducedMotion, false)
    yield* TestClock.adjust(p.more)
    yield* drain
    const [one, two] = seen
    const prev = one.at(-2)
    const now = one.at(-1)
    const here = moved(SHOWN, squareX(now))
    yield* player.interrupt(Motion.show(here, { duration: 400 }))
    yield* TestClock.adjust(1)
    yield* drain
    const before = speedOver(prev, now)
    const carried = speedOver(now, one.at(-1))
    if (!(Math.abs(before) > 1) || !(Math.abs(carried - before * Math.exp(-0.045)) <= 0.05 * Math.abs(before))) {
      return yield* broken(p, `the square moves ${before} px/s before the interrupt and ${carried} px/s after`)
    }
    yield* TestClock.adjust(2000)
    yield* player.awaitSettled
    yield* drain
    yield* Scope.close(scope, Exit.void)
    yield* Effect.forEach(listeners, (f) => Fiber.join(f), { concurrency: 1 })
    if (one.length < 2 || one.length !== two.length || !Array.every(one, (s, i) => s === two[i])) {
      return yield* broken(p, `the subscribers saw ${one.length} and ${two.length} frames, not the same ones`)
    }
    if (squareX(Option.getOrUndefined(Array.last(one))) !== squareX(here)) {
      return yield* broken(p, "the last frame is not the interrupting scene")
    }
    const unclosed = yield* awaitsClose
    if (unclosed !== undefined) return yield* broken(p, unclosed)
  }).pipe(
    Effect.provideService(Preferences.Preferences, Preferences.Preferences.of({ reducedMotion })),
    // A clock of 1000 frames a second: a frame each ms, so a velocity reads over 1 ms.
    Effect.provideService(FrameClock.FrameClock, FrameClock.paced(1000))
  )

const PlaysArbitrary = /*#__PURE__*/ Arbitrary.schema(Plays)

/**
 * A player lives and ends with its scope: on its own TestClock, with two subscribers to its frames, a player of a
 * scene is appended to, played, paused (its time held while the clock runs), sought, sped up or slowed, has reduced
 * motion turned on and off while it plays, is interrupted mid-move with its velocity carried (asserted, not only
 * drawn), and settles; both subscribers see the same frames, ending on the interrupting scene; a player whose scope
 * closes before it settles ends `awaitSettled`; and once the scopes close, `FiberDiagnostics` finds no fiber they
 * started left.
 */
export const playerLifecycleAndZeroLeak = (options?: CheckOptions): Effect.Effect<void, LawError> =>
  check(
    "playerLifecycleAndZeroLeak",
    PlaysArbitrary,
    [{ first: 120, paused: 80, seek: 300, rate: 2, reduced: 20, more: 100 }],
    (p) =>
      Effect.gen(function*() {
        const reducedMotion = yield* SubscriptionRef.make(false)
        const { left, started } = yield* leakFree(playerRun(p, reducedMotion))
        if (started === 0) return yield* broken(p, "no fiber was seen: the diagnostics watched nothing")
        if (left > 0) return yield* broken(p, `${left} of ${started} fibers left running once the scope closed`)
      }).pipe(
        // @effect-diagnostics-next-line strictEffectProvide:off -- the player's own clock: each play is an entry point
        Effect.provide(TestClock.layer())
      ),
    options
  )
