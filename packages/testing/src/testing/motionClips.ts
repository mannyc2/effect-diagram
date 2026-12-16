/**
 * The motion laws of clips together (spec 03 §4): no overlap of two clips on one channel is silent
 * (`noSilentOverlap`), a camera stays in its scene and keeps up with what it
 * follows (`cameraScopeAndFollow`), clips begun together on one mark compose (`concurrentTargetClip`), and a timeline
 * as data goes through JSON and back as itself (`specSchemaRoundTrip`). Over values drawn from a Schema, with no
 * diagram; `MotionLaws` gives them.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Motion from "@effect-diagram/motion/Motion"
import type * as Position from "@effect-diagram/motion/Position"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Inspectable from "effect/Inspectable"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { broken, check } from "../internal/testing/run.ts"
import type { LawResult } from "./law.ts"
import type { LawOptions } from "./models.ts"

/** Equal to a millionth of their size: what a map's rounding leaves. */
export const near = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-6 * (1 + Math.abs(a) + Math.abs(b))

/** A whole number from `minimum` to `maximum`, as a Schema to draw from. */
export const int = (minimum: number, maximum: number) => Schema.Int.check(Schema.isBetween({ minimum, maximum }))

/** A scene of one square, `a`: what the clip laws show. */
export const SHOWN: Scene.Scene = /*#__PURE__*/ Scene.overlay(/*#__PURE__*/ Scene.empty(200, 100), [{
  _tag: "Rect",
  id: "a",
  role: "node",
  x: 20,
  y: 20,
  width: 40,
  height: 40
}])

/** A spec as JSON, and back: built once. */
const encodeSpec = /*#__PURE__*/ Schema.encodeUnknownEffect(/*#__PURE__*/ Schema.fromJsonString(Motion.SpecSchema))
const decodeSpec = /*#__PURE__*/ Schema.decodeUnknownEffect(/*#__PURE__*/ Schema.fromJsonString(Motion.SpecSchema))

/** A scene as JSON: built once. */
const encodeScene = /*#__PURE__*/ Schema.encodeUnknownEffect(/*#__PURE__*/ Schema.fromJsonString(Scene.Schema))

/** A value in one line. */
const shown = (u: unknown): string => Inspectable.toStringUnknown(u)

/** Where mark `a`'s middle is drawn: its box's middle through every map it sits in, the camera's too. */
const drawnMiddle = (scene: Scene.Scene): Scene.Point | undefined => {
  const mark = Option.getOrUndefined(Array.findFirst(scene.marks, (m) => m.id === "a"))
  if (mark === undefined) return undefined
  const box = Scene.bounds([mark])
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  const t = Scene.worldTransform(scene, mark)
  return { x: t[0] * x + t[2] * y + t[4], y: t[1] * x + t[3] * y + t[5] }
}

const samePoint = (a: Scene.Point | undefined, b: Scene.Point | undefined): boolean =>
  a !== undefined && b !== undefined && Math.abs(a.x - b.x) <= 1e-6 * (1 + Math.abs(a.x)) &&
  Math.abs(a.y - b.y) <= 1e-6 * (1 + Math.abs(a.y))

const sameMatrix = (a: Scene.Matrix | undefined, b: Scene.Matrix | undefined): boolean =>
  a === undefined || b === undefined
    ? a === b
    : Array.every(a, (v, i) => near(v, b[i] ?? globalThis.Number.NaN))

/** The scene a timeline ends on. */
const lastOf = (timeline: Motion.Timeline): Scene.Scene => timeline.sample(timeline.durationMs)

const Cameras = /*#__PURE__*/ Schema.Struct({
  zoom: /*#__PURE__*/ int(15, 40), // tenths: 1.5 to 4
  d: /*#__PURE__*/ int(50, 600),
  t: /*#__PURE__*/ int(1, 600),
  dx: /*#__PURE__*/ int(-60, 60)
})

/**
 * A camera stays in its scene, and one that follows keeps up (spec 03 §4.5): a mark framed at a zoom and its scene
 * shown again ends with no camera at all, unless the show says `preserveCamera`, which ends on the camera as it was
 * where it came to rest; and a mark moved `dx` while a camera follows it is drawn, at the end, where a still mark
 * framed at that zoom is, while a camera that only framed it where it started lets it slide away.
 */
export const cameraScopeAndFollow = (options?: LawOptions): Effect.Effect<LawResult> =>
  check(
    "cameraScopeAndFollow",
    Arbitrary.schema(Cameras),
    [{ zoom: 20, d: 300, t: 200, dx: 40 }, { zoom: 40, d: 50, t: 1, dx: -60 }],
    ({ d, dx, t, zoom }) =>
      Effect.gen(function*() {
        const at = { zoom: zoom / 10, d, t, dx }
        const framed = (preserveCamera: boolean) =>
          Motion.gen(function*() {
            yield Motion.show(SHOWN)
            yield Motion.camera({ focus: "a", zoom: zoom / 10, duration: d })
            yield Motion.show(SHOWN, { duration: t, preserveCamera })
          })
        const fresh = lastOf(framed(false)).camera
        if (fresh !== undefined && !sameMatrix(fresh, [1, 0, 0, 1, 0, 0])) {
          return yield* broken(at, `a camera framed before a show is still there after it: ${shown(fresh)}`)
        }
        const kept = framed(true)
        const rested = kept.sample(d)
        if (!sameMatrix(lastOf(kept).camera, rested.camera)) {
          return yield* broken(
            at,
            `preserveCamera ended on ${shown(lastOf(kept).camera)}, not the camera at rest ${shown(rested.camera)}`
          )
        }
        const moving = (follow: boolean) =>
          Motion.gen(function*(m) {
            yield Motion.show(SHOWN)
            yield m.all([
              Motion.animate("a", [{ pose: { x: 0 } }, { pose: { x: dx } }], { duration: d }),
              Motion.camera(
                follow ? { follow: "a", zoom: zoom / 10, duration: d } : { focus: "a", zoom: zoom / 10, duration: d }
              )
            ])
          })
        const still = drawnMiddle(lastOf(Motion.gen(function*() {
          yield Motion.show(SHOWN)
          yield Motion.camera({ focus: "a", zoom: zoom / 10, duration: d })
        })))
        const followed = drawnMiddle(lastOf(moving(true)))
        if (!samePoint(followed, still)) {
          return yield* broken(
            at,
            `a followed mark ends drawn at ${Inspectable.toStringUnknown(followed)}, a still one at ${
              Inspectable.toStringUnknown(still)
            }`
          )
        }
        const left = drawnMiddle(lastOf(moving(false)))
        if (Math.abs(dx) >= 1 && samePoint(left, still)) {
          return yield* broken(at, "a camera that only framed the mark where it started kept it in place as it moved")
        }
      }),
    options
  )

/** Mark `a` as it ends: how far right it moved and how opaque it is, through its own pose and every group it sits in. */
const endOf = (scene: Scene.Scene): { readonly x: number; readonly opacity: number } => {
  const mark = Option.getOrUndefined(Array.findFirst(scene.marks, (m) => m.id === "a"))
  let x = mark?.pose?.x ?? 0
  let opacity = 1
  let id = mark?.group
  for (let hops = 0; id !== undefined && hops < 64; hops++) {
    const group = Option.getOrUndefined(Array.findFirst(scene.groups ?? [], (g) => g.id === id))
    x += group?.pose?.x ?? 0
    opacity *= group?.opacity ?? 1
    id = group?.parent
  }
  return { x, opacity }
}

const Together = /*#__PURE__*/ Schema.Struct({
  n: /*#__PURE__*/ int(2, 3),
  d: /*#__PURE__*/ int(1, 500),
  dx: /*#__PURE__*/ int(-80, 80)
})

/**
 * Clips that start together on one mark compose (spec 03 §4.5): `n` of them, each on a channel of its own (a move,
 * a fade, a blur), all begun at once, each keep a window of their own under an id never given twice, all starting
 * at the same time, say no overlap, and the end shows each one's last keyframe; the same clip given twice, adding to
 * itself, is two clips, not one, and the mark ends moved twice as far.
 */
export const concurrentTargetClip = (options?: LawOptions): Effect.Effect<LawResult> =>
  check(
    "concurrentTargetClip",
    Arbitrary.schema(Together),
    [{ n: 3, d: 200, dx: 30 }, { n: 2, d: 1, dx: -80 }],
    ({ d, dx, n }) =>
      Effect.gen(function*() {
        const at = { n, d, dx }
        const all: ReadonlyArray<Motion.Clip> = [
          Motion.animate("a", [{ pose: { x: 0 } }, { pose: { x: dx } }], { duration: d }),
          Motion.animate("a", [{ opacity: 1 }, { opacity: 0.5 }], { duration: d + 10 }),
          Motion.animate("a", [{ blur: 0 }, { blur: 2 }], { duration: d + 20 })
        ]
        const clips = Array.take(all, n)
        const timeline = Motion.gen(function*(m) {
          yield Motion.show(SHOWN)
          yield m.all(clips)
        })
        const windows = Array.filter(Motion.windows(timeline), (w) => String.endsWith(w.id, ":animate"))
        const ids = new Set(Array.map(windows, (w) => w.id))
        if (windows.length !== n || ids.size !== n) {
          return yield* broken(at, `${n} clips begun together kept ${windows.length} windows under ${ids.size} ids`)
        }
        if (!Array.every(windows, (w) => w.start === windows[0]?.start)) {
          return yield* broken(
            at,
            `clips begun together start at ${Array.join(Array.map(windows, (w) => `${w.start}`), ", ")}`
          )
        }
        const overlaps = Array.filter(timeline.problems, (p) => p.code === "motion/overlap")
        if (overlaps.length > 0) return yield* broken(at, `${overlaps.length} overlap problems on separate channels`)
        const end = endOf(lastOf(timeline))
        if (!near(end.x, dx) || !near(end.opacity, 0.5)) {
          return yield* broken(at, `the mark ends moved ${end.x} at opacity ${end.opacity}: not ${dx} and 0.5`)
        }
        const twice = Motion.animate("a", [{ pose: { x: 0 } }, { pose: { x: dx } }], { duration: d, composite: "add" })
        const doubled = Motion.gen(function*(m) {
          yield Motion.show(SHOWN)
          yield m.all([twice, twice])
        })
        const pair = Array.filter(Motion.windows(doubled), (w) => String.endsWith(w.id, ":animate"))
        if (pair.length !== 2 || pair[0]?.id === pair[1]?.id) {
          return yield* broken(
            at,
            `one clip given twice kept ${pair.length} windows: ${Array.join(Array.map(pair, (w) => w.id), ", ")}`
          )
        }
        const moved = endOf(lastOf(doubled)).x
        if (!near(moved, 2 * dx)) {
          return yield* broken(at, `one adding clip given twice moved the mark ${moved}, not ${2 * dx}`)
        }
      }),
    options
  )

const Specs = /*#__PURE__*/ Schema.Struct({
  clips: /*#__PURE__*/ Schema.Array(
    /*#__PURE__*/ Schema.Struct({
      kind: /*#__PURE__*/ int(0, 6),
      d: /*#__PURE__*/ int(0, 800),
      v: /*#__PURE__*/ int(-100, 100),
      at: /*#__PURE__*/ int(0, 6)
    })
  ).check(/*#__PURE__*/ Schema.isMaxLength(6)),
  narrated: Schema.Boolean
})

const PRESETS = ["pulse", "shake", "float", "tilt", "highlight"] as const

/** A clip as data, from the drawn kind, length and value. */
const clipSpecOf = (kind: number, d: number, v: number): Motion.ClipSpec => {
  switch (kind) {
    case 0:
      return { _tag: "Hold", duration: d }
    case 1:
      return { _tag: "Animate", target: "a", keyframes: [{ opacity: 1 }, { opacity: Math.abs(v) / 100 }], duration: d }
    case 2:
      return { _tag: "Emphasis", target: ["a"], preset: PRESETS[Math.abs(v) % PRESETS.length] ?? "pulse", duration: d }
    case 3:
      return {
        _tag: "Camera",
        focus: "a",
        zoom: 1 + Math.abs(v) / 50,
        duration: d,
        ...(v % 2 === 0 ? {} : { mode: v > 0 ? "van-wijk-nuij" : "log-zoom", rho: 1 + Math.abs(v) / 100 })
      }
    case 4:
      return { _tag: "Label", name: `l${v}` }
    case 5:
      return { _tag: "Reveal", target: "a", duration: d, stagger: Math.abs(v) }
    default:
      return { _tag: "All", clips: [{ _tag: "Hold", duration: d }, { _tag: "Spotlight", target: "a", duration: d }] }
  }
}

/** A clip's place as data, from the drawn kind and value. */
const positionOf = (at: number, v: number): Position.Position | undefined =>
  at === 0
    ? undefined
    : at === 1
    ? { _tag: "AfterPrevious", offsetMs: v }
    : at === 2
    ? { _tag: "WithPrevious", offsetMs: v }
    : at === 3
    ? { _tag: "AtEnd", offsetMs: Math.abs(v) }
    : at === 4
    ? { _tag: "Absolute", atMs: Math.abs(v) * 3 }
    : at === 5
    ? { _tag: "Percent", of: "previous", percent: Math.abs(v) }
    : { _tag: "AtLabel", label: "start", offsetMs: v }

/**
 * A timeline as data goes through JSON and back as itself (spec 03 §4.6): specs drawn from a Schema (holds, fades,
 * emphases, cameras, labels, reveals and groups, each at a place of every kind, with narration or not, after a shown
 * scene), encoded with `Motion.SpecSchema`, written as JSON, read back and decoded, encode to the same JSON, and the
 * timeline compiled from what came back (`Motion.fromSpec`) has the same length, windows and labels, and draws the
 * same scene at its start, middle and end.
 */
export const specSchemaRoundTrip = (options?: LawOptions): Effect.Effect<LawResult> =>
  check(
    "specSchemaRoundTrip",
    Arbitrary.schema(Specs),
    [
      { clips: [{ kind: 1, d: 300, v: 40, at: 0 }, { kind: 3, d: 200, v: 50, at: 2 }], narrated: true },
      { clips: [{ kind: 4, d: 0, v: 7, at: 0 }, { kind: 6, d: 100, v: -3, at: 6 }], narrated: false }
    ],
    ({ clips, narrated }) =>
      Effect.gen(function*() {
        const spec: Motion.Spec = {
          clips: [
            { clip: { _tag: "Show", scene: SHOWN } },
            { clip: { _tag: "Label", name: "start" } },
            ...Array.map(clips, (c) => {
              const position = positionOf(c.at, c.v)
              return { clip: clipSpecOf(c.kind, c.d, c.v), ...(position === undefined ? {} : { position }) }
            })
          ],
          ...(narrated ? { narration: [{ word: "here", time: 120 }] } : {})
        }
        const through = <A>(e: Effect.Effect<A, Schema.SchemaError>) =>
          Effect.mapError(e, (x) => ({ at: { clips, narrated }, message: `the spec did not go through: ${x.message}` }))
        const json = yield* through(encodeSpec(spec))
        const back = yield* through(decodeSpec(json))
        const again = yield* through(encodeSpec(back))
        if (again !== json) return yield* broken({ clips, narrated }, `the spec came back as other JSON: ${again}`)
        const a = Motion.fromSpec(spec)
        const b = Motion.fromSpec(back)
        const said = (t: Motion.Timeline) =>
          `${t.durationMs} ms; ${
            Array.join(Array.map(Motion.windows(t), (w) => `${w.id} ${w.start}–${w.end}`), ", ")
          }; ${Array.join(Array.map([...t.labels], ([name, ms]) => `${name} ${ms}`), ", ")}`
        if (said(a) !== said(b)) {
          return yield* broken({ clips, narrated }, `compiled back as ${said(b)}, not ${said(a)}`)
        }
        for (const time of [0, a.durationMs / 2, a.durationMs]) {
          const drawn = yield* through(encodeScene(a.sample(time)))
          const redrawn = yield* through(encodeScene(b.sample(time)))
          if (drawn !== redrawn) {
            return yield* broken({ clips, narrated, time }, "the timeline read back draws another scene")
          }
        }
      }),
    options
  )

const Overlaps = /*#__PURE__*/ Schema.Struct({ d: /*#__PURE__*/ int(50, 500), o: /*#__PURE__*/ int(0, 700) })

/**
 * No overlap is silent: two fades of one mark's opacity, the second `o` ms after the first starts, give a
 * `motion/overlap` problem exactly when they overlap, unless the second says what wins (`overwrite: "auto"` or
 * `"all"`) or adds to the first (`composite: "add"`).
 */
export const noSilentOverlap = (options?: LawOptions): Effect.Effect<LawResult> =>
  check(
    "noSilentOverlap",
    Arbitrary.schema(Overlaps),
    [{ d: 300, o: 100 }, { d: 300, o: 300 }],
    ({ d, o }) =>
      Effect.gen(function*() {
        const fade = (more?: { readonly composite?: Motion.Composite; readonly overwrite?: Motion.Overwrite }) =>
          Motion.animate("a", [{ opacity: 0 }, { opacity: 1 }], { duration: d, ...more })
        const problems = (second: Motion.Clip) =>
          Array.filter(
            Motion.gen(function*(m) {
              yield Motion.show(SHOWN)
              yield fade()
              yield m.withPrev(second, o)
            }).problems,
            (p) => p.code === "motion/overlap"
          ).length
        const overlapping = o < d
        const plain = problems(fade())
        if ((plain > 0) !== overlapping) {
          return yield* broken({ d, o }, `${plain} overlap problems for fades ${o} ms apart, ${d} ms long`)
        }
        const declared: ReadonlyArray<Parameters<typeof fade>[0]> = [
          { overwrite: "auto" },
          { overwrite: "all" },
          { composite: "add" }
        ]
        for (const more of declared) {
          const n = problems(fade(more))
          if (n > 0) return yield* broken({ d, o, more }, `${n} overlap problems though the second fade says what wins`)
        }
      }),
    options
  )
