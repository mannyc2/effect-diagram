/**
 * The motion laws: a camera that shrinks a type's text past reading is reported (`cameraText`), and with less motion
 * asked for, an edit's transition cuts or cross-fades and slides nothing (`reducedCuts`), played on the TestClock.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Transition from "@effect-diagram/morph/Transition"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as TestClock from "effect/testing/TestClock"
import { broken, check, given, overModelsWith } from "../internal/testing/run.ts"
import { edits } from "./edits.ts"
import type { LawResult } from "./law.ts"
import { arbitrary, type LawOptions } from "./models.ts"
import * as TestMotion from "./motion.ts"

/** Equal to a millionth of their size: what a map's rounding leaves. */
const near = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-6 * (1 + Math.abs(a) + Math.abs(b))

/** A camera's zoom: how much it scales the drawing (1 for none). */
const zoomOf = (camera: Scene.Matrix | undefined): number => camera === undefined ? 1 : Math.hypot(camera[0], camera[1])

/** A text's size as drawn: its font's, through the fit and every map it sits in, the camera's too (`Scene.lint`'s). */
const drawnSize = (scene: Scene.Scene, m: Scene.Text): number => {
  const t = Scene.worldTransform(scene, m)
  return m.font.size * scene.fit.scale * Math.min(Math.hypot(t[0], t[1]), Math.hypot(t[2], t[3]))
}

const Zoom = /*#__PURE__*/ Schema.Finite.check(/*#__PURE__*/ Schema.isBetween({ minimum: 0.1, maximum: 4 }))

/**
 * A camera's small text is reported: the type's guide example and the models `arbitrary` draws, each drawn and
 * framed whole by a camera held at one zoom from 0.1 to 4 (drawn from a Schema), end at that zoom; and every text the
 * camera leaves under the look's floor (`minText`) there is one `Motion.audit` reports as `small-text` at the end.
 */
export const cameraText = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  options?: LawOptions
): Effect.Effect<LawResult, never, Text.TextMetrics> => {
  const minText = (options?.look ?? Look.standard).metrics.minText
  return overModelsWith("cameraText", diagram, Arbitrary.schema(Zoom), 0.5, ([model, zoom]) =>
    Effect.gen(function*() {
      const { scene } = yield* Diagram.drawTotal(diagram, model, { look: options?.look })
      const timeline = Motion.timeline([
        { _tag: "Show", scene },
        { _tag: "Camera", frame: "all", duration: 300, minZoom: zoom, maxZoom: zoom }
      ])
      const end = timeline.at(timeline.duration)
      const k = zoomOf(end.camera)
      if (!near(k, zoom)) return yield* broken({ model, zoom }, `the camera ends at zoom ${k}, not ${zoom}`)
      const found = Motion.audit(timeline, { minText })
      const said = (m: Scene.Mark) =>
        Array.some(found, (f) =>
          f.problem.code === "small-text" && f.end >= timeline.duration &&
          String.startsWith(f.problem.message, `${m.id} is `))
      const small = Array.findFirst(end.marks, (m) => {
        if (m._tag !== "Text" || !Array.some(m.lines, String.isNonEmpty)) return false
        const size = drawnSize(end, m)
        return globalThis.Number.isFinite(size) && size < minText && !said(m)
      })
      if (Option.isSome(small) && small.value._tag === "Text") {
        const size = Number.round(drawnSize(end, small.value), 1)
        return yield* broken(
          { model, zoom, mark: small.value.id },
          `${small.value.id} is drawn at ${size} px at zoom ${zoom}, under ${minText}, and the audit does not say so`
        )
      }
    }), options)
}

/** Where a mark is drawn in a scene: its pose, its groups' maps and the camera applied (`Scene.worldTransform`). */
const drawnBox = (scene: Scene.Scene, m: Scene.Mark): Scene.Box => {
  if (m.group === undefined && m.pose === undefined && scene.camera === undefined) return Scene.bounds([m])
  const { group: _group, pose: _pose, ...own } = m
  return Scene.bounds([{ ...own, transform: Scene.worldTransform(scene, m) }])
}

const sameBox = (a: Scene.Box, b: Scene.Box): boolean =>
  near(a.x, b.x) && near(a.y, b.y) && near(a.width, b.width) && near(a.height, b.height)

/** Where each mark of a scene is drawn, by id (a scene that repeats an id has each). */
const boxesOf = (scene: Scene.Scene): ReadonlyMap<string, ReadonlyArray<Scene.Box>> => {
  const out = new Map<string, Array<Scene.Box>>()
  for (const m of scene.marks) {
    const boxes = out.get(m.id)
    if (boxes === undefined) out.set(m.id, [drawnBox(scene, m)])
    else boxes.push(drawnBox(scene, m))
  }
  return out
}

/**
 * The first mark of a frame between two scenes drawn neither where it starts nor where it ends. One that leaves is
 * `from`'s, renamed `id~from` when `to` has that id too; any other is `to`'s, or `from`'s that `to` lacks (`id~n`
 * is a mark's n-th copy).
 */
const slid = (
  from: ReadonlyMap<string, ReadonlyArray<Scene.Box>>,
  to: ReadonlyMap<string, ReadonlyArray<Scene.Box>>,
  frame: Scene.Scene
): Option.Option<string> =>
  Array.findFirst(
    Array.map(frame.marks, (m) => {
      const own = String.replace(m.id, /~(from|\d+)$/, "")
      const was = from.get(own) ?? []
      const places = String.endsWith(m.id, "~from") ? was : [...(to.get(own) ?? []), ...was]
      const box = drawnBox(frame, m)
      if (places.length === 0) return Option.some(`${m.id} is in neither scene`)
      if (Array.some(places, (p) => sameBox(box, p))) return Option.none()
      const at = Array.join(
        Array.map([box.x, box.y, box.width, box.height], (n) => `${Number.round(n, 2)}`),
        ", "
      )
      return Option.some(`${m.id} is drawn at ${at}, neither where it starts nor where it ends`)
    }),
    Option.isSome
  ).pipe(Option.flatten)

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

/**
 * Reduced motion cuts: a model and the model some random valid edits leave (`edits`), each drawn, joined by
 * `Motion.reduced(Transition.between(...))` and played by `TestMotion` on a TestClock, show in every frame each mark where
 * it is drawn in the one scene or the other (a mark that stays, one that fades out, one that fades in), never
 * between: every move is a cut or a cross-fade. The guide example is checked against itself first.
 */
export const reducedCuts = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  options?: LawOptions
): Effect.Effect<LawResult, never, Text.TextMetrics> => {
  const draw = (model: M) => Effect.map(Diagram.drawTotal(diagram, model, { look: options?.look }), (d) => d.scene)
  const pairs = Arbitrary.flatMap(arbitrary(diagram), (a) =>
    Arbitrary.map(
      edits(diagram, a, { count: 3 }),
      (list) => [a, Option.match(Array.last(list), { onNone: () => a, onSome: (e) => e.model })] as const
    ))
  return check(
    "reducedCuts",
    options?.models === undefined ? pairs : undefined,
    Array.map(given(diagram, options), (m) => [m, m] as const),
    ([a, b]) =>
      Effect.gen(function*() {
        const [from, to] = [yield* draw(a), yield* draw(b)]
        const frames = yield* played(Motion.reduced(Transition.between(from, to, { duration: 400 })))
        const [was, now] = [boxesOf(from), boxesOf(to)]
        for (const [i, frame] of frames.entries()) {
          // The first and the last frame are the two scenes themselves.
          if (frame === from || frame === to) continue
          const why = slid(was, now, frame)
          if (Option.isSome(why)) return yield* broken({ from: a, to: b, frame: i }, why.value)
        }
      }),
    options
  )
}
