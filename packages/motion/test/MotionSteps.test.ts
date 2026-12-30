/**
 * Motion with character: curves, starts, presets held in groups made for the moment, hides, group targets, staggers,
 * keyframes, emphasis, the reduced form, fixed frames, cameras, audits and the preset registry.
 */
import * as Curve from "@effect-diagram/morph/Curve"
import * as Morph from "@effect-diagram/morph/Morph"
import * as Transition from "@effect-diagram/morph/Transition"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Viewport from "@effect-diagram/scene/Viewport"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as TestClock from "effect/testing/TestClock"

/** A curve as a function of the share, over `duration` ms (1000 unless given). */
const curve = (c: Curve.CurveSpec, duration?: number) => (x: number) => Curve.fromSpec(c).sample(x, duration)

const rect = (id: string, x: number, more: Partial<Scene.Rect> = {}): Scene.Rect => ({
  _tag: "Rect",
  id,
  role: "node",
  x,
  y: 80,
  width: 40,
  height: 40,
  ...more
})
const line: Scene.Path = {
  _tag: "Path",
  id: "line",
  role: "edge",
  outline: Scene.polyline([{ x: 0, y: 20 }, { x: 400, y: 20 }])
}
const label = (id: string, x: number, y: number): Scene.Text => ({
  _tag: "Text",
  id,
  role: "label",
  x,
  y,
  lines: [id],
  widths: [8 * id.length],
  font: { family: "Geist", size: 14 },
  anchor: "start"
})
/** 400 by 200: three boxes in a row under a line. */
const base = Scene.overlay(Scene.empty(400, 200), [rect("a", 40), rect("b", 180), rect("c", 320), line])

const markOf = (s: Scene.Scene, id: string) => Option.getOrUndefined(Array.findFirst(s.marks, (m) => m.id === id))
const groupOf = (s: Scene.Scene, id: string) =>
  Option.getOrUndefined(Array.findFirst(s.groups ?? [], (g) => g.id === id))
/** The group a mark sits in directly. */
const holderOf = (s: Scene.Scene, id: string) => {
  const m = markOf(s, id)
  return m?.group === undefined ? undefined : groupOf(s, m.group)
}
/** A mark's opacity as drawn; undefined when it is not there. */
const opacityOf = (s: Scene.Scene, id: string) => {
  const m = markOf(s, id)
  return m === undefined ? undefined : Scene.effectiveOpacity(s, m)
}
const scaleOf = (g: Scene.Group | undefined) => (typeof g?.pose?.scale === "number" ? g.pose.scale : 1)
const apply = (m: Scene.Matrix | undefined, x: number, y: number) =>
  m === undefined ? { x, y } : { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] }
const samples = (f: (x: number) => number) => globalThis.Array.from({ length: 99 }, (_, i) => f((i + 1) / 100))
const fade = (target: string, start?: Motion.Start, duration = 100): Motion.Step => ({
  _tag: "Reveal",
  targets: [target],
  duration,
  preset: "fade",
  start
})

const isCurve = Schema.is(Look.CurveSpecSchema)
const isPreset = Schema.is(Look.PresetSchema)
const decodeLook = Schema.decodeEffect(Look.Schema)

describe("Motion with character", () => {
  it.effect("curves: names, Beziers, steps, and springs that ring past the target and land on it", () =>
    Effect.gen(function*() {
      const overshoot = curve("overshoot")
      expect(Number.ReducerMax.combineAll(samples(overshoot))).toBeGreaterThan(1.05)
      expect([overshoot(0), overshoot(1)]).toEqual([0, 1])
      expect(curve("anticipate")(0.1)).toBeLessThan(0)
      expect(curve({ _tag: "Bezier", points: [0.25, 0.1, 0.25, 1] })(0.3)).toBe(curve("ease")(0.3))
      // Steps as CSS has them: a jump at the start is taken at 0.
      const steps = curve({ _tag: "Steps", count: 4 })
      expect([steps(0), steps(0.1), steps(0.3), steps(0.99), steps(1)]).toEqual([0, 0, 0.25, 0.75, 1])
      expect(curve({ _tag: "Steps", count: 4, jump: "start" })(0)).toBe(0.25)
      expect(curve({ _tag: "Steps", count: 4, jump: "none" })(0.5)).toBeCloseTo(2 / 3, 12)
      // A spring under critical damping rings past 1 and still ends on it exactly; a critical one never passes.
      const spring = curve({ _tag: "Spring", frequency: 3, damping: 0.3 }, 1000)
      expect(Number.ReducerMax.combineAll(samples(spring))).toBeGreaterThan(1.2)
      expect(spring(1)).toBe(1)
      expect(Number.ReducerMax.combineAll(samples(curve("bouncy")))).toBeGreaterThan(1)
      expect(Number.ReducerMax.combineAll(samples(curve("gentle")))).toBeLessThan(1)
      // The codecs a look's motion takes, with their ranges.
      expect(isCurve({ _tag: "Spring", frequency: 2, damping: 0.5 })).toBe(true)
      expect(isCurve({ _tag: "Spring", frequency: 0, damping: 0.5 })).toBe(false)
      expect(isCurve("wobbly")).toBe(false)
      expect(isPreset({ _tag: "Pose", from: { y: 30 }, blur: 6 })).toBe(true)
      expect(isPreset({ _tag: "Pose", blur: -1 })).toBe(false)
      const motion = { duration: 300, easing: { _tag: "Spring", frequency: 2, damping: 0.5 }, reveal: "pop" }
      expect((yield* decodeLook({ ...Look.standard, motion })).motion).toEqual(motion)
    }))

  it("steps start after the step before, with it, or on a cue, offset; parallels end with their last", () => {
    const tl = Motion.timeline([
      { _tag: "Show", scene: base },
      { _tag: "Hold", duration: 100 },
      fade("a", { _tag: "After", offset: 50 }),
      fade("b", { _tag: "With", offset: 20 }),
      fade("c", { _tag: "With", offset: -40 })
    ])
    const at = tl.at(200)
    expect(opacityOf(at, "a")).toBeCloseTo(0.5, 12)
    expect(opacityOf(at, "b")).toBeCloseTo(0.3, 12)
    expect(opacityOf(at, "c")).toBeCloseTo(0.7, 12)
    expect(tl.durationMs).toBe(270)
    const grouped = Motion.timeline([
      { _tag: "Show", scene: base },
      Motion.parallel(fade("a"), fade("b", undefined, 300)),
      fade("c"),
      Motion.sequence({ _tag: "Hold", duration: 50 }, fade("line"))
    ])
    expect(grouped.durationMs).toBe(550)
    expect([opacityOf(grouped.at(350), "b"), opacityOf(grouped.at(350), "c")]).toEqual([1, 0.5])
    expect(markOf(grouped.at(420), "line")).toBeUndefined()
    const cued = Motion.timeline([
      { _tag: "Show", scene: base },
      fade("a", { _tag: "Cue", word: "now", offset: -50 })
    ], { narration: [{ word: "now", time: 1000 }] })
    expect(cued.durationMs).toBe(1050)
    expect(opacityOf(cued.at(1000), "a")).toBeCloseTo(0.5, 12)
  })

  it("a preset reveals its target from a pose, held in a group made for the moment", () => {
    const rise = Motion.timeline([{ _tag: "Show", scene: base }, {
      _tag: "Reveal",
      targets: ["b"],
      duration: 1000,
      preset: "rise"
    }])
    const p = curve("ease-out")(0.5)
    expect(holderOf(rise.at(500), "b")).toEqual({ id: "b~0", pose: { y: 24 * (1 - p) }, opacity: 0.5 })
    expect(markOf(rise.at(500), "a")?.group).toBeUndefined()
    expect(rise.at(1000)).toBe(base)
    // A pop springs past full size before it settles.
    const pop = Motion.timeline([{ _tag: "Show", scene: base }, {
      _tag: "Reveal",
      targets: ["b"],
      duration: 600,
      preset: "pop"
    }])
    expect(
      Number.ReducerMax.combineAll(
        globalThis.Array.from({ length: 60 }, (_, i) => scaleOf(holderOf(pop.at(i * 10), "b")))
      )
    ).toBeGreaterThan(1)
    // A slap alternates: every other target turns the other way.
    const slap = Motion.timeline([{ _tag: "Show", scene: base }, {
      _tag: "Reveal",
      targets: ["a", "b"],
      duration: 400,
      preset: "slap"
    }]).at(0)
    expect([holderOf(slap, "a")?.pose?.rotate, holderOf(slap, "b")?.pose?.rotate]).toEqual([8, -8])
    // A blur is a defined effect in quarter px; a wipe cuts the target's box from one side.
    const blurred = Motion.timeline([{ _tag: "Show", scene: base }, {
      _tag: "Reveal",
      targets: ["b"],
      duration: 100,
      preset: { _tag: "Pose", blur: 8, easing: "linear" }
    }]).at(50)
    expect(holderOf(blurred, "b")).toEqual({ id: "b~0", effect: "~blur-4", opacity: 0.5 })
    expect(blurred.defs?.effects?.["~blur-4"]).toEqual({ _tag: "Blur", radius: 4 })
    const wiped = Motion.timeline([{ _tag: "Show", scene: base }, {
      _tag: "Reveal",
      targets: ["b"],
      duration: 100,
      preset: "wipe",
      curve: "linear"
    }]).at(25)
    expect(holderOf(wiped, "b")?.clip).toEqual({ _tag: "Rect", x: 176, y: 76, width: 12, height: 48 })
    // The default draws a line from its start.
    const drawn = Motion.timeline([{ _tag: "Show", scene: base }, { _tag: "Reveal", targets: ["line"], duration: 100 }])
    const half = markOf(drawn.at(50), "line")
    expect(half === undefined ? 0 : Scene.bounds([half]).width).toBeCloseTo(200, 9)
  })

  it("a hide is a reveal read backward; what is hidden stays gone until it is revealed again", () => {
    const tl = Motion.timeline([
      { _tag: "Show", scene: base },
      fade("a", { _tag: "At", time: 100 }),
      { _tag: "Hide", targets: ["a"], duration: 100, preset: "fade", start: { _tag: "At", time: 400 } },
      fade("a", { _tag: "At", time: 800 })
    ])
    const seen = (t: number) => opacityOf(tl.at(t), "a")
    expect(Array.map([50, 150, 300, 450, 600, 850, 1000], seen)).toEqual([undefined, 0.5, 1, 0.5, undefined, 0.5, 1])
    // What a hide names first shows until then; a kinetic one leaves by its pose.
    const drop = Motion.timeline([{ _tag: "Show", scene: base }, { _tag: "Hold", duration: 100 }, {
      _tag: "Hide",
      targets: ["b"],
      duration: 100,
      preset: "drop"
    }])
    expect(opacityOf(drop.at(50), "b")).toBe(1)
    expect(holderOf(drop.at(150), "b")?.pose?.y).toBeLessThan(0)
    expect(markOf(drop.at(5000), "b")).toBeUndefined()
  })

  it("a group's id targets everything it holds: one holder over the group, its own place kept", () => {
    const row: Scene.Scene = {
      ...base,
      groups: [{ id: "row", transform: [1, 0, 0, 1, 0, 10] }],
      marks: Array.map(base.marks, (m) => (m.id === "a" || m.id === "b" ? { ...m, group: "row" } : m))
    }
    expect(Scene.groupBounds(row, "row")).toEqual({ x: 40, y: 90, width: 180, height: 40 })
    expect(Scene.boundsOf(row, ["row"], 0)).toEqual(Scene.groupBounds(row, "row"))
    expect(Scene.groupBounds(row, "none")).toEqual({ x: 0, y: 0, width: 0, height: 0 })
    const mid = Motion.timeline([{ _tag: "Show", scene: row }, {
      _tag: "Reveal",
      targets: ["row"],
      duration: 100,
      preset: "fade"
    }]).at(50)
    expect(groupOf(mid, "row")).toEqual({ id: "row", transform: [1, 0, 0, 1, 0, 10], parent: "row~0" })
    expect(groupOf(mid, "row~0")).toEqual({ id: "row~0", opacity: 0.5 })
    // Faded once, as a whole, not mark by mark.
    expect(markOf(mid, "a")?.paint).toBeUndefined()
    expect([opacityOf(mid, "a"), opacityOf(mid, "b"), opacityOf(mid, "c")]).toEqual([0.5, 0.5, 1])
  })
})

describe("Motion with character", () => {
  it("a stagger takes turns from the first, the last, the centre, the edges, or shuffled by its seed", () => {
    const targets = ["a", "b", "c", "line"]
    // Each target's delay, read at 125 ms off its fade (each lasts 100 ms; turns are 50 ms apart).
    const turns = (stagger: Motion.Stagger) => {
      const tl = Motion.timeline([{ _tag: "Show", scene: base }, {
        _tag: "Reveal",
        targets,
        duration: 100,
        preset: "fade",
        stagger
      }])
      const at = tl.at(125)
      return {
        duration: tl.durationMs,
        delays: Array.map(targets, (t) => {
          const o = opacityOf(at, t)
          return o === undefined ? 150 : o === 1 ? 0 : 125 - 100 * o
        })
      }
    }
    expect(turns(50)).toEqual({ duration: 250, delays: [0, 50, 100, 150] })
    expect(turns({ each: 50, from: "last" }).delays).toEqual([150, 100, 50, 0])
    expect(turns({ each: 50, from: "center" })).toEqual({ duration: 150, delays: [50, 0, 0, 50] })
    expect(turns({ each: 50, from: "edges" }).delays).toEqual([0, 50, 50, 0])
    const shuffled = turns({ each: 50, from: "random", seed: 7 }).delays
    expect(turns({ each: 50, from: "random", seed: 7 }).delays).toEqual(shuffled)
    expect(Array.sort(shuffled, Number.Order)).toEqual([0, 50, 100, 150])
  })

  it("an animation plays keyframes from the target as drawn and holds the last", () => {
    const tl = Motion.timeline([{ _tag: "Show", scene: base }, {
      _tag: "Animate",
      targets: ["b"],
      duration: 200,
      curve: "linear",
      keyframes: [{ pose: { x: 40 } }, { pose: { y: -20 }, opacity: 0.5 }]
    }])
    expect(holderOf(tl.at(50), "b")).toMatchObject({ id: "b~a0", pose: { x: 20 } })
    expect(holderOf(tl.at(150), "b")).toMatchObject({ pose: { x: 40, y: -10 }, opacity: 0.75 })
    expect(holderOf(tl.at(5000), "b")).toMatchObject({ pose: { x: 40, y: -20 }, opacity: 0.5 })
    expect(tl.durationMs).toBe(200)
    // Less motion keeps the fade and cuts to where it ends.
    expect(holderOf(Motion.reduced(tl).at(150), "b")).toMatchObject({ pose: { x: 40, y: -20 }, opacity: 0.75 })
    // A keyframe at 0 starts there: the line drawn from nothing.
    const drawn = Motion.timeline([{ _tag: "Show", scene: base }, {
      _tag: "Animate",
      targets: ["line"],
      duration: 100,
      curve: "linear",
      keyframes: [{ at: 0, trim: 0 }, { trim: 1 }]
    }])
    const half = markOf(drawn.at(50), "line")
    expect(half === undefined ? 0 : Scene.bounds([half]).width).toBeCloseTo(200, 9)
  })

  it("emphasis stresses its targets and lets go; a highlight dims the rest meanwhile", () => {
    const stress = (preset: Motion.EmphasisName, duration: number) =>
      Motion.timeline([{ _tag: "Show", scene: base }, { _tag: "Emphasis", targets: ["b"], preset, duration }])
    const pulse = stress("pulse", 600)
    expect(scaleOf(holderOf(pulse.at(300), "b"))).toBeCloseTo(1.1, 9)
    expect(pulse.at(600)).toBe(base)
    expect(holderOf(stress("tilt", 400).at(200), "b")?.pose?.rotate).toBeCloseTo(6, 9)
    expect(holderOf(stress("shake", 500).at(500 / 16), "b")?.pose?.x).toBeGreaterThan(0)
    const highlight = stress("highlight", 1000)
    const mid = highlight.at(500)
    expect(scaleOf(holderOf(mid, "b"))).toBeCloseTo(1.06, 9)
    expect(opacityOf(mid, "b")).toBe(1)
    expect(opacityOf(mid, "a")).toBeCloseTo(0.3, 12)
    expect(opacityOf(mid, "line")).toBeCloseTo(0.3, 12)
    expect(highlight.at(1000)).toBe(base)
    // Less motion: no stress, the dimming kept.
    const calm = Motion.reduced(highlight).at(500)
    expect(holderOf(calm, "b")).toBeUndefined()
    expect(opacityOf(calm, "a")).toBeCloseTo(0.3, 9)
  })

  it("less motion lowers what moves to a short fade from its start, and lines fade instead of drawing", () => {
    const tl = Motion.timeline([
      { _tag: "Show", scene: base },
      { _tag: "Reveal", targets: ["b"], duration: 1000, preset: "rise" },
      { _tag: "Reveal", targets: ["line"], duration: 1000, start: { _tag: "With" } }
    ])
    const calm = Motion.reduced(tl)
    const at = calm.at(75)
    expect(holderOf(at, "b")).toBeUndefined()
    expect(opacityOf(at, "b")).toBeCloseTo(0.5, 12)
    expect(markOf(calm.at(150), "b")).toBe(markOf(base, "b"))
    const whole = markOf(at, "line")
    expect(whole === undefined ? 0 : Scene.bounds([whole]).width).toBe(400)
    expect(opacityOf(at, "line")).toBeCloseTo(0.075, 12)
  })

  it("a fixed frame sizes every scene, one of another size fitted by the frame's fit", () => {
    const frame = Viewport.make({ width: 800, height: 600 })
    const tl = Motion.timeline([{ _tag: "Show", scene: base }], { viewport: frame })
    expect(tl.viewport).toEqual(frame)
    const s = tl.at(0)
    expect([s.width, s.height, s.camera]).toEqual([800, 600, [2, 0, 0, 2, 0, 100]])
    const fitted = (fit: "cover" | "none") =>
      Motion.timeline([{ _tag: "Show", scene: base }], { viewport: Viewport.withFit(frame, fit) })
    expect(fitted("cover").at(0).camera).toEqual([3, 0, 0, 3, -200, 0])
    expect(fitted("none").at(0).camera).toEqual([1, 0, 0, 1, 200, 200])
    // A later scene of another size takes the same frame, through the transition too.
    const tall = Scene.overlay(Scene.empty(200, 400), [rect("a", 80)])
    const two = Motion.timeline([{ _tag: "Show", scene: base }, { _tag: "Show", scene: tall }], { viewport: frame })
    expect([two.at(two.durationMs / 2).width, two.at(two.durationMs / 2).height]).toEqual([800, 600])
    expect(two.at(two.durationMs).camera).toEqual([1.5, 0, 0, 1.5, 250, 0])
    const none = Motion.timeline([], { viewport: frame }).at(0)
    expect([none.width, none.height, none.marks]).toEqual([800, 600, []])
  })

  it("a camera frames a box, all, or names into the frame's safe box, zoom held in its limits, turned", () => {
    type Shot = Omit<Extract<Motion.Step, { readonly _tag: "Camera" }>, "_tag" | "duration">
    const shot = (camera: Shot, options?: Motion.TimelineOptions) =>
      Motion.timeline([{ _tag: "Show", scene: base }, { _tag: "Camera", duration: 0, ...camera }], options).at(0)
    const box = { x: 0, y: 0, width: 100, height: 50 }
    expect(shot({ frame: box, padding: 0 }).camera).toEqual([4, 0, 0, 4, 0, 0])
    expect(shot({ frame: box, padding: 0, maxZoom: 2 }).camera).toEqual([2, 0, 0, 2, 100, 50])
    expect(shot({ frame: "all", padding: 0 }).camera).toEqual([1, 0, 0, 1, 0, 30])
    expect(shot({ frame: "all", padding: 0, minZoom: 1.5 }).camera).toEqual([1.5, 0, 0, 1.5, -100, -5])
    expect(shot({ frame: ["nothing"] })).toBe(base)
    // Into the safe box, past the margins.
    const safe = shot({ frame: box, padding: 0 }, {
      viewport: Viewport.make({ width: 400, height: 200, safe: { top: 50 } })
    })
    expect(safe.camera).toEqual([3, 0, 0, 3, 50, 50])
    // A box is the scene's: through the frame's fit first.
    const fitted = shot({ frame: box, padding: 0 }, { viewport: Viewport.make({ width: 800, height: 600 }) })
    expect([apply(fitted.camera, 0, 0), apply(fitted.camera, 100, 50)]).toEqual([{ x: 0, y: 100 }, { x: 800, y: 500 }])
    // Turned a quarter, the box fits as it lies: its middle on the frame's, every corner inside.
    const turned = shot({ frame: box, padding: 0, rotate: 90 })
    const middle = apply(turned.camera, 50, 25)
    expect([middle.x, middle.y]).toEqual([expect.closeTo(200, 9), expect.closeTo(100, 9)])
    expect(turned.camera?.[1]).toBeCloseTo(2, 9)
    const corners: ReadonlyArray<readonly [number, number]> = [[0, 0], [100, 0], [0, 50], [100, 50]]
    for (const [x, y] of corners) {
      const p = apply(turned.camera, x, y)
      expect(p.x).toBeGreaterThanOrEqual(-1e-9)
      expect(p.x).toBeLessThanOrEqual(400 + 1e-9)
      expect(p.y).toBeGreaterThanOrEqual(-1e-9)
      expect(p.y).toBeLessThanOrEqual(200 + 1e-9)
    }
  })

  it("a group pinned to the viewport stays in frame px under the camera, and keeps its pin when revealed", () => {
    const hud: Scene.Scene = {
      ...base,
      groups: [{ id: "hud", space: "viewport" }],
      marks: [...base.marks, { ...label("score", 10, 20), group: "hud" }]
    }
    const frame = Viewport.make({ width: 800, height: 400 })
    const tl = Motion.timeline([
      { _tag: "Show", scene: hud },
      { _tag: "Reveal", targets: ["hud"], duration: 100, preset: "pop" },
      { _tag: "Camera", frame: ["c"], duration: 0 }
    ], { viewport: frame })
    // Held for the reveal, the group's holder takes its place in the viewport.
    const mid = tl.at(50)
    expect(groupOf(mid, "hud~0")).toMatchObject({ space: "viewport" })
    expect(groupOf(mid, "hud")?.parent).toBe("hud~0")
    // The camera moves the world, not the score.
    const still = Motion.timeline([{ _tag: "Show", scene: hud }], { viewport: frame }).at(0)
    const end = tl.at(100)
    expect(Scene.boundsOf(end, ["score"], 0)).toEqual(Scene.boundsOf(still, ["score"], 0))
    expect(Scene.boundsOf(end, ["c"], 0)).not.toEqual(Scene.boundsOf(still, ["c"], 0))
  })
})

describe("Motion with character", () => {
  it("an audit plays the timeline and says when: text the camera shrinks, and names nothing has", () => {
    const titled = Scene.overlay(base, [label("title", 20, 40)])
    const tl = Motion.timeline([
      { _tag: "Show", scene: titled },
      { _tag: "Hold", duration: 400 },
      { _tag: "Camera", frame: "all", duration: 0, maxZoom: 0.5 },
      { _tag: "Hold", duration: 400 },
      { _tag: "Reveal", targets: ["ghost"], duration: 100, preset: "zoom" },
      { _tag: "Hold", duration: 100, start: { _tag: "Cue", word: "later" } }
    ])
    const found = Array.map(Motion.audit(tl), (f) => [f.problem.code, f.problem.at, f.start, f.end])
    expect(found).toEqual([
      ["small-text", expect.any(globalThis.String), 400, 1000],
      ["unknown-preset", "/steps/4/preset", 800, 900],
      ["dangling-ref", "/steps/4/targets/0", 800, 900],
      ["dangling-ref", "/steps/5/start/word", 900, 1000]
    ])
    // A label and a group without a name start where the hold ends instead; the group is 30 ms long, and neither has an id.
    const hold = (duration: number): Motion.Step => ({ _tag: "Hold", duration })
    const words = Motion.timeline([
      hold(100),
      { _tag: "Label", name: "mid", start: { _tag: "Cue", word: "soon" } },
      { _tag: "Parallel", steps: [hold(20), hold(30)], start: { _tag: "Cue", word: "later" } },
      { _tag: "Sequence", name: "end", steps: [hold(40)], start: { _tag: "Cue", word: "last" } }
    ])
    expect(Array.map(Motion.audit(words), (f) => [f.problem.at, f.problem.message, f.start, f.end, f.clipId])).toEqual([
      ["/steps/1/start/word", "the narration never says soon", 100, 100, undefined],
      ["/steps/2/start/word", "the narration never says later", 100, 130, undefined],
      ["/steps/3/start/word", "the narration never says last", 130, 170, "3:end"]
    ])
    // The timeline's own presets are known; text outside the frame's safe box shows while it is there.
    const safe = Motion.timeline([{ _tag: "Show", scene: titled }, { _tag: "Hold", duration: 300 }, {
      _tag: "Reveal",
      targets: ["a"],
      duration: 100,
      preset: "zoom"
    }], {
      viewport: Viewport.make({ width: 400, height: 200, safe: { left: 60 } }),
      presets: { zoom: { _tag: "Pose", from: { scale: 3 } } }
    })
    expect(Array.map(Motion.audit(safe), (f) => [f.problem.code, f.start, f.end])).toEqual([[
      "outside-safe-area",
      0,
      400
    ]])
    const fallback = Motion.timeline([{ _tag: "Show", scene: base }, { _tag: "Hold", duration: 100 }], {
      reveal: "nope"
    })
    expect(Array.map(Motion.audit(fallback), (f) => [f.problem.code, f.problem.at, f.start, f.end])).toEqual([
      ["unknown-preset", "/reveal", 0, 100]
    ])
  })

  it("an audit keeps apart marks whose ids share a first word", () => {
    const legend = Scene.overlay(base, [label("legend a", 20, 40), label("legend b", 20, 60)])
    const tl = Motion.timeline([
      { _tag: "Show", scene: legend },
      { _tag: "Camera", frame: "all", duration: 0, maxZoom: 0.5 },
      { _tag: "Hold", duration: 400 }
    ])
    const small = Array.flatMap(Motion.audit(tl), (f) => (f.problem.code === "small-text" ? [f.problem.message] : []))
    expect(Array.map(small, (m) => String.split(m, " is ")[0]).sort()).toEqual(["legend a", "legend b"])
  })

  it("draws a mark that leaves through its groups as they mix, carried with what stays in them", () => {
    const at = (x: number): Scene.Scene => ({
      ...Scene.empty(400, 200),
      groups: [{ id: "g", transform: [1, 0, 0, 1, x, 0] }, { id: "inner", parent: "g" }]
    })
    const from = Scene.overlay(at(0), [{ ...rect("gone", 40), group: "inner" }, { ...rect("kept", 180), group: "g" }])
    const to = Scene.overlay(at(100), [{ ...rect("kept", 180), group: "g" }])
    const mid = Transition.between(from, to, { duration: 200 }).at(100)
    // Halfway `g` has gone 50 of its 100 px, and `inner` in it.
    expect(markOf(mid, "gone")?.group).toBe("inner")
    expect(groupOf(mid, "inner")?.parent).toBe("g")
    expect(groupOf(mid, "g")?.transform).toEqual([1, 0, 0, 1, 50, 0])
    const [was, now] = Array.map([from, mid], (s) => Scene.boundsOf(s, ["gone"], 0))
    expect([now?.x, now?.y]).toEqual([(was?.x ?? NaN) + 50, was?.y])
    // The later scene's groups are as they were, and a scene with no groups adds none.
    expect(Transition.between(base, base, { duration: 200 }).at(100).groups).toBeUndefined()
  })

  it("a reduced transition keeps what stands alike and cross-fades what moves, with work in proportion to the marks", () => {
    // Every mark is one part's, so each is looked up among all the others: once in time squared, 4.8 s for 5,663.
    const row = (prefix: string, n: number) =>
      Scene.overlay(
        Scene.empty(400, 200),
        globalThis.Array.from({ length: n }, (_, i) =>
          rect(`${prefix}${i}`, i % 2 === 0 ? i : i + (prefix === "b" ? 5 : 0), { part: "p" }))
      )
    const mid = Motion.reduced(Transition.between(row("a", 4), row("b", 4), { duration: 400 })).at(75)
    expect(Array.map(mid.marks, (m) => m.id).sort()).toEqual(["a1", "a3", "b0", "b1", "b2", "b3"])
    expect(markOf(mid, "b0")?.paint?.opacity).toBeUndefined()
    expect(markOf(mid, "b1")?.paint?.opacity).toBeCloseTo(0.5)
    /** How many marks a frame of two rows of `n` draws, and how often it reads something of theirs. */
    const work = (n: number) => {
      const seen = { reads: 0 }
      const get = (mark: Scene.Mark, key: string | symbol): unknown => {
        seen.reads++
        return Reflect.get(mark, key)
      }
      const watched = (scene: Scene.Scene) => ({
        ...scene,
        marks: Array.map(scene.marks, (m) => new Proxy(m, { get }))
      })
      const between = Transition.between(watched(row("a", n)), watched(row("b", n)), { duration: 400 })
      return { drawn: Motion.reduced(between).at(75).marks.length, reads: seen.reads }
    }
    const few = work(500)
    const many = work(1000)
    expect([few.drawn, many.drawn]).toEqual([750, 1500])
    // Twice the marks are read twice as often; looked up one by one, four times.
    expect(few.reads).toBeGreaterThan(500)
    expect(many.reads / few.reads).toBeLessThan(2.1)
  })

  it.effect("a registry adds presets over the outer ones, and a live timeline plays them", () =>
    Effect.gen(function*() {
      const zoom: Motion.PosePreset = { _tag: "Pose", from: { scale: 3 }, easing: "linear" }
      const spin: Motion.PosePreset = { _tag: "Pose", from: { rotate: 90 }, easing: "linear" }
      const read = Effect.gen(function*() {
        return (yield* Motion.Presets).presets
      })
      expect(yield* read).toEqual({})
      // An inner registry built over an outer one: both sets, the inner's winning a name they share.
      const over = (inner: Motion.Registry["presets"], outer: Motion.Registry["presets"]) =>
        read.pipe(Effect.provide(Motion.register(inner).pipe(Layer.provide(Motion.register(outer)))))
      expect(yield* over({ zoom }, { spin })).toEqual({ spin, zoom })
      expect(yield* over({ zoom: spin }, { zoom })).toEqual({ zoom: spin })
      const player = yield* Motion.player(Motion.show(base)).pipe(Effect.provide(Motion.register({ zoom })))
      const shown: Array<Scene.Scene> = []
      yield* Effect.forkChild(Stream.runForEach(player.frames, (s) => Effect.sync(() => shown.push(s))))
      yield* Effect.yieldNow
      yield* player.append(Motion.reveal("b", { duration: 100, preset: "zoom" }))
      yield* TestClock.adjust(50)
      yield* TestClock.adjust(100)
      yield* player.awaitSettled
      expect(Array.some(shown, (s) => scaleOf(holderOf(s, "b")) > 1)).toBe(true)
    }))

  it("curves past their ends move past them, but never to a negative size or an opacity outside 0 to 1", () => {
    const none = Scene.overlay(Scene.empty(400, 200), [rect("a", 40, { width: 0, height: 0, paint: { opacity: 0.2 } })])
    const full = Scene.overlay(Scene.empty(400, 200), [rect("a", 40, { width: 100, height: 100 })])
    expect(curve("anticipate")(0.1)).toBeLessThan(0)
    expect(markOf(Transition.between(none, full, { curve: "anticipate", duration: 1000 }).at(100), "a")).toMatchObject({
      width: 0,
      height: 0,
      paint: { opacity: 0.2 }
    })
    expect(curve("overshoot")(0.7)).toBeGreaterThan(1)
    const past = markOf(Transition.between(full, none, { curve: "overshoot", duration: 1000 }).at(700), "a")
    expect(past).toMatchObject({ width: 0, height: 0 })
    expect(past?.paint?.opacity).toBeCloseTo(0.2, 12)
    // A matrix mix carries on past its ends.
    expect(Morph.blendTransforms([[1, 0, 0, 1, 0, 0], [1, 0, 0, 1, 10, 0]], [-0.5, 1.5])).toEqual([1, 0, 0, 1, 15, 0])
  })
})
