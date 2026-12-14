/** Motion on the types that exist (flowchart, the toy): settled morphs, exact lerp, the steps, playback, live. */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Motion from "effect-diagram/Motion"
import * as Scene from "effect-diagram/Scene"
import * as Signal from "effect-diagram/Signal"
import * as Testing from "effect-diagram/testing"
import * as Transition from "effect-diagram/Transition"
import { Flowchart, Model as FlowchartModel } from "effect-diagram/types/flowchart"
import { mermaid } from "effect-diagram/types/flowchart/mermaid"
import * as Visual from "effect-diagram/Visual"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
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
import { example, Toy } from "./toy.ts"

const isModel = Schema.is(FlowchartModel)
const draw = (text: string, width: number): Effect.Effect<Scene.Scene> => {
  const r = Mermaid.read([mermaid])(text)
  if (Result.isFailure(r) || !isModel(r.success.model)) throw new Error("does not read")
  return Effect.map(Effect.orDie(Diagram.draw(Flowchart, r.success.model, { width })), (d) => d.scene).pipe(
    Effect.provide(Testing.fixedText())
  )
}
const CHART = `flowchart LR
  a[Start] --> b{Check}
  b -->|yes| c[Ship it]
  b -->|no| d[Fix]
  d --> b
  c --> e[Deploy to production]
  e --> f[Monitor]
  f --> g[Celebrate the release]
  g --> h[Retro]`
// The same chart re-formed (wide at 1440, a rail at 390), and edited (Fix gone, a node added).
const charts = Effect.all({
  wide: draw(CHART, 1440),
  rail: draw(CHART, 390),
  edited: draw(String.replace(CHART, /\n.*d\[Fix\]\n.*d --> b/, "\n  h --> i[Again]"), 1440)
}, { concurrency: 1 })

const ids = (scene: Scene.Scene) => Array.map(scene.marks, (m) => m.id)
const box = (scene: Scene.Scene, part: string) => Scene.bounds(Scene.ofPart(scene, part))
const centre = (b: Scene.Box) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })
const numbers = (scene: Scene.Scene): Array<number> =>
  Array.flatMap(scene.marks, (m) =>
    m._tag === "Path"
      ? [...m.outline.contours[0]?.points ?? []]
      : m._tag === "Ellipse"
      ? [m.cx, m.cy, m.rx, m.ry]
      : m._tag === "Rect"
      ? [m.x, m.y, m.width, m.height]
      : [m.x, m.y])

describe("Motion", () => {
  it.effect("a settled morph returns its target scene itself, a re-form and an edit alike", () =>
    Effect.gen(function*() {
      const { edited, rail, wide } = yield* charts
      expect(rail.fit.form).toBe("rail")
      expect(wide.fit.form).toBe("wide")
      for (const [from, to] of [[wide, rail], [rail, wide], [wide, edited]] as const) {
        const tr = Transition.between(from, to)
        expect(tr.durationMs).toBe(200)
        expect(tr.at(0)).toBe(from)
        expect(tr.at(200)).toBe(to)
        expect(tr.at(1e9)).toBe(to)
        const mid = tr.at(100)
        expect(new Set(ids(mid)).size).toBe(mid.marks.length)
      }
      const tl = Motion.timeline([
        { _tag: "Show", scene: wide },
        { _tag: "Show", scene: rail, transition: { duration: 600 } },
        { _tag: "Hold", duration: 100 },
        { _tag: "Show", scene: edited }
      ])
      expect(tl.durationMs).toBe(900)
      expect([tl.at(-5), tl.at(0), tl.at(600), tl.at(700), tl.at(900)]).toEqual([wide, wide, rail, rail, edited])
      expect(tl.at(900)).toBe(edited)
    }))

  it.effect("an edit moves what stays, fades out what left and fades in what came", () =>
    Effect.gen(function*() {
      const { edited, wide } = yield* charts
      const mid = Transition.between(wide, edited, { curve: "linear" }).at(100)
      const opacity = (id: string) =>
        Option.getOrUndefined(Array.findFirst(mid.marks, (m) => m.id === id))?.paint?.opacity
      expect(opacity("nodes/d")).toBe(0.5)
      expect(opacity("nodes/i")).toBe(0.5)
      const moved = Array.filter(
        Array.map(["a", "b", "c", "e", "f", "g", "h"], (n) => `nodes/${n}`),
        (p) => box(wide, p).x !== box(edited, p).x || box(wide, p).y !== box(edited, p).y
      )
      expect(moved.length).toBeGreaterThan(0)
      for (const p of moved) {
        const [from, to, now] = [box(wide, p), box(edited, p), box(mid, p)]
        expect([now.x, now.y]).toEqual(
          Array.map([(from.x + to.x) / 2, (from.y + to.y) / 2], (v) => expect.closeTo(v, 6))
        )
      }
      // A line keeps its segment count when it has the same one in both, and lands on the target's points.
      const edge = (scene: Scene.Scene) =>
        Option.getOrUndefined(Array.findFirst(scene.marks, (m) => m.id === "edges/c->e"))
      const late = edge(Transition.between(wide, edited, { curve: "linear" }).at(199.999))
      const target = edge(edited)
      if (late?._tag !== "Path" || target?._tag !== "Path") throw new Error("edges are paths")
      expect(late.outline.contours[0]?.points.length).toBe(target.outline.contours[0]?.points.length)
      Array.forEach(late.outline.contours[0]?.points ?? [], (v, i) =>
        expect(v).toBeCloseTo(target.outline.contours[0]?.points[i] ?? NaN, 1))
    }))

  it.effect("a paint change cross-fades two copies, and a shape of another kind morphs through an outline", () =>
    Effect.gen(function*() {
      const { wide } = yield* charts
      const restyled = {
        ...wide,
        marks: Array.map(wide.marks, (m) => (m.id === "nodes/a" ? { ...m, paint: { fill: "accent" } } : m))
      }
      const mid = Transition.between(wide, restyled, { curve: "linear" }).at(100)
      const copies = Array.filter(mid.marks, (m) => m.part === "nodes/a" && m.role === "node")
      expect(Array.map(copies, (m) => [m.id, m.paint?.fill, m.paint?.opacity])).toEqual([
        ["nodes/a~from", "surface", 0.5],
        ["nodes/a", "accent", 0.5]
      ])
      // A box turning into a diamond (other ids, paired by row): a path with equal segment counts all the way.
      const square: Scene.Mark = { _tag: "Rect", id: "s", role: "node", row: 1, x: 0, y: 0, width: 40, height: 40 }
      const diamond = Option.getOrUndefined(Array.findFirst(wide.marks, (m) => m.id === "nodes/b"))
      if (diamond === undefined) throw new Error("the diamond")
      const tr = Transition.between(Scene.overlay(Scene.empty(100, 100), [square]), {
        ...Scene.empty(100, 100),
        marks: [{ ...diamond, row: 1 }]
      })
      const shape = tr.at(100).marks[0]
      expect(shape?._tag).toBe("Path")
      expect(shape?._tag === "Path" && ((shape.outline.contours[0]?.points.length ?? 0) - 2) / 6).toBe(24)
    }))

  it("splits a whole into its pieces and merges them back, each copy with its own id", () => {
    const rect = (id: string, x: number): Scene.Mark => ({
      _tag: "Rect",
      id,
      role: "series",
      x,
      y: 0,
      width: 10,
      height: 10
    })
    const one = Scene.overlay(Scene.empty(100, 20), [rect("all", 40)])
    const three = Scene.overlay(Scene.empty(100, 20), [rect("p1", 0), rect("p2", 40), rect("p3", 80)])
    const splits = [{ whole: "all", pieces: ["p1", "p2", "p3"] }]
    expect(ids(Transition.between(one, three, { splits }).at(100))).toEqual(["p1", "p2", "p3"])
    expect(ids(Transition.between(three, one, { splits }).at(100))).toEqual(["all", "all~1", "all~2"])
    expect(Transition.between(three, one, { splits }).at(200)).toBe(one)
    // Without the splits, nothing pairs: the whole leaves and the pieces enter.
    expect(ids(Transition.between(one, three).at(100))).toEqual(["all", "p1", "p2", "p3"])
    // `near` pairs what is left by position, within a role.
    const near = Transition.between(one, three, { match: ["near"], curve: "linear" }).at(100)
    expect(ids(near)).toEqual(["p1", "p2", "p3"])
  })

  it("staggers entering marks, each landing by the end", () => {
    const dots = Array.map(["a", "b", "c"], (id, i): Scene.Mark => ({
      _tag: "Ellipse",
      id,
      role: "node",
      cx: i * 10,
      cy: 0,
      rx: 2,
      ry: 2
    }))
    const tr = Transition.between(Scene.empty(30, 10), Scene.overlay(Scene.empty(30, 10), dots), {
      stagger: 50,
      curve: "linear"
    })
    expect(Array.map(tr.at(50).marks, (m) => m.paint?.opacity)).toEqual([0.5, 0, 0])
    expect(Array.every(tr.at(199).marks, (m) => (m.paint?.opacity ?? 1) > 0.98)).toBe(true)
  })

  it.effect("a build reveals a drawn scene part by part in reading order, lines growing, on its one layout", () =>
    Effect.gen(function*() {
      const { scene } = yield* Diagram.draw(Toy, example)
      const tl = Motion.build(scene, { step: 100 })
      expect(tl.steps[0]).toEqual({ _tag: "Show", scene })
      const parts = Array.map(Scene.parts(scene), (p) => p.part)
      // `order` replaces reading order; a part's reveal takes 400 ms by default.
      expect(Motion.build(scene, { order: ["x"] }).steps.slice(1)).toEqual([{
        _tag: "Reveal",
        targets: ["x"],
        duration: 400
      }])
      expect(Array.map(tl.steps.slice(1), (s) => (s._tag === "Reveal" ? s.targets : []))).toEqual(
        Array.map(parts, (p) => [p])
      )
      expect(tl.durationMs).toBe(parts.length * 100)
      expect(tl.at(tl.duration)).toBe(scene)
      // Before its turn a part is not drawn; marks of no part (the title) are there from the start.
      const late = parts.length - 1
      const lastPart = parts[late] ?? ""
      expect(Array.some(tl.at(0).marks, (m) => m.part === lastPart)).toBe(false)
      expect(Array.filter(tl.at(0).marks, (m) => m.part === undefined)).toEqual(
        Array.filter(scene.marks, (m) => m.part === undefined)
      )
      // A line grows from its start: half way through its reveal it is half as long.
      const edge = Option.getOrUndefined(
        Array.findFirst(
          scene.marks,
          (m): m is Scene.Path => m._tag === "Path" && m.role === "edge" && !m.outline.contours[0]?.closed
        )
      )
      const at = parts.indexOf(edge?.part ?? "")
      const half = Option.getOrUndefined(Array.findFirst(tl.at(at * 100 + 50).marks, (m) => m.id === edge?.id))
      if (edge === undefined || half?._tag !== "Path") throw new Error("an edge mid-reveal")
      expect(Scene.length(half.outline)).toBeCloseTo(Scene.length(edge.outline) / 2, 6)
      // Laid out once: every frame's marks sit where the whole drawing put them.
      const placed = new Map(Array.map(scene.marks, (m) => [m.id, m]))
      expect(
        Array.every(
          Array.filter(tl.at(at * 100 + 50).marks, (m) => m._tag === "Rect"),
          (m) => placed.get(m.id)?._tag === "Rect"
        )
      )
        .toBe(true)
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("a camera frames parts, keeps its frame, and returns the scene itself on frame []", () =>
    Effect.gen(function*() {
      const { wide } = yield* charts
      const tl = Motion.timeline([
        { _tag: "Show", scene: wide },
        { _tag: "Camera", frame: ["nodes/c"], duration: 300 },
        { _tag: "Hold", duration: 100 },
        { _tag: "Camera", frame: [], duration: 300 }
      ])
      const close = tl.at(350)
      // One map for the scene, the marks as laid out: queries read them through it.
      expect(close.camera).toBeDefined()
      expect(close.marks).toBe(wide.marks)
      const framed = centre(Scene.boundsOf(close, ["nodes/c"]))
      expect(framed.x).toBeCloseTo(wide.width / 2, 6)
      expect(framed.y).toBeCloseTo(wide.height / 2, 6)
      expect(Scene.boundsOf(close, ["nodes/c"]).height).toBeGreaterThan(box(wide, "nodes/c").height)
      expect(tl.at(700)).toBe(wide)
      // Reduced, a camera move is a cut.
      expect(Motion.reduced(tl).at(1).camera).toEqual(close.camera)
    }))

  it("a camera with a mode flies Camera.interpolate's path: van Wijk–Nuij zooms out to pan, and lands where a mix does", () => {
    const square = (id: string, x: number): Scene.Mark => ({
      _tag: "Rect",
      id,
      role: "node",
      x,
      y: 80,
      width: 40,
      height: 40
    })
    const wide = Scene.overlay(Scene.empty(2000, 200), [square("a", 20), square("b", 1940)])
    const flight = (mode?: "van-wijk-nuij" | "log-zoom") =>
      Motion.gen(function*() {
        yield Motion.show(wide)
        yield Motion.camera({ focus: "a", duration: 100 })
        yield Motion.camera({ focus: "b", duration: 1000, curve: "linear", ...(mode === undefined ? {} : { mode }) })
      })
    const zoom = (t: Motion.Timeline, ms: number) => t.sample(ms).camera?.[0] ?? 1
    const [mixedT, flownT, logT] = [flight(), flight("van-wijk-nuij"), flight("log-zoom")]
    // The ends are the same views; a flight between two equal zooms zooms out midway, a mix and a log-zoom do not.
    expect(zoom(flownT, 100)).toBeCloseTo(zoom(mixedT, 100), 9)
    expect(flownT.sample(1100).camera).toEqual(mixedT.sample(1100).camera)
    expect(zoom(flownT, 600)).toBeLessThan(zoom(flownT, 100) / 2)
    expect(zoom(mixedT, 600)).toBeCloseTo(zoom(mixedT, 100), 9)
    expect(zoom(logT, 600)).toBeCloseTo(zoom(mixedT, 100), 9)
    // ρ says how far it zooms out: a smaller one, less.
    const low = Motion.gen(function*() {
      yield Motion.show(wide)
      yield Motion.camera({ focus: "a", duration: 100 })
      yield Motion.camera({ focus: "b", duration: 1000, curve: "linear", mode: "van-wijk-nuij", rho: 0.5 })
    })
    expect(zoom(low, 600)).toBeGreaterThan(zoom(flownT, 600))
  })

  it.effect("a mark goes along named points at even speed and stays where it arrived", () =>
    Effect.gen(function*() {
      const { wide } = yield* charts
      const dot: Scene.Mark = { _tag: "Ellipse", id: "dot", role: "decoration", cx: 0, cy: 0, rx: 4, ry: 4 }
      const scene = Scene.overlay(wide, [dot])
      const tl = Motion.timeline([
        { _tag: "Show", scene },
        { _tag: "Along", mark: "dot", through: ["nodes/a", "nodes/e"], duration: 1000 },
        { _tag: "Hold", duration: 500 }
      ])
      const dotAt = (time: number) => centre(Scene.bounds(Array.filter(tl.at(time).marks, (m) => m.id === "dot")))
      const [a, e] = [centre(box(scene, "nodes/a")), centre(box(scene, "nodes/e"))]
      expect(dotAt(0)).toEqual({ x: a.x, y: a.y })
      expect(dotAt(500).x).toBeCloseTo((a.x + e.x) / 2, 6)
      expect(dotAt(1500).x).toBeCloseTo(e.x, 6)
      expect(dotAt(1500).y).toBeCloseTo(e.y, 6)
      // `to` trims the path: a quarter of the way, then it stays.
      const short = Motion.timeline([
        { _tag: "Show", scene },
        { _tag: "Along", mark: "dot", through: ["nodes/a", "nodes/e"], to: 0.25, duration: 100 }
      ])
      expect(centre(Scene.bounds(Array.filter(short.at(100).marks, (m) => m.id === "dot"))).x).toBeCloseTo(
        a.x + (e.x - a.x) / 4,
        6
      )
    }))

  it.effect("overlays draw on top while they last, in their reduced form for less motion", () =>
    Effect.gen(function*() {
      const { wide } = yield* charts
      const tick = (
        x: number
      ): ReadonlyArray<Scene.Mark> => [{ _tag: "Rect", id: "tick", role: "note", x, y: 0, width: 4, height: 4 }]
      const tl = Motion.timeline([
        { _tag: "Show", scene: wide },
        { _tag: "Overlay", at: (t) => tick(t), reduced: () => tick(0), duration: 100 }
      ])
      expect(tl.at(50).marks.at(-1)).toMatchObject({ id: "tick", x: 50 })
      expect(Motion.reduced(tl).at(50).marks.at(-1)).toMatchObject({ id: "tick", x: 0 })
      expect(tl.at(100).marks.at(-1)).toMatchObject({ id: "tick", x: 100 })
      expect(tl.at(101)).toBe(wide)
    }))

  it.effect("steps start after the previous one, at a time, or on a narration word", () =>
    Effect.gen(function*() {
      const { edited, rail, wide } = yield* charts
      const tl = Motion.timeline([
        { _tag: "Show", scene: wide },
        { _tag: "Hold", duration: 100 },
        { _tag: "Show", scene: rail, start: { _tag: "Cue", word: "narrow" } },
        { _tag: "Show", scene: edited, start: { _tag: "At", time: 2000 } }
      ], { narration: [{ word: "narrow", time: 1000 }] })
      expect(tl.durationMs).toBe(2200)
      expect([tl.at(999), tl.at(1200), tl.at(1999), tl.at(2200)]).toEqual([wide, rail, rail, edited])
    }))

  it.effect("the reduced form cross-fades what moves within the fade and keeps the end state", () =>
    Effect.gen(function*() {
      const { rail, wide } = yield* charts
      const tr = Motion.reduced(Transition.between(wide, rail))
      expect(tr.durationMs).toBe(200)
      expect(tr.at(150)).toBe(rail)
      // Mid-fade, every rectangle sits where one of the two drawings has it: nothing travels.
      const where = (m: Scene.Mark) => `${m._tag} ${globalThis.String(numbers({ ...wide, marks: [m] }))}`
      const places = new Set(Array.map([...wide.marks, ...rail.marks], where))
      const mid = tr.at(75)
      expect(Array.every(mid.marks, (m) => places.has(where(m)))).toBe(true)
      expect(new Set(ids(mid)).size).toBe(mid.marks.length)
      expect(Motion.reduced(Transition.between(wide, rail), { fade: 50 }).at(50)).toBe(rail)
    }))

  it.effect("a transition's reduced form is the same through Transition.reduced, which takes no timeline", () =>
    Effect.gen(function*() {
      const { rail, wide } = yield* charts
      const full = Transition.between(wide, rail)
      const [reduced, transition] = [Motion.reduced(full), Transition.reduced(full)]
      expect(transition.durationMs).toBe(reduced.durationMs)
      for (const t of [0, 40, 75, 120, 150, 200]) expect(transition.at(t)).toStrictEqual(reduced.at(t))
      const quick = Transition.reduced(full, { fade: 50 })
      expect(quick.at(25)).toStrictEqual(Motion.reduced(full, { fade: 50 }).at(25))
      expect(quick.at(50)).toBe(rail)
    }))

  it.effect("play seeks the timeline at each time of any stream", () =>
    Effect.gen(function*() {
      const { rail, wide } = yield* charts
      const tl = Motion.timeline([{ _tag: "Show", scene: wide }, { _tag: "Show", scene: rail }])
      expect(yield* Stream.runCollect(Motion.play(tl, Stream.fromIterable([0, 200, 100])))).toEqual([
        wide,
        rail,
        tl.at(100)
      ])
    }))

  it.effect("frames are paced by the Clock, the last is the settled scene, unpaced they come at once", () =>
    Effect.gen(function*() {
      const { rail, wide } = yield* charts
      const tl = Motion.timeline([{ _tag: "Show", scene: wide }, { _tag: "Show", scene: rail }])
      const fiber = yield* Effect.forkChild(Stream.runCollect(Motion.frames(tl, { fps: 10 })))
      yield* TestClock.adjust(99)
      expect(fiber.pollUnsafe()).toBeUndefined()
      yield* TestClock.adjust(101)
      const paced = yield* Fiber.join(fiber)
      expect(paced.length).toBe(3)
      expect(paced[0]).toBe(wide)
      expect(paced[2]).toBe(rail)
      expect(yield* Stream.runCollect(Motion.frames(tl, { fps: 10, paced: false }))).toEqual(paced)
    }))

  it.effect("a player appends, interrupts from the scene on screen, reports, and ends with its scope", () =>
    Effect.gen(function*() {
      const { edited, rail, wide } = yield* charts
      const shown: Array<Scene.Scene> = []
      const events: Array<Motion.PlayerEvent> = []
      const scope = yield* Scope.make()
      // Held until both listen: events before a subscriber are not kept for it.
      const player = yield* Motion.player(Motion.show(wide), { autoplay: false }).pipe(Scope.provide(scope))
      const frames = yield* Effect.forkChild(Stream.runForEach(player.frames, (s) => Effect.sync(() => shown.push(s))))
      const told = yield* Effect.forkChild(Stream.runForEach(player.events, (e) => Effect.sync(() => events.push(e))))
      yield* Effect.yieldNow
      yield* player.play
      yield* TestClock.adjust(100)
      yield* player.append(Motion.show(rail))
      yield* TestClock.adjust(100)
      yield* player.interrupt(Motion.show(edited))
      yield* TestClock.adjust(300)
      yield* player.awaitSettled
      yield* Scope.close(scope, Exit.void)
      yield* Fiber.join(frames)
      yield* Fiber.join(told)
      expect(shown[0]).toBe(wide)
      expect(shown.at(-1)).toBe(edited)
      // Mid-flight frames came between: the interrupt started from one of them, not from rail.
      expect(shown.includes(rail)).toBe(false)
      expect(events).toEqual([
        { _tag: "Started", clipId: "0:show", timeMs: 0 },
        { _tag: "Settled", timeMs: 0 },
        { _tag: "Started", clipId: "1:show", timeMs: 0 },
        { _tag: "Interrupted", timeMs: 100 },
        { _tag: "Started", clipId: "0:show", timeMs: 0 },
        { _tag: "Started", clipId: "1:show", timeMs: 0 },
        { _tag: "Settled", timeMs: 200 }
      ])
    }))

  it.effect("handles numeric paint lerp, palette conflicts, and out-of-order timelines", () =>
    Effect.gen(function*() {
      const { rail, wide } = yield* charts
      // Numeric-only paint change lerps opacity directly without a `~from` copy.
      const fadedScene = {
        ...wide,
        marks: Array.map(wide.marks, (m) => (m.id === "nodes/a" ? { ...m, paint: { ...m.paint, opacity: 0.2 } } : m))
      }
      const midOp = Transition.between(wide, fadedScene, { curve: "linear" }).at(100)
      expect(Array.filter(midOp.marks, (m) => String.startsWith(m.id, "nodes/a~from"))).toEqual([])
      expect(Option.getOrUndefined(Array.findFirst(midOp.marks, (m) => m.id === "nodes/a"))?.paint?.opacity)
        .toBeCloseTo(
          0.6,
          6
        )

      // Conflicting palette tokens are namespaced as `~from` so cross-look transitions fade instead of snapping.
      const s1: Scene.Scene = {
        ...Scene.empty(20, 20),
        palette: { accent: { light: "#111111" } },
        marks: [{ _tag: "Rect", id: "r", role: "node", x: 0, y: 0, width: 10, height: 10, paint: { fill: "accent" } }]
      }
      const s2: Scene.Scene = { ...s1, palette: { accent: { light: "#eeeeee" } } }
      const cross = Transition.between(s1, s2, { curve: "linear" }).at(100)
      expect(cross.palette["accent~from"]).toEqual({ light: "#111111" })
      expect(cross.palette["accent"]).toEqual({ light: "#eeeeee" })
      expect(Option.getOrUndefined(Array.findFirst(cross.marks, (m) => m.id === "r~from"))?.paint?.fill).toBe(
        "accent~from"
      )

      // Out-of-order Show steps sort chronologically before building transitions; at() before first Show is empty.
      const ooo = Motion.timeline([
        { _tag: "Show", scene: rail, start: { _tag: "At", time: 500 }, transition: { duration: 200 } },
        { _tag: "Show", scene: wide, start: { _tag: "At", time: 100 } }
      ])
      expect(ooo.at(50).marks).toEqual([])
      expect(ooo.at(100)).toBe(wide)
      expect(ooo.at(700)).toBe(rail)
      expect(ooo.at(600)).not.toBe(wide)
      expect(ooo.at(600)).not.toBe(rail)
    }))

  it.effect("a player plays on after it settles, ends with its scope, and keeps velocity through an interrupt (#21)", () =>
    Effect.gen(function*() {
      const boxAt = (x: number): Scene.Scene =>
        Scene.overlay(Scene.empty(200, 40), [{ _tag: "Rect", id: "b", role: "node", x, y: 0, width: 10, height: 10 }])
      const left = boxAt(0)
      const right = boxAt(100)
      const scope = yield* Scope.make()
      const tl = yield* Motion.player(Motion.timeline([
        { _tag: "Show", scene: left },
        { _tag: "Show", scene: right, transition: { duration: 400, curve: "spring" } }
      ])).pipe(Scope.provide(scope))
      const gotFrames: Array<Scene.Scene> = []
      const gotEvents: Array<Motion.PlayerEvent> = []
      yield* Effect.forkChild(Stream.runForEach(tl.events, (e) => Effect.sync(() => gotEvents.push(e))))
      yield* Effect.forkChild(Stream.runForEach(tl.frames, (s) => Effect.sync(() => gotFrames.push(s))))
      yield* Effect.yieldNow
      yield* TestClock.adjust(50)
      const cut = gotFrames.length
      yield* tl.interrupt(Motion.show(left, { transition: { duration: 400, curve: "spring" } }))
      yield* TestClock.adjust(17)
      yield* TestClock.adjust(500)
      yield* tl.awaitSettled
      // Appended after it settled, a clip plays on from where it stopped.
      yield* tl.append(Motion.hold(50))
      expect((yield* SubscriptionRef.get(tl.state)).status).toBe("playing")
      yield* TestClock.adjust(100)
      yield* tl.awaitSettled
      yield* Scope.close(scope, Exit.void)
      expect(Array.filter(gotEvents, (e) => e._tag === "Interrupted").length).toBe(1)
      expect(Array.filter(gotEvents, (e) => e._tag === "Settled").length).toBe(2)
      // Velocity kept through the interrupt: the box goes on right past where it was cut before it turns back.
      const xs = Array.map(gotFrames, (sc) => {
        const m = sc.marks[0]
        return m?._tag === "Rect" ? m.x : 0
      })
      expect(Number.ReducerMax.combineAll(xs.slice(cut))).toBeGreaterThan(xs[cut] ?? 0)
    }))
})

describe("Motion.visualSignal", () => {
  it("a signal that only repaints repaints the marks inside a node given an id, and inside one given it again", () => {
    const box = (fill: string) => Visual.rect({ width: 20, height: 10, fill })
    const card = (fill: string) => Visual.column([box(fill), box(fill)], { gap: 4 }).pipe(Visual.withId("card"))
    const clip = Motion.visualSignal(
      Signal.color("#d03030", "#3050d0", { duration: 400 }),
      (fill) => Visual.row([box(fill), card(fill), card(fill)], { gap: 8 }),
      { props: "paint-only" }
    )
    const timeline = Motion.gen(function*() {
      yield Motion.show(Scene.empty(200, 100))
      yield clip
    })
    const fills = (t: number) =>
      Array.flatMap(timeline.sample(t).marks, (m) => (m._tag === "Rect" ? [[m.id, m.paint?.fill]] : []))
    const all = (fill: string) => Array.map(["v.0", "card.0", "card.1", "card#2.0", "card#2.1"], (id) => [id, fill])
    expect(fills(0)).toEqual(all("#d03030"))
    expect(fills(timeline.durationMs)).toEqual(all("#3050d0"))
  })
})
