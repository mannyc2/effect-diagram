/**
 * Step 5: the ladder on a drawing whose width each setting decides, and `Diagram.draw` on the toy type. The gate's
 * figures print as they are checked: text scaled to a container, and r11's label overlaps on fitted scenes.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Fit from "effect-diagram/Fit"
import * as Kernel from "effect-diagram/Kernel"
import * as Layout from "effect-diagram/Layout"
import * as Scene from "effect-diagram/Scene"
import * as Svg from "effect-diagram/Svg"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import * as Arbitrary from "effect/Arbitrary"
import * as Effect from "effect/Effect"
import * as Stream from "effect/Stream"
import { cuts } from "../src/internal/run/cuts.ts"
import { drawable } from "./toy-draw.ts"
import { drawing, example, Model, options, Toy } from "./toy.ts"

/** A scene `width` px wide with one text of `size` px. */
const scene = (width: number, size: number): Scene.Scene =>
  Scene.overlay(Scene.empty(width, 100), [{
    _tag: "Text",
    id: "t",
    role: "label",
    x: 0,
    y: 20,
    lines: ["a"],
    widths: [8],
    font: { family: "Geist", size },
    anchor: "start"
  }])

/** A drawing 900 px wide left to right, 500 top to bottom, 300 on the rail; tight spacing takes off a fifth. */
const needs = (s: Layout.Settings): number =>
  (s.engine === "rail" ? 300 : s.direction === "TB" ? 500 : 900) * (s.spacing === undefined ? 1 : 0.8)
const draw = (size: number, seen?: Array<unknown>) => (model: unknown, s: Layout.Settings) => {
  seen?.push(model)
  return Kernel.done(scene(needs(s), size))
}
const forms: ReadonlyArray<Fit.Form<unknown>> = [
  { name: "wide", settings: () => ({ direction: "LR" }) },
  { name: "tall", settings: () => ({ direction: "TB" }) },
  { name: "rail", settings: () => ({ engine: "rail" }) }
]
const fit = (
  width: number | undefined,
  size: number,
  authored: Layout.Settings = {},
  list: ReadonlyArray<Fit.Form<unknown>> = forms
): Scene.Scene => Effect.runSync(Kernel.run(Fit.run(draw(size), list, {}, authored, { width }), "fit"))
const codes = (s: Scene.Scene) => s.fit.problems.map((p) => p.code)

describe("Fit.run: the ladder", () => {
  it("draws the first form that fits, at natural size", () => {
    const s = fit(1000, 14)
    expect(s.fit).toMatchObject({ form: "wide", given: 1000, needed: 900, scale: 1, smallestText: 14, problems: [] })
    expect(s.fit.tried).toEqual([{ form: "wide", needed: 900, smallestText: 14 }])
    expect(s.fit.changes).toContainEqual({ op: "add", path: "/layout/direction", value: "LR" })
  })

  it("leaves a width-less drawing at its natural size", () => {
    expect(fit(undefined, 14).fit).toMatchObject({ form: "wide", given: undefined, scale: 1 })
  })

  it("tightens before it scales, and scales no further than the floor", () => {
    const tight = fit(750, 14)
    expect(tight.fit).toMatchObject({ form: "wide", scale: 1, needed: 720 })
    expect(tight.fit.changes).toContainEqual({ op: "add", path: "/layout/spacing", value: { node: 16, rank: 24 } })
    const scaled = fit(650, 14)
    expect(scaled.fit.form).toBe("wide")
    expect(scaled.fit.scale).toBeCloseTo(650 / 720)
    expect(scaled.fit.smallestText).toBeCloseTo(14 * 650 / 720)
  })

  it("skips the scale rung for text already on the floor, and the tight rung for `tight: false`", () => {
    const floor = fit(650, 12)
    expect(floor.fit).toMatchObject({ form: "tall", scale: 1, smallestText: 12 })
    expect(codes(floor)).toEqual(["form-changed"])
    const loose = fit(650, 12, {}, [{ ...forms[0]!, tight: false }, ...forms.slice(1)])
    expect(loose.fit.tried.map((t) => t.form)).toEqual(["wide", "tall"])
  })

  it("passes by unlaid a form whose need can neither fit nor scale within the floor, never the last held", () => {
    const laid: Array<string> = []
    const counted = (model: unknown, s: Layout.Settings) => {
      laid.push(s.engine ?? s.direction ?? "")
      return draw(14)(model, s)
    }
    const context = () => ({}) as Diagram.Context
    const told = (width: number, smallestText: number, at = 0): ReadonlyArray<Fit.Form<unknown>> =>
      forms.map((f, i) => (i === at ? { ...f, tight: false, needs: () => ({ width, smallestText }) } : f))
    const run = (width: number, list: ReadonlyArray<Fit.Form<unknown>>) => {
      laid.length = 0
      return Effect.runSync(Kernel.run(Fit.run(counted, list, {}, {}, { width, context }), "fit"))
    }
    // 900 in 700 scales to 0.78, under the floor's 12 / 14: passed by, its estimate kept.
    expect(run(700, told(900, 14)).fit).toMatchObject({ form: "tall", tried: [{ form: "wide", needed: 900 }, {}] })
    expect(laid).toEqual(["TB"])
    // In 800 it scales to 0.89, within the floor: laid out and drawn scaled, as with no need said.
    expect(run(800, told(900, 14)).fit).toMatchObject({ form: "wide", scale: 800 / 900 })
    expect(laid).toEqual(["LR"])
    // A need with no text to go by, or on the last form, is laid out all the same.
    expect(run(700, told(900, 0)).fit.form).toBe("tall")
    expect(laid).toEqual(["LR", "TB"])
    expect(run(200, told(300, 14, 2)).fit.form).toBe("rail")
    expect(laid).toEqual(["LR", "LR", "TB", "TB", "rail"])
    // Without a context to give it, a form's need is not asked.
    expect(Effect.runSync(Kernel.run(Fit.run(counted, told(900, 14), {}, {}, { width: 700 }), "fit")).fit.form).toBe(
      "tall"
    )
  })

  it("scrolls at the floor when no form fits, with the overflow in px", () => {
    const s = fit(200, 14)
    expect(s.fit.form).toBe("rail")
    expect(s.fit.scale).toBeCloseTo(12 / 14)
    expect(s.fit.smallestText).toBeCloseTo(12)
    const scrolls = s.fit.problems.find((p) => p.code === "scrolls")
    expect(scrolls?.expected).toEqual({ room: 200, needs: 206, overflow: 6 })
    expect(codes(s)).toEqual(["form-changed", "scrolls", "text-floor"])
  })

  it("holds an authored direction where the drawing fits, and turns it where it would scroll", () => {
    const two = forms.slice(0, 2)
    const held = fit(1000, 12, { direction: "TB" }, two)
    expect(held.fit).toMatchObject({ form: "wide", needed: 500 })
    const turned = fit(650, 12, { direction: "LR" }, two)
    expect(turned.fit.form).toBe("tall")
    expect(turned.fit.tried.map((t) => t.form)).toEqual([
      "wide",
      "wide (tight)",
      "tall",
      "tall (tight)",
      "tall (turned)"
    ])
    expect(turned.fit.changes).toContainEqual({ op: "replace", path: "/layout/direction", value: "TB" })
    expect(turned.fit.problems[0]).toMatchObject({ code: "form-changed", expected: "tall" })
    expect(turned.fit.problems[0]?.message).toContain("turned")
    // Tall with the direction held has wide's settings: its two attempts take wide's scenes, not drawn again.
    const seen: Array<unknown> = []
    Effect.runSync(Kernel.run(Fit.run(draw(12, seen), two, {}, { direction: "LR" }, { width: 650 }), "fit"))
    expect(seen).toHaveLength(3)
  })

  it("draws the attempt the last scene goes to from it, where an earlier attempt had its settings", () => {
    // The last scene was drawn tall with the direction held: tall gets it, though wide's scene has tall's settings.
    const last: Scene.Scene = { ...scene(900, 12), fit: { ...scene(900, 12).fit, form: "tall" } }
    const given: Array<Scene.Scene | undefined> = []
    const from = (model: unknown, s: Layout.Settings, _: number | undefined, previous?: Scene.Scene) => {
      given.push(previous)
      return draw(12)(model, s)
    }
    const options = { width: 650, previous: last }
    Effect.runSync(Kernel.run(Fit.run(from, forms.slice(0, 2), {}, { direction: "LR" }, options), "fit"))
    expect(given).toEqual([undefined, undefined, last, undefined])
  })

  it("scrolls in the last form with the author's direction held, after trying it turned", () => {
    const s = fit(200, 12, { direction: "LR" })
    expect(s.fit.tried.map((t) => t.form).slice(-3)).toEqual(["rail (tight)", "tall (turned)", "tall (tight) (turned)"])
    expect(s.fit).toMatchObject({ form: "rail", needed: 240, scale: 1 })
    expect(s.fit.problems.find((p) => p.code === "scrolls")?.expected).toEqual({ room: 200, needs: 240, overflow: 40 })
  })

  it("keeps `as-written` at every width, reporting too-narrow with a fix that removes it", () => {
    const s = fit(400, 12, { forms: ["as-written"], direction: "LR" })
    expect(s.fit.form).toBe("as-written")
    const narrow = s.fit.problems.find((p) => p.code === "too-narrow")
    expect(narrow).toMatchObject({ at: "/layout/forms", fix: [{ op: "remove", path: "/layout/forms" }] })
  })

  it("reports too-narrow for an authored key a form wanted changed", () => {
    const s = fit(100, 12, { engine: "layered" })
    expect(s.fit.problems.find((p) => p.code === "too-narrow")).toMatchObject({
      at: "/layout/engine",
      fix: [{ op: "remove", path: "/layout/engine" }]
    })
  })

  it("draws a form's restatement, recorded in the changes and reported part by part", () => {
    const seen: Array<unknown> = []
    const model = { nodes: [{ id: "a", label: "A long label" }, { id: "b" }] }
    const short: Fit.Form<unknown> = {
      name: "short",
      restate: () => [{ op: "replace", path: "/nodes/a/label", value: "A" }, { op: "remove", path: "/nodes/b" }]
    }
    const out = Effect.runSync(Kernel.run(Fit.run(draw(14, seen), [short], model, {}, { width: 1000 }), "fit"))
    expect(seen).toEqual([{ nodes: [{ id: "a", label: "A" }] }])
    expect(model.nodes[0]?.label).toBe("A long label")
    const said = out.fit.problems.map((p) => [p.code, p.severity, p.at])
    expect(said).toEqual([["form-changed", "info", "/nodes/a/label"], ["omitted", "warning", "/nodes/b"]])
    expect(out.fit.changes).toContainEqual({
      op: "replace",
      path: "/nodes/a/label",
      value: "A"
    })
  })

  it("finds the widths where the form changes by bisection", () => {
    const cuts = Fit.boundaries(draw(12), forms, {}, {}, { min: 200, max: 1440, step: 4 })
    expect(cuts.map((c) => c.form)).toEqual(["rail", "tall", "wide"])
    expect(cuts[1]?.from).toBeGreaterThan(396)
    expect(cuts[1]?.from).toBeLessThanOrEqual(404)
    expect(cuts[2]?.from).toBeGreaterThan(716)
    expect(cuts[2]?.from).toBeLessThanOrEqual(724)
  })

  it("guards cuts(NaN), width <= 0 / NaN, minText: NaN, tighter form spacing, structural spacing, and as-written anywhere", () => {
    expect(cuts((w) => (w < 50 ? "a" : "b"), { min: 0, max: 100, step: NaN }).map((c) => c.form)).toEqual(["a", "b"])
    expect(cuts(() => "a", { min: NaN, max: 100 })).toEqual([])
    expect(cuts(() => "a", { min: 100, max: 50 })).toEqual([])
    // width: 0 with no text never silently returns scale: 0; emits scrolls with positive scale.
    const noTextDraw = () => Kernel.done(Scene.empty(200, 100))
    const zero = Effect.runSync(Kernel.run(Fit.run(noTextDraw, forms, {}, {}, { width: 0 }), "fit"))
    expect(zero.fit.scale).toBeGreaterThan(0)
    expect(codes(zero)).toContain("scrolls")
    const nanOpt = Effect.runSync(Kernel.run(Fit.run(draw(14), forms, {}, {}, { width: NaN, minText: NaN }), "fit"))
    expect(Number.isFinite(nanOpt.fit.scale)).toBe(true)
    // tight rung does not loosen a form's already-tighter spacing or duplicate /layout/spacing in changes.
    const seenSpacing: Array<Layout.Settings["spacing"]> = []
    const tightForm: Fit.Form<unknown> = { name: "dense", settings: () => ({ spacing: { node: 8, rank: 10 } }) }
    const res = Effect.runSync(
      Kernel.run(
        Fit.run(
          (_, s) => {
            seenSpacing.push(s.spacing)
            return Kernel.done(scene(500, 12))
          },
          [tightForm],
          {},
          {},
          { width: 300 }
        ),
        "fit"
      )
    )
    expect(seenSpacing.every((s) => (s?.node ?? 99) <= 8 && (s?.rank ?? 99) <= 10)).toBe(true)
    expect(res.fit.changes.filter((c) => c.path === "/layout/spacing").length).toBeLessThanOrEqual(1)
    // Structural spacing equality (!Keys.same): identical authored spacing records no spacing change.
    const sameSp = Effect.runSync(
      Kernel.run(Fit.run(draw(14), [tightForm], {}, { spacing: { node: 8, rank: 10 } }, { width: 1000 }), "fit")
    )
    expect(sameSp.fit.changes.filter((c) => c.path === "/layout/spacing")).toEqual([])
    // as-written honored anywhere in forms, not only at index 0.
    const aw = fit(400, 12, { forms: ["wide", "as-written"], direction: "LR" })
    expect(aw.fit.form).toBe("as-written")
    // Fit.boundaries strips phantom "" when a run never finishes.
    const stuck = (): Kernel.Run<Scene.Scene> => Kernel.make({ init: () => null, step: () => ({ units: 1 }) })
    expect(Fit.boundaries(stuck, forms, {}, {}, { min: 200, max: 400 })).toEqual([])
  })
})

const ids = ["plan", "draft", "review", "revise", "approve", "publish", "measure", "archive"]
/** A chain of eight steps, three in a group: wide at 1440, tall below. */
const chain: Model = {
  title: "Pipeline",
  nodes: ids.map((id, i) => ({ id, label: `${id} step`, ...(i > 0 && i < 4 ? { group: "work" } : {}) })),
  edges: ids.slice(1).map((id, i) => ({ from: ids[i] ?? "", to: id, ...(i % 2 === 0 ? { label: `then ${i}` } : {}) })),
  groups: [{ id: "work", label: "Writing" }],
  notes: [{ type: "text", id: "n1", text: "Each step hands its work to the next.", on: "plan" }]
}

/** An engine that waits: layered's placement, a promise away, moved 40 px right. */
const waits = (calls: Array<string>) =>
  Layout.engine({
    name: "waits",
    honors: [],
    effect: (graph, spacing) =>
      Effect.promise(async () => calls.push(graph.nodes.map((n) => n.id).join(","))).pipe(
        Effect.andThen(Kernel.run(Layout.layered.run(graph, spacing), "layered")),
        Effect.map((placed) => ({ ...placed, width: placed.width + 40, x: placed.x.map((x) => x + 40) })),
        Effect.orDie
      )
  })
const rectOf = (s: Scene.Scene, id: string) => s.marks.find((m): m is Scene.Rect => m.id === id && m._tag === "Rect")

describe("Diagram.draw", () => {
  it.effect("draw at the look's reading width when no width is given", () =>
    Effect.gen(function*() {
      const { problems, scene } = yield* Diagram.draw(drawable)(chain)
      expect(scene.fit).toMatchObject({ given: 816, form: "tall" })
      expect(scene.look).toBe("standard")
      expect(problems.map((p) => p.code)).toEqual(["form-changed"])
    }).pipe(Effect.provide(Text.layerBuiltin)))

  it.effect("run an engine that waits, offered with Layout.register", () =>
    Effect.gen(function*() {
      const calls: Array<string> = []
      const options = { width: 1440, layout: { engine: "waits" } }
      const drawn = yield* Diagram.draw(Toy)(example, options).pipe(Effect.provide(Layout.register([waits(calls)])))
      const layered = yield* Diagram.draw(Toy)(example, { width: 1440 })
      expect(drawn.scene.engine).toBe("waits")
      expect(calls).toEqual(["draft,review,done"])
      expect(drawn.problems.filter((p) => p.code === "unhonored")).toEqual([])
      expect((rectOf(drawn.scene, "nodes/done")?.x ?? 0) - (rectOf(layered.scene, "nodes/done")?.x ?? 0)).toBeCloseTo(
        40
      )
      expect(layered.scene.engine).toBe("layered")
    }).pipe(Effect.provide(Text.layerBuiltin)))

  it.effect("salvage unknown input before drawing it", () =>
    Effect.gen(function*() {
      const input = { ...example, edges: [...example.edges, { from: "draft", to: "nowhere" }] }
      const drawn = yield* Diagram.drawUnknown(Toy)(input)
      expect(drawn.problems.map((p) => p.code)).toContain("dangling-ref")
      expect(drawn.scene.marks.length).toBeGreaterThan(0)
    }).pipe(Effect.provide(Text.layerBuiltin)))

  it.effect("re-form at each width of a resizing box", () =>
    Effect.gen(function*() {
      const drawn = yield* Stream.runCollect(Diagram.atWidths(Toy)(chain, Stream.make(1440, 390)))
      expect(Array.from(drawn, (d) => [d.scene.fit.given, d.scene.fit.form])).toEqual([[1440, "wide"], [390, "tall"]])
    }).pipe(Effect.provide(Text.layerBuiltin)))

  it.effect("draw one scene per form range for Svg.responsive", () =>
    Effect.gen(function*() {
      const ranges = yield* Diagram.responsive(Toy)(chain, { min: 320, max: 1440 })
      expect(ranges.map((r) => r.drawn.scene.fit.form)).toEqual(["tall", "wide"])
      expect(ranges[0]?.from).toBe(320)
      const html = Svg.responsive(ranges.map((r) => ({ from: r.from, scene: r.drawn.scene })))
      expect(html.match(/<svg/g)).toHaveLength(2)
    }).pipe(Effect.provide(Text.layerBuiltin)))

  it.effect("take each range's drawing from the bisection that found it, as drawn again, unless a draw differs", () =>
    Effect.gen(function*() {
      const widths: Array<number | undefined> = []
      const Counted = Diagram.make(Model, { ...options, drawing: (m, c) => (widths.push(c.width), drawing(m, c)) })
      // Each range's width is laid out once per attempt its fit tried; drawing it again would lay those out twice.
      const ranges = (extra: Diagram.DrawOptions = {}) =>
        Effect.gen(function*() {
          widths.length = 0
          const got = yield* Diagram.responsive(Counted)(chain, { ...extra, min: 320, max: 1440 })
          const again = yield* Effect.forEach(got, (r) => Diagram.draw(Toy)(chain, { ...extra, width: r.from }), {
            concurrency: 1
          })
          expect(got.map((r) => [Svg.write(r.drawn.scene), r.drawn.problems])).toEqual(
            again.map((d) => [Svg.write(d.scene), d.problems])
          )
          return got.map((r) => widths.filter((w) => w === r.from).length / r.drawn.scene.fit.tried.length)
        })
      expect(yield* ranges()).toEqual([1, 1])
      expect(yield* ranges({ minText: 13 })).toEqual([2, 2])
      expect(yield* Effect.provide(ranges(), Layout.register([waits([])]))).toEqual([2, 2])
    }).pipe(Effect.provide(Text.layerBuiltin)))

  it.effect("report a drawing that throws instead of throwing", () =>
    Effect.gen(function*() {
      const broken: Diagram.Drawable<Model> = { ...drawable, drawing: () => Kernel.done(null as never) }
      const { problems } = yield* Diagram.draw(broken)(example)
      expect(problems).toMatchObject([{ code: "omitted", severity: "error" }])
    }).pipe(Effect.provide(Text.layerBuiltin)))
})

/** Example and fifty generated models, as the laws sample them. */
const samples = Effect.map(
  Arbitrary.sampleEffect(Testing.arbitrary(Toy), { count: 50, seed: 1, size: 8 }),
  (models): ReadonlyArray<Model> => [example, chain, ...models]
)
const median = (xs: ReadonlyArray<number>) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? NaN

describe("the gate on the toy type", () => {
  it.effect("keeps text at least as large as today's when a width-less drawing is scaled to its container", () =>
    Effect.gen(function*() {
      const drawn = yield* Effect.forEach(yield* samples, (m) => Diagram.draw(Toy)(m), { concurrency: 1 })
      const scenes = drawn.map((d) => d.scene).filter((s) => s.fit.smallestText > 0)
      for (const [container, today] of [[390, 5.73], [768, 11.28]] as const) {
        const sizes = scenes.map((s) => s.fit.smallestText * Math.min(1, container / (s.width * s.fit.scale)))
        // @effect-diagnostics-next-line globalConsoleInEffect:off
        console.log(
          `text scaled to ${container} px: smallest ${Math.min(...sizes).toFixed(2)} px, median ${
            median(sizes).toFixed(2)
          } over ${sizes.length} drawings (today ${today})`
        )
        expect(Math.min(...sizes)).toBeGreaterThanOrEqual(today)
      }
    }).pipe(Effect.provide(Text.layerBuiltin)))

  it.effect("reports every label overlap r11 counts on fitted scenes", () =>
    Effect.gen(function*() {
      let pairs = 0
      let unreported = 0
      let drawings = 0
      for (const model of yield* samples) {
        for (let width = 320; width <= 1440; width += 80) {
          const { problems, scene } = yield* Diagram.draw(Toy)(model, { width })
          drawings++
          for (const [a, b] of r11(scene)) {
            pairs++
            const said = (x: string, y: string) =>
              problems.some((p) => p.code === "overlap" && p.message.startsWith(x) && p.related?.includes(y) === true)
            if (!said(a, b) && !said(b, a)) unreported++
          }
        }
      }
      // @effect-diagnostics-next-line globalConsoleInEffect:off
      console.log(`r11 label overlaps on ${drawings} fitted scenes: ${pairs}, unreported ${unreported}`)
      expect(unreported).toBe(0)
    }).pipe(Effect.provide(Text.layerBuiltin)))
})

/**
 * r11's overlap count (bench/audit/harness.js), on a scene's geometry: text boxes from above the first baseline to
 * below the last, at the drawn scale, inset 20% vertically; a pair overlaps past 2 px² and 3% of the smaller box.
 */
const r11 = (scene: Scene.Scene): Array<readonly [string, string]> => {
  const k = scene.fit.scale
  const boxes = scene.marks.flatMap((m) => {
    if (m._tag !== "Text" || m.lines.every((l) => l === "")) return []
    const w = Math.max(0, ...m.widths)
    const x = m.anchor === "start" ? m.x : m.anchor === "middle" ? m.x - w / 2 : m.x - w
    const h = (m.font.lineHeight ?? 1.25) * m.font.size * (m.lines.length - 1) + m.font.size * 1.2
    const top = m.y - m.font.size * 0.95
    return [{ id: m.id, l: x * k, r: (x + w) * k, t: (top + 0.2 * h) * k, b: (top + 0.8 * h) * k }]
  })
  const out: Array<readonly [string, string]> = []
  boxes.forEach((a, i) =>
    boxes.slice(i + 1).forEach((b) => {
      const area = Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) *
        Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t))
      const small = Math.min((a.r - a.l) * (a.b - a.t), (b.r - b.l) * (b.b - b.t))
      if (area > 2 && area > 0.03 * small) out.push([a.id, b.id])
    })
  )
  return out
}
