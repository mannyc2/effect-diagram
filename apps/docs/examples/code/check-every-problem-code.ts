// Every built-in problem code, each raised by the smallest model found for it, through the public API alone: a
// model's checks (`Diagram.problems`), a text read (`Mermaid.read`), a drawing at a width (`Diagram.draw`), a
// drawing's lint (`Scene.lint`) or a look's audit (`Look.audit`). `raise` runs every case and keeps the problem
// with its code, fix and all; a case whose model no longer raises its code comes back without one.
import * as Diagram from "effect-diagram/Diagram"
import * as Look from "effect-diagram/Look"
import * as Mermaid from "effect-diagram/Mermaid"
import type * as Problem from "effect-diagram/Problem"
import * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import { mermaid as cynefin } from "effect-diagram/types/cynefin/mermaid"
import { mermaid as flowchart } from "effect-diagram/types/flowchart/mermaid"
import { mermaid as gantt } from "effect-diagram/types/gantt/mermaid"
import { mermaid as kanban } from "effect-diagram/types/kanban/mermaid"
import { mermaid as pie } from "effect-diagram/types/pie/mermaid"
import { mermaid as treemap } from "effect-diagram/types/treemap/mermaid"
import { mermaid as wardley } from "effect-diagram/types/wardley/mermaid"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"

// oxlint-disable-next-line typescript/no-explicit-any -- one list holds every type's codec
const codecs: ReadonlyArray<Mermaid.Codec<any>> = [cynefin, flowchart, gantt, kanban, pie, treemap, wardley]
const measured = <A>(effect: Effect.Effect<A, never, Text.TextMetrics>): A =>
  Effect.runSync(Effect.provideService(effect, Text.TextMetrics, Text.metricsBuiltin))

/** What reading a text finds, whether it reads or not. */
const read = (text: string): ReadonlyArray<Problem.Problem> => {
  const r = Mermaid.read(codecs)(text)
  if (Result.isSuccess(r)) return r.success.problems
  return r.failure.reason._tag === "TooLarge" ? [] : r.failure.reason.problems
}
/** What a flowchart model's checks find, within a budget. */
const check = (model: unknown, maxParts?: number) =>
  Diagram.problems(flowchart.diagram)(model, maxParts === undefined ? {} : { budget: { maxParts } })
/** A flowchart model drawn, its layout rules at work: what its checks and its drawing found. */
const layOut = (model: unknown, width?: number) => {
  const { model: checked, problems } = Diagram.salvage(flowchart.diagram)(model)
  return [...problems, ...measured(Diagram.draw(flowchart.diagram)(checked, { width })).problems]
}
/** A text read, salvaged and drawn at a width in the standard look and `override`. */
const drawn = (text: string, width: number, override?: Look.Override) => {
  const r = Mermaid.read(codecs)(text)
  if (Result.isFailure(r)) throw new Error(`${text} does not read`)
  const diagram = codecs.find((c) => c.diagram.name === r.success.type)?.diagram
  if (diagram === undefined) throw new Error(`no codec draws ${r.success.type}`)
  const { model, problems } = Diagram.salvage(diagram)(r.success.model)
  const out = measured(Diagram.draw(diagram)(model, { width, look: Look.merge(Look.standard, override) }))
  return { problems: [...r.success.problems, ...problems, ...out.problems], scene: out.scene }
}
const draw = (text: string, width: number, override?: Look.Override) => drawn(text, width, override).problems
/** A look's audit: the standard look with `override` merged in. */
const audit = (override: Look.Override) => Look.audit(Look.merge(Look.standard, override))

const ids = Array.from({ length: 8 }, (_, i) => `s${i + 1}`)
/** Eight steps in a line, held across: no narrow form may turn them. */
const heldAcross = {
  nodes: ids.map((id) => ({ id })),
  edges: ids.slice(1).map((to, i) => ({ from: ids[i], to })),
  layout: { direction: "LR", forms: ["as-written"] }
}
const nineSlices = Array.from({ length: 9 }, (_, i) => `  "slice ${i + 1}" : ${i + 1}`).join("\n")
const { caption } = Look.standard.metrics.type

export interface Case {
  readonly code: Problem.Code
  /** The model, in a few words. */
  readonly model: string
  readonly raise: () => ReadonlyArray<Problem.Problem>
}

export const cases: ReadonlyArray<Case> = [
  // The model: its checks.
  {
    code: "duplicate-id",
    model: "two nodes named a",
    raise: () => check({ nodes: [{ id: "a" }, { id: "a" }], edges: [] })
  },
  {
    code: "dangling-ref",
    model: "a line to b, and no b",
    raise: () => check({ nodes: [{ id: "a" }], edges: [{ from: "a", to: "b" }] })
  },
  {
    code: "wrong-value",
    model: "a layout rule tagged Pinn",
    raise: () => check({ nodes: [{ id: "a" }], edges: [], layout: { rules: [{ _tag: "Pinn", part: "a" }] } })
  },
  { code: "missing-field", model: "a flowchart with no edges", raise: () => check({ nodes: [{ id: "a" }] }) },
  {
    code: "unknown-field",
    model: "a node's lable",
    raise: () => check({ nodes: [{ id: "a", lable: "A" }], edges: [] })
  },
  {
    code: "cycle",
    model: "group g in h, h in g",
    raise: () => check({ nodes: [], edges: [], groups: [{ id: "g", parent: "h" }, { id: "h", parent: "g" }] })
  },
  {
    code: "too-large",
    model: "two nodes, a budget of one part",
    raise: () => check({ nodes: [{ id: "a" }, { id: "b" }], edges: [] }, 1)
  },
  // Text in and out: reading.
  { code: "syntax", model: "a line to nothing", raise: () => read("flowchart LR\n  a -->") },
  { code: "unsupported", model: "a node of shape blob", raise: () => read("flowchart LR\n  a@{ shape: blob }") },
  {
    code: "lossy",
    model: "an init directive",
    raise: () => read(`%%{init: {"theme": "dark"}}%%\nflowchart LR\n  a --> b`)
  },
  // Layout: the rules.
  {
    code: "unhonored",
    model: "a Gap rule, laid out layered",
    raise: () =>
      layOut({
        nodes: [{ id: "a" }, { id: "b" }],
        edges: [{ from: "a", to: "b" }],
        layout: { rules: [{ _tag: "Gap", from: "a", to: "b", axis: "x", min: 100 }] }
      })
  },
  {
    code: "unmet",
    model: "a nudge on a group",
    raise: () =>
      layOut({
        nodes: [{ id: "a", group: "g" }],
        edges: [],
        groups: [{ id: "g" }],
        layout: { rules: [{ _tag: "Nudge", targets: ["g"], dx: 1 }] }
      })
  },
  {
    code: "clash",
    model: "two pins, then an align",
    raise: () =>
      layOut({
        nodes: [{ id: "a" }, { id: "b" }, { id: "c" }],
        edges: [{ from: "a", to: "b" }, { from: "a", to: "c" }],
        layout: {
          rules: [{ _tag: "Pin", part: "b", x: 100 }, { _tag: "Pin", part: "c", x: 300 }, {
            _tag: "Align",
            targets: ["b", "c"],
            axis: "x"
          }]
        }
      })
  },
  {
    code: "pin-against-flow",
    model: "b pinned before a, its source",
    raise: () =>
      layOut({
        nodes: [{ id: "a" }, { id: "b" }],
        edges: [{ from: "a", to: "b" }],
        layout: { direction: "LR", rules: [{ _tag: "Pin", part: "b", x: 0 }] }
      })
  },
  {
    code: "unknown-engine",
    model: "the engine elk",
    raise: () => layOut({ nodes: [{ id: "a" }], edges: [], layout: { engine: "elk" } })
  },
  // Fit: what a drawing changed or gave up to fit its width.
  {
    code: "form-changed",
    model: "five steps across, at 390 px",
    raise: () =>
      draw(
        "flowchart LR\n  a[First step] --> b[Second step] --> c[Third step] --> d[Fourth step] --> e[Fifth step]",
        390
      )
  },
  {
    code: "wrapped",
    model: "a word wider than its card",
    raise: () => draw("kanban\n  todo[Todo]\n    word[Supercalifragilisticexpialidocious]", 390)
  },
  { code: "too-narrow", model: "eight steps held across, at 390 px", raise: () => layOut(heldAcross, 390) },
  { code: "text-floor", model: "eight steps held across, at 390 px", raise: () => layOut(heldAcross, 390) },
  { code: "scrolls", model: "eight steps held across, at 390 px", raise: () => layOut(heldAcross, 390) },
  {
    code: "omitted",
    model: "a move from a domain to itself",
    raise: () => draw(`cynefin-beta\n  clear --> clear : "why"`, 390)
  },
  {
    code: "overflow",
    model: "a section named wider than its box",
    raise: () =>
      draw(`treemap-beta\n"A section whose name runs on and on, far past the width of its box"\n    "a": 1`, 390)
  },
  {
    code: "moved-label",
    model: "nine slices and a legend",
    raise: () => draw(`---\nconfig:\n  pie:\n    legendPosition: left\n---\npie\n${nineSlices}`, 1440)
  },
  {
    code: "thinned-ticks",
    model: "a tick a day for 60 days, at 390 px",
    raise: () => draw("gantt\n  dateFormat YYYY-MM-DD\n  tickInterval 1day\n  task : 2026-01-01, 60d", 390)
  },
  // Look and scene: the paint, a look's audit and a scene's lint.
  {
    code: "low-contrast",
    model: "#eeeeee words on #ffffff",
    raise: () => draw("flowchart LR\n  a[Hello]\n  style a fill:#ffffff,color:#eeeeee", 1440)
  },
  {
    code: "small-text",
    model: "a caption under the look's floor",
    raise: () => audit({ metrics: { minText: 12, type: { caption: { ...caption, size: 11 } } } })
  },
  {
    code: "series-too-close",
    model: "two series in one blue",
    raise: () => audit({ light: { categorical: ["#0072b2", "#0074b4", "#e69f00"] } })
  },
  {
    code: "unknown-shape",
    model: "a look rule's shape blob",
    raise: () => audit({ rules: [{ when: { type: "flowchart", collection: "nodes" }, set: { shape: "blob" } }] })
  },
  {
    code: "unknown-marker",
    model: "a look rule's line end weird",
    raise: () =>
      draw("flowchart LR\n  a --> b", 1440, {
        rules: [{ when: { type: "flowchart", collection: "edges" }, set: { head: "weird" } }]
      })
  },
  {
    code: "overlap",
    model: "a note on a component",
    raise: () => draw(`wardley-beta\ncomponent Tea [0.8, 0.5]\nnote "Here" [0.8, 0.5]`, 390)
  },
  {
    code: "small-target",
    model: "eight steps at 390 px, linted",
    raise: () => Scene.lint(drawn(`flowchart LR\n  ${ids.join(" --> ")}`, 390).scene)
  }
]

/** Each case with the problem its model raised under its code, or none. */
export const raise = (): ReadonlyArray<Case & { readonly problem?: Problem.Problem }> =>
  cases.map((c) => {
    const problem = c.raise().find((p) => p.code === c.code)
    return problem === undefined ? c : { ...c, problem }
  })
