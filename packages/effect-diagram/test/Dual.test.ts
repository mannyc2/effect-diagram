/**
 * Every public function whose first argument is the value it works on (a scene, a mark, an outline, a placement, a
 * look, a run, a timeline, a scale, a grammar, a diagram) is dual: the same call data-first, or data-last in a pipe.
 * The two forms give the same result, with and without the optional arguments.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Camera from "effect-diagram/Camera"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as Frames from "effect-diagram/Frames"
import * as Grammar from "effect-diagram/Grammar"
import * as Kernel from "effect-diagram/Kernel"
import * as Look from "effect-diagram/Look"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Motion from "effect-diagram/Motion"
import * as Scale from "effect-diagram/Scale"
import * as Scene from "effect-diagram/Scene"
import * as Spring from "effect-diagram/Spring"
import * as Svg from "effect-diagram/Svg"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import * as Transition from "effect-diagram/Transition"
import { Flowchart, Model as FlowchartModel } from "effect-diagram/types/flowchart"
import { grammar, mermaid } from "effect-diagram/types/flowchart/mermaid"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { pipe } from "effect/Function"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"

const isModel = Schema.is(FlowchartModel)
const model = (() => {
  const r = Mermaid.read([mermaid])("flowchart LR\n  a[Start] --> b{Check}\n  b -->|yes| c[Ship it]\n  b -->|no| a")
  if (Result.isFailure(r) || !isModel(r.success.model)) throw new Error("does not read")
  return r.success.model
})()
/** The model drawn: its scene, b's mark and its middle, the first line's outline, a build and a move of the scene. */
const drawn = Effect.map(Diagram.draw(Flowchart, model, { width: 640 }), ({ scene }) => {
  const mark = Option.getOrUndefined(Array.findFirst(scene.marks, (m) => m.part === "b")) ?? scene.marks[0]!
  const box = Scene.bounds([mark])
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  const edge = Scene.outline(Option.getOrUndefined(Array.findFirst(scene.marks, (m) => m._tag === "Path")) ?? mark)
  const timeline = Motion.build(scene, { step: 100 })
  const transition = Transition.between(scene, Scene.translate(scene, { x: 40, y: 0 }))
  return { scene, mark, at, edge, timeline, transition }
}).pipe(Effect.provide(Testing.fixedText()))
const placement: Camera.Placement = { x: 10, y: 20, scale: 2, rotate: 30 }
/** A run that counts to `n`, one unit per count; its best output so far is the count. */
const count = (n: number): Kernel.Run<number> =>
  Kernel.make({
    init: () => ({ i: 0 }),
    step: (state, budget) => {
      const k = Math.min(budget, n - state.i)
      state.i += k
      return { units: k, done: state.i >= n ? state.i : undefined }
    },
    peek: (state) => state.i
  })

describe("dual", () => {
  it.effect("Scene: data-first and data-last agree", () =>
    Effect.gen(function*() {
      const { at, edge, mark, scene } = yield* drawn
      expect(pipe(scene, Scene.hit(at))).toStrictEqual(Scene.hit(scene, at))
      expect(pipe(scene, Scene.hit(at, 0))).toStrictEqual(Scene.hit(scene, at, 0))
      expect(pipe(scene, Scene.near(at, 80))).toStrictEqual(Scene.near(scene, at, 80))
      expect(pipe(mark, Scene.distance({ x: 0, y: 0 }))).toBe(Scene.distance(mark, { x: 0, y: 0 }))
      expect(pipe(scene, Scene.find(mark.id))).toStrictEqual(Scene.find(scene, mark.id))
      expect(pipe(scene, Scene.ofPart("b"))).toStrictEqual(Scene.ofPart(scene, "b"))
      expect(pipe(mark, Scene.anchor("top"))).toStrictEqual(Scene.anchor(mark, "top"))
      expect(pipe(mark, Scene.anchor({ x: 0, y: 0 }))).toStrictEqual(Scene.anchor(mark, { x: 0, y: 0 }))
      expect(pipe(mark, Scene.outline())).toStrictEqual(Scene.outline(mark))
      expect(pipe(mark, Scene.outline(8))).toStrictEqual(Scene.outline(mark, 8))
      expect(pipe(edge, Scene.pointAt({ share: 0.3 }))).toStrictEqual(Scene.pointAt(edge, { share: 0.3 }))
      expect(pipe(edge, Scene.trim(0.2, 0.6))).toStrictEqual(Scene.trim(edge, 0.2, 0.6))
      expect(pipe(placement, Camera.toSpace(at))).toStrictEqual(Camera.toSpace(placement, at))
      expect(pipe(placement, Camera.toSpace(edge))).toStrictEqual(Camera.toSpace(placement, edge))
      expect(pipe(placement, Camera.fromSpace(at))).toStrictEqual(Camera.fromSpace(placement, at))
      expect(pipe(scene, Scene.boundsOf(["a", "b"]))).toStrictEqual(Scene.boundsOf(scene, ["a", "b"]))
      expect(pipe(scene, Scene.boundsOf(["a"], 12))).toStrictEqual(Scene.boundsOf(scene, ["a"], 12))
      const by: Scene.Deform = { origin: at, angle: 10, scale: 1.2, keep: 0 }
      expect(pipe(scene, Scene.deform(["b"], by))).toStrictEqual(Scene.deform(scene, ["b"], by))
      expect(pipe(scene, Scene.repaint(Look.standard))).toStrictEqual(Scene.repaint(scene, Look.standard))
      expect(pipe(scene, Scene.lint())).toStrictEqual(Scene.lint(scene))
      expect(pipe(scene, Scene.lint({ minText: 40 }))).toStrictEqual(Scene.lint(scene, { minText: 40 }))
      expect(pipe(scene, Scene.legible(Look.standard))).toStrictEqual(Scene.legible(scene, Look.standard))
      expect(pipe(scene, Scene.overlay([mark]))).toStrictEqual(Scene.overlay(scene, [mark]))
      expect(pipe(scene, Scene.translate({ x: 3, y: 4 }))).toStrictEqual(Scene.translate(scene, { x: 3, y: 4 }))
      expect(pipe(scene, Scene.worldTransform(mark))).toStrictEqual(Scene.worldTransform(scene, mark))
      expect(pipe(scene, Scene.effectiveOpacity(mark))).toBe(Scene.effectiveOpacity(scene, mark))
      expect(pipe(scene, Scene.project(at))).toStrictEqual(Scene.project(scene, at))
      expect(pipe(scene, Scene.unproject(at))).toStrictEqual(Scene.unproject(scene, at))
      const grouped = Scene.group(scene, { id: "g", opacity: 0.5 }, [mark])
      expect(pipe(scene, Scene.group({ id: "g", opacity: 0.5 }, [mark]))).toStrictEqual(grouped)
      expect(pipe(grouped, Scene.groupBounds("g"))).toStrictEqual(Scene.groupBounds(grouped, "g"))
      expect(pipe(mark, Scene.move({ x: 5, y: -5 }))).toStrictEqual(Scene.move(mark, { x: 5, y: -5 }))
      const keep = (m: Scene.Mark) => m.part === "a"
      expect(pipe(scene, Scene.filter(keep))).toStrictEqual(Scene.filter(scene, keep))
    }))

  it.effect("Motion: data-first and data-last agree", () =>
    Effect.gen(function*() {
      const { scene, timeline, transition } = yield* drawn
      expect(pipe(timeline, Motion.audit())).toStrictEqual(Motion.audit(timeline))
      expect(pipe(scene, Motion.build()).durationMs).toBe(Motion.build(scene).durationMs)
      expect(pipe(scene, Motion.build({ step: 100 })).at(150)).toStrictEqual(timeline.at(150))
      expect(pipe(timeline, Motion.reduced()).at(150)).toStrictEqual(Motion.reduced(timeline).at(150))
      expect(pipe(transition, Motion.reduced({ fade: 50 })).at(20)).toStrictEqual(
        Motion.reduced(transition, { fade: 50 }).at(20)
      )
      expect(pipe(transition, Transition.reduced()).at(20)).toStrictEqual(
        Transition.reduced(transition).at(20)
      )
      expect(pipe(transition, Transition.reduced({ fade: 50 })).at(20)).toStrictEqual(
        Transition.reduced(transition, { fade: 50 }).at(20)
      )
      const times = Stream.make(0, 150, 300)
      const run = Stream.runCollect
      expect(yield* run(pipe(timeline, Motion.play(times)))).toStrictEqual(yield* run(Motion.play(timeline, times)))
      const paced = { fps: 10, paced: false }
      expect(yield* run(pipe(timeline, Motion.frames(paced)))).toStrictEqual(yield* run(Motion.frames(timeline, paced)))
    }))

  it("Morph: data-first and data-last agree", () => {
    const channel = Spring.channel({
      key: "x",
      unit: "px",
      config: { frequency: 2, damping: 0.6 },
      value: [0],
      target: [1]
    })
    expect(pipe(channel, Spring.step(100))).toStrictEqual(Spring.step(channel, 100))
    expect(pipe(channel, Spring.retarget([5]))).toStrictEqual(Spring.retarget(channel, [5]))
    expect(pipe(channel, Spring.isSettled())).toBe(Spring.isSettled(channel))
    expect(pipe(channel, Spring.isSettled(Spring.rest.rad))).toBe(Spring.isSettled(channel, Spring.rest.rad))
  })

  it.effect("Look, Kernel, Text, Scale, Frames: data-first and data-last agree", () =>
    Effect.gen(function*() {
      const { timeline } = yield* drawn
      const look = Look.standard
      expect(pipe(look, Look.tint("rebeccapurple"))).toStrictEqual(Look.tint(look, "rebeccapurple"))
      expect(pipe(look, Look.forType("flowchart"))).toStrictEqual(Look.forType(look, "flowchart"))
      expect(pipe(look.light, Look.colorOf("accent"))).toStrictEqual(Look.colorOf(look.light, "accent"))
      expect(pipe(look, Look.styler("flowchart"))("nodes", "a", {}, "node")).toStrictEqual(
        Look.styler(look, "flowchart")("nodes", "a", {}, "node")
      )
      expect(pipe(look.metrics, Look.widthOf("border"))).toStrictEqual(Look.widthOf(look.metrics, "border"))
      const limits = Kernel.limits({ sliceMs: 50 })
      expect(yield* pipe(count(5), Kernel.sliced(limits))).toBe(yield* Kernel.sliced(count(5), limits))
      expect(yield* pipe(count(5), Kernel.run("five"))).toBe(5)
      const last = <A>(s: Stream.Stream<A, unknown>) => Stream.runLast(Stream.orDie(s))
      expect(yield* last(pipe(count(5), Kernel.progress("five")))).toStrictEqual(
        yield* last(Kernel.progress(count(5), "five"))
      )
      const font = { family: "sans-serif", size: 10 }
      const width = (s: string) => s.length
      const label = { text: "aa bb cc", font, maxWidth: 4 }
      expect(pipe(label, Text.wrap(width))).toStrictEqual(Text.wrap(label, width))
      const scale = Scale.make({ kind: "linear", domain: [0, 97], range: [0, 300] })
      const options = { room: 300, width: (s: string) => s.length * 7 }
      const ticked = Scale.ticks(scale, options)
      expect(pipe(scale, Scale.ticks(options))).toStrictEqual(ticked)
      expect(pipe(scale, Scale.thin(ticked.ticks, () => 90))).toStrictEqual(Scale.thin(scale, ticked.ticks, () => 90))
      expect(pipe(timeline, Frames.times())).toStrictEqual(Frames.times(timeline))
      expect(pipe(timeline, Frames.times(12))).toStrictEqual(Frames.times(timeline, 12))
      expect(Frames.stream({ fps: 12 })).toBeTypeOf("function")
    }))

  it.effect("Svg, Grammar, Diagram: data-first and data-last agree", () =>
    Effect.gen(function*() {
      const { mark, scene } = yield* drawn
      expect(pipe(scene, Svg.write())).toBe(Svg.write(scene))
      expect(pipe(scene, Svg.write({ idPrefix: "x-" }))).toBe(Svg.write(scene, { idPrefix: "x-" }))
      expect(yield* pipe(scene, Svg.writeWithFonts())).toBe(yield* Svg.writeWithFonts(scene))
      expect(yield* pipe(scene, Svg.writeSelfContained({ idPrefix: "y-" }))).toBe(
        yield* Svg.writeSelfContained(scene, { idPrefix: "y-" })
      )
      expect(pipe(mark, Svg.describeMark(scene.palette))).toStrictEqual(Svg.describeMark(mark, scene.palette))
      const defs: Scene.Defs = { effects: { lift: { _tag: "Shadow", dx: 0, dy: 2, blur: 4, color: "#000" } } }
      const lifted: Scene.Mark = { ...mark, paint: { ...mark.paint, effect: "lift" } }
      const filter = Option.getOrUndefined(Svg.markFilter(lifted, defs))
      expect(filter?.tag).toBe("filter")
      expect(pipe(lifted, Svg.markFilter(defs))).toStrictEqual(Option.some(filter))
      const group = { _tag: "Group", id: "g", effect: "lift", children: [lifted] } as const
      expect(pipe(group, Svg.groupFilter(defs))).toStrictEqual(Svg.groupFilter(group, defs))
      const paint = (c: Svg.DefColour) => ` ${c.property}="${c.value}"`
      expect(pipe(filter!, Svg.writeNode(paint))).toBe(Svg.writeNode(filter!, paint))
      const renamed = pipe(grammar, Grammar.withKeyword("flow", ["flows"]))
      const text = "flows TD\n  a --> b"
      expect(Grammar.read(renamed)(text)).toStrictEqual(
        Grammar.read(Grammar.withKeyword(grammar, "flow", ["flows"]))(text)
      )
      // A diagram as a drag's target draws a state the same either way, at its options' width over the scene's.
      const drawnBy = (target: Diagram.DragTarget<typeof model>) =>
        target.render(model, scene).pipe(Effect.provide(Testing.fixedText()))
      const narrow = yield* drawnBy(Diagram.dragTarget(Flowchart, { width: 320 }))
      expect(yield* drawnBy(pipe(Flowchart, Diagram.dragTarget({ width: 320 })))).toStrictEqual(narrow)
      const plain = yield* drawnBy(Diagram.dragTarget(Flowchart))
      expect(yield* drawnBy(pipe(Flowchart, Diagram.dragTarget()))).toStrictEqual(plain)
      expect([narrow.fit.given, plain.fit.given]).toEqual([320, 640])
    }).pipe(Effect.provide(Text.layerFontsBuiltin)))

  it.effect("Drag: data-first and data-last agree", () =>
    Effect.gen(function*() {
      const slide = Drag.vary<unknown, string>({
        params: [0, 0],
        action: ([x = 0, y = 0]) => `${x},${y}`,
        guess: ([x = 0, y = 0]) => ({ x: 2 * x, y: y + 10 }),
        constraints: [([x = 0]) => x - 40]
      })
      expect(yield* pipe(slide, Drag.solve({ x: 30, y: 50 }))).toStrictEqual(yield* Drag.solve(slide, { x: 30, y: 50 }))
      const far = { x: 120, y: 50 }
      expect(yield* pipe(slide, Drag.solve(far, { tolerance: 41 }))).toStrictEqual(
        yield* Drag.solve(slide, far, { tolerance: 41 })
      )
    }))
})
