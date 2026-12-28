/** The test kits on real types (a flowchart, a chart, an order type): `geometry`, random edits, scene snapshots. */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Look from "effect-diagram/Look"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Patch from "effect-diagram/Patch"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import { all as builtins } from "effect-diagram/Types"
import { Flowchart } from "effect-diagram/types/flowchart"
import { mermaid as flowchart } from "effect-diagram/types/flowchart/mermaid"
import type { Flowchart as FlowchartModel } from "effect-diagram/types/flowchart/model"
import { Pie } from "effect-diagram/types/pie"
import type { Model_ as PieModel } from "effect-diagram/types/pie"
import { Sequence } from "effect-diagram/types/sequence"
import type { Model_ as SequenceModel } from "effect-diagram/types/sequence"
import { mermaid as sequence } from "effect-diagram/types/sequence/mermaid"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { isRect, isText } from "./tags.ts"

/** A property check that found a counterexample. */
const isFalsified = /*#__PURE__*/ Data.taggedEnum<Arbitrary.CheckResult<unknown, unknown>>().$is("Falsified")

const read = <M>(codec: Mermaid.Codec<M>, text: string): M => {
  const r = Mermaid.read([codec])(text)
  if (Result.isFailure(r)) throw new Error("does not read")
  return r.success.model as M
}
const draw = <M, E>(diagram: Diagram.Diagram<M, E>, model: M, width = 600): Effect.Effect<Scene.Scene> =>
  Effect.map(Effect.orDie(Diagram.draw(diagram, model, { width })), (d) => d.scene).pipe(
    Effect.provide(Testing.fixedText())
  )

const flow = read(
  flowchart as Mermaid.Codec<FlowchartModel>,
  "flowchart TD\n  a[Start] --> b{Ok?}\n  b -->|yes| c[Done]\n  b -->|no| a"
)
const pie: PieModel = { slices: [{ label: "a", value: 1 }, { label: "b", value: 2 }, { label: "c", value: 3 }] }
const talk = read(
  sequence as Mermaid.Codec<SequenceModel>,
  "sequenceDiagram\n  Alice->>Bob: Hi\n  Bob-->>Alice: Hello\n  Note over Alice: thinks\n  Alice->>Bob: Bye"
)

/** The three types the kits are shown on. */
const types = [
  ["a flowchart", Flowchart, flow],
  ["a chart", Pie, pie],
  ["an order type", Sequence, talk]
] as const

describe("geometry", () => {
  const flowchart = draw(Flowchart, flow)

  it.effect("checks a flowchart where it is drawn: arrows reach their nodes, labels sit in them, nodes stay apart", () =>
    Effect.gen(function*() {
      const scene = yield* flowchart
      expect(Testing.geometry(scene, "edges/a->b", { near: "nodes/a" })).toEqual({ law: "geometry", ok: true })
      expect(Testing.geometry(scene, "edges/a->b#head0", { near: "nodes/b" }).ok).toBe(true)
      expect(Testing.geometry(scene, "nodes/a#label", { inside: "nodes/a" }).ok).toBe(true)
      expect(Testing.geometry(scene, "edges/b->c#label", { inside: "edges/b->c#back" }).ok).toBe(true)
      // A part key picks all its marks; an arrow that only touches a node is apart from it.
      expect(Testing.geometry(scene, "nodes/a", { apart: ["nodes/b", "nodes/c", "edges/b->a"] }).ok).toBe(true)
      expect(Testing.geometry(scene, "nodes/a", { near: { x: 48, y: 36 } }).ok).toBe(true)
    }))

  it.effect("reports a miss with its distance, and a name nothing draws", () =>
    Effect.gen(function*() {
      const scene = yield* flowchart
      expect(Testing.geometry(scene, "nodes/a", { near: "nodes/c" }).message).toBe("nodes/a is 184 px from nodes/c")
      expect(Testing.geometry(scene, "nodes/a", { inside: { x: 0, y: 0, width: 50, height: 50 } }).message)
        .toBe("nodes/a reaches 30.2 px outside 0, 0, 50 x 50")
      expect(Testing.geometry(scene, "nodes/a#label", { apart: ["nodes/a"] }).message)
        .toBe("nodes/a#label overlaps nodes/a by 14 px")
      expect(Testing.geometry(scene, "nodes/a#label", { apart: ["nodes/a"] }, 15).ok).toBe(true)
      expect(Testing.geometry(scene, "nodes/a", { near: "nodes/x" })).toMatchObject({
        ok: false,
        counterexample: { part: "nodes/a", near: "nodes/x" },
        message: "nodes/x is not drawn"
      })
    }))

  it.effect("checks a chart's wedges and an order type's messages", () =>
    Effect.gen(function*() {
      const wedges = yield* draw(Pie, pie)
      expect(Testing.geometry(wedges, "slices/a", { apart: ["slices/b", "slices/c"] }).ok).toBe(true)
      expect(Testing.geometry(wedges, "slices/a", { near: "slices/b" }).ok).toBe(true)
      expect(Testing.geometry(wedges, "slices/c#share", { inside: "slices/c" }).ok).toBe(true)
      const lines = yield* draw(Sequence, talk)
      // A part key that is also its main mark's id picks that mark (the head), so a lifeline goes by its own id;
      // the line stops short of Bob's lifeline, where its arrowhead takes over.
      expect(Testing.geometry(lines, "steps/Alice->Bob", { near: "participants/Alice#line" }).ok).toBe(true)
      expect(Testing.geometry(lines, "steps/Alice->Bob", { near: "participants/Bob#line" }).message)
        .toBe("steps/Alice->Bob is 8.1 px from participants/Bob#line")
      expect(Testing.geometry(lines, "steps/Alice->Bob#head", { near: "participants/Bob#line" }).ok).toBe(true)
      expect(
        Testing.geometry(lines, "steps/Alice->Bob#label", { apart: ["participants/Alice", "participants/Bob"] }).ok
      )
        .toBe(true)
      expect(Testing.geometry(lines, "steps/Alice->Bob#2", { inside: "steps/Alice->Bob" }).ok).toBe(false)
    }))
})

/** Every string in a value, keys too. */
const strings = (u: unknown): Array<string> =>
  typeof u === "string"
    ? [u]
    : Array.isArray(u)
    ? Array.flatMap(u, strings)
    : typeof u === "object" && u !== null
    ? Array.flatMap(Record.toEntries(u), ([k, v]) => [k, ...strings(v)])
    : []
/** `String.prototype.isWellFormed` (ES2024; the package's lib is ES2023). */
const isWellFormed = (s: string): boolean => (s as unknown as { isWellFormed: () => boolean }).isWellFormed()

describe("arbitrary", () => {
  // testing-property-models drew 51 of its 99 models (three a type at seed 7) with a lone surrogate (lane fixes-e).
  it.effect(
    "makes only well-formed UTF-16, in every type's models, keys too, over many seeds",
    () =>
      Effect.gen(function*() {
        const bad: Array<string> = []
        for (const diagram of Array.map(builtins, (codec): Diagram.Any => codec.diagram)) {
          for (let seed = 1; seed <= 12; seed++) {
            const models = yield* Arbitrary.sampleEffect(Testing.arbitrary(diagram), { count: 3, seed, size: 8 })
            for (const s of Array.flatMap(models, strings)) if (!isWellFormed(s)) bad.push(`${diagram.name} at ${seed}`)
          }
        }
        expect([...new Set(bad)]).toEqual([])
      }),
    120_000
  )
})

describe("edits", () => {
  for (const [name, diagram, model] of types) {
    it.effect(`every edit of ${name} applies and checks, leaving the model it gives`, () =>
      Effect.gen(function*() {
        const d = diagram as Diagram.Diagram<unknown, unknown>
        const runs = yield* Arbitrary.sampleEffect(Testing.edits(d, model), { count: 40, seed: 1 })
        const ops = new Set<string>()
        let count = 0
        for (const run of runs) {
          let at: unknown = model
          for (const edit of run) {
            const applied = Patch.apply(d)(at, edit.patch)
            expect(Result.isSuccess(applied) && applied.success).toEqual(edit.model)
            expect(edit.patch.length).toBeGreaterThan(0)
            for (const op of edit.patch) ops.add(op.op)
            at = edit.model
            count = count + 1
          }
        }
        expect(count).toBeGreaterThan(60)
        expect([...ops].sort()).toEqual(["add", "remove", "replace"])
        // The same seed gives the same edits.
        expect(yield* Arbitrary.sampleEffect(Testing.edits(d, model), { count: 40, seed: 1 })).toEqual(runs)
      }))
  }

  it.effect("serve an app's own edit handling as a property: its undo gives back the model before each edit", () =>
    Effect.gen(function*() {
      // A toy app that keeps a model and an undo stack of inverse patches.
      const app = (start: FlowchartModel) => {
        let model = start
        let undo = [] as Array<Patch.Patch>
        return {
          apply: (patch: Patch.Patch) => {
            const next = Patch.apply(Flowchart)(model, patch)
            if (Result.isSuccess(next)) {
              undo = [...undo, Result.getOrThrow(Patch.invert(Flowchart)(model, patch))]
              model = next.success
            }
          },
          undo: () => {
            const next = Patch.apply(Flowchart)(model, undo.pop() ?? [])
            if (Result.isSuccess(next)) model = next.success
          },
          model: () => model
        }
      }
      const same = Schema.toEquivalence(Flowchart.schema)
      const result = yield* Arbitrary.checkEffect(Testing.edits(Flowchart, flow), (run) => {
        const it = app(flow)
        for (const edit of run) it.apply(edit.patch)
        for (const edit of [...run].reverse()) {
          if (!same(it.model(), edit.model)) return false
          it.undo()
        }
        return same(it.model(), flow)
      }, { seed: 2, runs: 30 })
      expect(result._tag).toBe("Passed")
    }))

  it.effect("a failing property shrinks to one edit", () =>
    Effect.gen(function*() {
      const result = yield* Arbitrary.checkEffect(
        Testing.edits(Flowchart, flow),
        (run) => Array.every(run, (edit) => Array.some(edit.model.nodes, (n) => n.id === "a")),
        { seed: 3, runs: 200 }
      )
      expect(result._tag).toBe("Falsified")
      if (isFalsified(result)) expect(result.shrunkInput).toHaveLength(1)
    }))
})

describe("snapshot's palette", () => {
  it("writes the gradient a line is drawn in, and the colours in it, as it does a fill's", () => {
    const scene: Scene.Scene = {
      ...Scene.empty(40, 20),
      palette: { edge: { light: "#565e69" }, text: { light: "#1a2028", dark: "#eceff2" } },
      defs: {
        fills: {
          fade: {
            _tag: "LinearGradient",
            angle: 0,
            stops: [{ offset: 0, color: "text" }, { offset: 1, color: "#fff" }]
          }
        }
      },
      marks: [{
        _tag: "Rect",
        id: "box",
        role: "node",
        x: 0,
        y: 0,
        width: 40,
        height: 20,
        paint: { fill: "none", stroke: "fade" }
      }]
    }
    expect(Array.drop(String.split(Testing.snapshot(scene), "\n"), 1)).toEqual([
      "text #1a2028 #eceff2",
      "def fill fade LinearGradient angle=0 stops=(color=text offset=0),(color=#fff offset=1)",
      "box Rect 0 0 40 20 fill=none stroke=fade strokeWidth=1"
    ])
  })
})

describe("snapshot", () => {
  const flowchart = draw(Flowchart, flow)
  /** A mark said another way: what it is for, and paint and font as they are drawn anyway. */
  const same = (m: Scene.Mark): Scene.Mark => {
    const p = m.paint
    const paint = {
      ...p,
      opacity: p?.opacity ?? 1,
      dash: p?.dash ?? [],
      head: "arrow",
      tail: "dot",
      ...(p?.stroke === undefined ? { strokeWidth: 9 } : {})
    }
    const quiet = { class: "c", layer: "l", key: "k", row: 9, part: "p", label: "said", paint }
    if (!isText(m)) return { ...m, ...quiet }
    const font = { ...m.font, weight: m.font.weight ?? 400, lineHeight: m.lines.length > 1 ? m.font.lineHeight : 3 }
    return { ...m, ...quiet, font, paint: { ...paint, fill: p?.fill === "text" ? undefined : p?.fill } }
  }
  /** The lines of `b`'s snapshot that `a`'s does not hold. */
  const changed = (a: Scene.Scene, b: Scene.Scene) => {
    const before = new Set(String.split(Testing.snapshot(a), "\n"))
    return Array.filter(String.split(Testing.snapshot(b), "\n"), (line) => !before.has(line))
  }

  it.effect("writes a scene as stable text: its size, the colours used, then each mark by id, to a tenth of a pixel", () =>
    Effect.gen(function*() {
      const scene = yield* flowchart
      expect(Testing.snapshot(scene)).toMatchInlineSnapshot(`
        "flowchart 97x296
        border #808790 #6e757e
        canvas #ffffff #111418
        edge #565e69 #989fa8
        strong #202730 #dadee5
        surface #ffffff #191d23
        text #1a2028 #eceff2
        edges/a->b Path 40.5 56 40.5 68 37 68 37 80 37 88 37 96 37 104 37 116 40.5 110.2 40.5 122.2 fill=none stroke=edge strokeWidth=1.5
        edges/a->b#head0 Path 44.1 120.8 42.9 123.2 41.7 125.6 40.5 128 39.3 125.6 38.1 123.2 36.9 120.8 39.3 120.8 41.7 120.8 44.1 120.8 z fill=edge
        edges/b->c Path 48.5 168 48.5 180 48.5 180 48.5 192 48.5 200 48.5 208 48.5 216 48.5 228 48.5 222.2 48.5 234.2 fill=none stroke=edge strokeWidth=1.5
        edges/b->c#head0 Path 52.1 232.8 50.9 235.2 49.7 237.6 48.5 240 47.3 237.6 46.1 235.2 44.9 232.8 47.3 232.8 49.7 232.8 52.1 232.8 z fill=edge
        edges/b->a Path 56.5 128 56.5 116 60 116 60 104 60 96 60 88 60 80 60 68 56.5 73.8 56.5 61.8 fill=none stroke=edge strokeWidth=1.5
        edges/b->a#head0 Path 52.9 63.2 54.1 60.8 55.3 58.4 56.5 56 57.7 58.4 58.9 60.8 60.1 63.2 57.7 63.2 55.3 63.2 52.9 63.2 z fill=edge
        nodes/a Rect 17 16 63 40 r3 fill=surface stroke=border strokeWidth=1
        nodes/b Path 23.8 128 40.3 128 56.7 128 73.2 128 75.8 134.7 78.4 141.3 81 148 78.4 154.7 75.8 161.3 73.2 168 56.7 168 40.3 168 23.8 168 21.2 161.3 18.6 154.7 16 148 18.6 141.3 21.2 134.7 23.8 128 z fill=surface stroke=strong strokeWidth=1.5
        nodes/c Rect 20.5 240 56 40 r3 fill=surface stroke=border strokeWidth=1
        nodes/a#label Text 48.5 38.6 middle "Start" widths=35 font=14/400 "Geist ED" fill=text
        nodes/b#label Text 48.5 150.6 middle "Ok?" widths=21 font=14/400 "Geist ED" fill=text
        nodes/c#label Text 48.5 262.6 middle "Done" widths=28 font=14/400 "Geist ED" fill=text
        edges/b->c#back Rect 34 192 29 24 r3 fill=canvas
        edges/b->c#label Text 48.5 206.6 middle "yes" widths=21 font=14/400 "Geist ED" fill=text
        edges/b->a#back Rect 49 80 22 24 r3 fill=canvas
        edges/b->a#label Text 60 94.6 middle "no" widths=14 font=14/400 "Geist ED" fill=text"
      `)
      // A corner rounder than its box allows is drawn as round as the box allows.
      const round = (r: number) => ({
        ...scene,
        marks: Array.map(scene.marks, (m) => (m.id === "nodes/a" && isRect(m) ? { ...m, radius: r } : m))
      })
      expect(Testing.snapshot(round(1000))).toBe(Testing.snapshot(round(20)))
      expect(Testing.snapshot(round(19))).not.toBe(Testing.snapshot(round(20)))
    }))

  for (const [name, diagram, model] of types) {
    it.effect(`does not change for ${name} when nothing visible changes`, () =>
      Effect.gen(function*() {
        const d = diagram as Diagram.Diagram<unknown, unknown>
        const drawn = yield* draw(d, model)
        const text = Testing.snapshot(drawn)
        expect(Testing.snapshot(yield* draw(d, model))).toBe(text)
        // A description for screen readers, in the model.
        const described = yield* draw(d, { ...(model as object), description: "Said another way" })
        expect(described.description).toBe("Said another way")
        expect(Testing.snapshot(described)).toBe(text)
        // What the drawing reports, a colour no mark uses, each mark said another way; a millionth of a pixel.
        const quiet: Scene.Scene = {
          ...drawn,
          title: "Another title",
          engine: "another",
          layout: [],
          points: {},
          palette: { ...drawn.palette, unused: { light: "#123456" } },
          look: "another",
          provisional: true,
          marks: Array.map(drawn.marks, same)
        }
        expect(Testing.snapshot(quiet)).toBe(text)
        expect(Testing.snapshot(Scene.translate(drawn, { x: 1e-6, y: -1e-6 }))).toBe(text)
      }))
  }

  it("writes the defs the marks and groups name, the camera, each group, and each mark's clip, effects and blend", () => {
    const rect = (id: string, paint: Scene.Paint, over: Partial<Omit<Scene.Rect, "_tag">> = {}): Scene.Rect => ({
      _tag: "Rect",
      id,
      role: "node",
      x: 20,
      y: 20,
      width: 40,
      height: 40,
      paint,
      ...over
    })
    const styled = Scene.repaint({
      ...Scene.empty(100, 80),
      type: "test",
      camera: [2, 0, 0, 2, 0, 0],
      defs: {
        fills: {
          sky: {
            _tag: "LinearGradient",
            angle: 90,
            stops: [{ offset: 0, color: "accent" }, { offset: 1, color: "#ffffff", opacity: 0.5 }]
          },
          unused: { _tag: "Pattern", kind: "dots", size: 8, color: "text" }
        },
        effects: { lift: { _tag: "Shadow", dx: 0, dy: 4, blur: 8, color: "danger", opacity: 0.2 } }
      },
      groups: [{
        id: "card",
        transform: [1, 0, 0, 1, 5, 0],
        opacity: 0.5,
        clip: { _tag: "Ellipse", cx: 40, cy: 40, rx: 20, ry: 10 },
        effect: "sticker"
      }],
      marks: [
        rect("a", { fill: "sky", effect: ["lift", "shadow-sm"], blend: "multiply" }, {
          clip: { _tag: "Rect", x: 25, y: 25, width: 30, height: 30, radius: 4 }
        }),
        rect("b", { fill: "surface" }, { group: "card" })
      ]
    }, Look.standard)
    // A def no mark names is left out; a def's colours that are tokens are the palette's (accent, danger).
    expect(Testing.snapshot(styled)).toMatchInlineSnapshot(`
      "test 100x80
      accent #3764cd #94b7fe
      canvas #ffffff #111418
      danger #c92f33 #f2716a
      surface #ffffff #191d23
      def fill sky LinearGradient angle=90 stops=(color=accent offset=0),(color=#ffffff offset=1 opacity=0.5)
      def effect lift Shadow blur=8 color=danger dx=0 dy=4 opacity=0.2
      def effect shadow-sm Shadow blur=2 color=#000000 dx=0 dy=1 opacity=0.18
      def effect sticker Sticker color=#ffffff shadow=(blur=3 color=#000000 dx=0 dy=2 opacity=0.25) width=4
      camera 2 0 0 2 0 0
      group card transform=1 0 0 1 5 0 opacity=0.5 clip=ellipse 40 40 20 10 effect=sticker
      a Rect 20 20 40 40 fill=sky clip=rect 25 25 30 30 r4 effect=lift,shadow-sm blend=multiply
      b Rect 20 20 40 40 fill=surface group=card"
    `)
  })

  it.effect("changes where something visible changes, in the lines that show it", () =>
    Effect.gen(function*() {
      const scene = yield* flowchart
      // A label's words.
      const renamed = yield* draw(Flowchart, {
        ...flow,
        nodes: Array.map(flow.nodes, (n) => n.id === "c" ? { ...n, label: "Shipped" } : n)
      })
      expect(Array.filter(changed(scene, renamed), (line) => String.startsWith(line, "nodes/c#label Text")))
        .toHaveLength(
          1
        )
      expect(Array.join(changed(scene, renamed), "\n")).toContain("\"Shipped\"")
      // A colour's value: the palette's line, not the marks'.
      const [token = ""] = Array.filter(
        Record.keys(scene.palette),
        (t) => String.includes(Testing.snapshot(scene), `=${t} `)
      )
      const recoloured = { ...scene, palette: { ...scene.palette, [token]: { light: "#ff0000" } } }
      expect(changed(scene, recoloured)).toEqual([`${token} #ff0000`])
      // A box moved by a pixel: its line.
      const moved = {
        ...scene,
        marks: Array.map(scene.marks, (m) => (m.id === "nodes/a" && isRect(m) ? { ...m, y: m.y + 1 } : m))
      }
      expect(changed(scene, moved)).toHaveLength(1)
      expect(changed(scene, moved)[0]).toMatch(/^nodes\/a Rect /)
      // A chart's value, and an order type's message.
      const smaller = { slices: Array.map(pie.slices, (s) => (s.label === "c" ? { ...s, value: 1 } : s)) }
      expect(
        Array.some(
          changed(yield* draw(Pie, pie), yield* draw(Pie, smaller)),
          (line) => String.startsWith(line, "slices/c Path")
        )
      ).toBe(true)
      const said = {
        ...talk,
        steps: Array.map(talk.steps, (s) => ("text" in s && s.text === "Hi" ? { ...s, text: "Hey" } : s))
      }
      expect(Array.join(changed(yield* draw(Sequence, talk), yield* draw(Sequence, said)), "\n")).toContain("\"Hey\"")
    }))
})
