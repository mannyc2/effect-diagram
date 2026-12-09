// Every built-in problem code (`Problem.codes`) and every type's own code (`Diagram.codes`), each raised by a small
// model through the public API alone: a model's checks (`Diagram.problems`), a text read (`Mermaid.read`), a drawing
// at a width (`Diagram.draw`), a drawing's lint (`Scene.lint`), a look's audit (`Look.audit`) or a timeline's
// (`Motion.audit`). `raise` runs every case and keeps the problem with its code, fix and all.
import * as Diagram from "effect-diagram/Diagram"
import * as Frame from "effect-diagram/Frame"
import * as Look from "effect-diagram/Look"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Motion from "effect-diagram/Motion"
import type * as Problem from "effect-diagram/Problem"
import * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import { mermaid as cynefin } from "effect-diagram/types/cynefin/mermaid"
import { mermaid as eventmodeling } from "effect-diagram/types/eventmodeling/mermaid"
import { mermaid as flowchart } from "effect-diagram/types/flowchart/mermaid"
import { mermaid as gantt } from "effect-diagram/types/gantt/mermaid"
import { mermaid as gitgraph } from "effect-diagram/types/gitgraph/mermaid"
import { mermaid as journey } from "effect-diagram/types/journey/mermaid"
import { mermaid as kanban } from "effect-diagram/types/kanban/mermaid"
import { mermaid as pie } from "effect-diagram/types/pie/mermaid"
import { mermaid as quadrant } from "effect-diagram/types/quadrant/mermaid"
import { mermaid as radar } from "effect-diagram/types/radar/mermaid"
import { mermaid as sankey } from "effect-diagram/types/sankey/mermaid"
import { mermaid as sequence } from "effect-diagram/types/sequence/mermaid"
import { mermaid as treemap } from "effect-diagram/types/treemap/mermaid"
import { mermaid as venn } from "effect-diagram/types/venn/mermaid"
import { mermaid as wardley } from "effect-diagram/types/wardley/mermaid"
import { mermaid as xychart } from "effect-diagram/types/xychart/mermaid"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"

// oxlint-disable-next-line typescript/no-explicit-any -- one list holds every type's codec
const codecs: ReadonlyArray<Mermaid.Codec<any>> = [
  cynefin,
  eventmodeling,
  flowchart,
  gantt,
  gitgraph,
  journey,
  kanban,
  pie,
  quadrant,
  radar,
  sankey,
  sequence,
  treemap,
  venn,
  wardley,
  xychart
]
const measured = <A>(effect: Effect.Effect<A, never, Text.TextMetrics>): A =>
  Effect.runSync(Effect.provideService(effect, Text.TextMetrics, Text.metricsBuiltin))

/** What reading a text finds, whether it reads or not. */
const read = (text: string): ReadonlyArray<Problem.Problem> => {
  const r = Mermaid.read(codecs)(text)
  if (Result.isSuccess(r)) return r.success.problems
  return r.failure.reason._tag === "TooLarge" ? [] : r.failure.reason.problems
}
/** What a diagram's checks find on `model`, within a budget. */
const checkOf = (diagram: Diagram.Any) => (model: unknown, maxParts?: number) =>
  Diagram.problems(diagram)(model, maxParts === undefined ? {} : { budget: { maxParts } })
const check = checkOf(flowchart.diagram)
/** A model salvaged and drawn on `diagram`, with every check and drawing problem. */
const drawModel = (diagram: Diagram.Any, model: unknown, width?: number) => {
  const { model: checked, problems } = Diagram.salvage(diagram)(model)
  return [...problems, ...measured(Diagram.draw(diagram)(checked, { width })).problems]
}
const layOut = (model: unknown, width?: number) => drawModel(flowchart.diagram, model, width)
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
/** A plain box at `x`, for a scene made by hand. */
const box = (id: string, x: number): Scene.Mark => ({
  _tag: "Rect",
  id,
  role: "decoration",
  x,
  y: 10,
  width: 40,
  height: 40
})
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
  readonly code: Problem.Problem["code"]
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
  },
  {
    code: "split-group",
    model: "a half-faded card with its tape drawn between the photo and the caption",
    raise: () => {
      const card = { id: "card", opacity: 0.5 }
      const photo = Scene.group(Scene.empty(200, 100), card, [box("photo", 10)])
      return Scene.lint(Scene.group(Scene.overlay(photo, [box("tape", 40)]), card, [box("caption", 80)]))
    }
  },
  {
    code: "outside-safe-area",
    model: "a label in a reel's top 220 px, linted",
    raise: () =>
      Scene.lint(drawn("flowchart TB\n  a[Title]", 1080).scene, {
        safeArea: Frame.safeBox({ ...Frame.reel, safe: { top: 220, bottom: 420 } })
      })
  },
  {
    code: "missing-image",
    model: "a photo whose address is SVG data, linted",
    raise: () =>
      Scene.lint(Scene.overlay(Scene.empty(200, 100), [{
        _tag: "Image",
        id: "photo",
        role: "node",
        x: 10,
        y: 10,
        width: 80,
        height: 60,
        href: "data:image/svg+xml;base64,PHN2Zy8+"
      }]))
  },
  {
    code: "unknown-effect",
    model: "a card that names a shadow its scene does not define, linted",
    raise: () =>
      Scene.lint(Scene.overlay(Scene.empty(200, 100), [{
        _tag: "Rect",
        id: "card",
        role: "node",
        x: 10,
        y: 10,
        width: 80,
        height: 60,
        paint: { fill: "surface", effect: "shadow-xl" }
      }]))
  },
  {
    code: "unknown-preset",
    model: "a timeline that reveals a node by a preset it never registered, audited",
    raise: () =>
      Motion.audit(Motion.timeline([
        { _tag: "Show", scene: drawn("flowchart LR\n  a --> b", 390).scene },
        { _tag: "Reveal", targets: ["nodes/b"], duration: 400, preset: "zoom" }
      ])).map((f) => f.problem)
  }
]

const ganttOf = checkOf(gantt.diagram)
const seqOf = checkOf(sequence.diagram)
const xyOf = checkOf(xychart.diagram)
const sankeyOf = checkOf(sankey.diagram)
const vennOf = checkOf(venn.diagram)
const quadOf = checkOf(quadrant.diagram)
const radarOf = checkOf(radar.diagram)
const pieOf = checkOf(pie.diagram)
const gitOf = checkOf(gitgraph.diagram)

/** Each type's own codes (`Diagram.codes`, 50 across eleven types), raised through the public API. */
export const typeCases: ReadonlyArray<Case> = [
  // eventmodeling (1)
  {
    code: "eventmodeling/dropped-ref",
    model: "a frame fed by missing frame 99",
    raise: () => read("eventmodeling\n  tf 01 ui Cart\n  tf 02 cmd Add ->> 99")
  },
  // gantt (11)
  {
    code: "gantt/date",
    model: "a task starting on not-a-date",
    raise: () => ganttOf({ tasks: [{ id: "a", name: "A", start: "not-a-date", duration: "1d" }] })
  },
  {
    code: "gantt/no-end",
    model: "a task with a start and no end",
    raise: () => ganttOf({ tasks: [{ id: "a", name: "A", start: "2026-01-01" }] })
  },
  {
    code: "gantt/excluded-always",
    model: "all seven weekdays excluded",
    raise: () =>
      ganttOf({
        excludes: ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"],
        tasks: [{ id: "a", name: "A", start: "2026-01-01", duration: "1d" }]
      })
  },
  {
    code: "gantt/too-much-work",
    model: "a today date past the schedule work cap",
    raise: () =>
      ganttOf({
        today: `${" ".repeat(4_000_001)}2026-01-01`,
        tasks: [{ id: "a", name: "A", start: "2026-01-01", duration: "1d" }]
      })
  },
  {
    code: "gantt/never-starts",
    model: "two tasks each after the other",
    raise: () =>
      ganttOf({
        tasks: [
          { id: "a", name: "A", after: ["b"], duration: "1d" },
          { id: "b", name: "B", after: ["a"], duration: "1d" }
        ]
      })
  },
  { code: "gantt/no-tasks", model: "a gantt with no tasks", raise: () => ganttOf({ tasks: [] }) },
  {
    code: "gantt/no-name",
    model: "a task with a blank name",
    raise: () => ganttOf({ tasks: [{ id: "a", name: "", start: "2026-01-01", duration: "1d" }] })
  },
  {
    code: "gantt/backwards",
    model: "a task ending before its start",
    raise: () => ganttOf({ tasks: [{ id: "a", name: "A", start: "2026-01-05", end: "2026-01-01" }] })
  },
  {
    code: "gantt/vert-milestone",
    model: "a task both vert and milestone",
    raise: () => ganttOf({ tasks: [{ id: "a", name: "A", start: "2026-01-01", vert: true, milestone: true }] })
  },
  {
    code: "gantt/tick-interval",
    model: "tickInterval set to soon",
    raise: () => ganttOf({ tickInterval: "soon", tasks: [{ id: "a", name: "A", start: "2026-01-01", duration: "1d" }] })
  },
  {
    code: "gantt/dropped-ref",
    model: "after aa when only task a exists",
    raise: () => read("gantt\n  dateFormat YYYY-MM-DD\n  A :a, 2026-01-01, 1d\n  B :b, after aa, 1d")
  },
  // gitGraph (2)
  {
    code: "gitGraph/refused",
    model: "a commit merging main into main",
    raise: () => gitOf({ branches: [{ id: "main" }], commits: [{ id: "c1", branch: "main", merge: "main" }] })
  },
  {
    code: "gitGraph/same-id",
    model: "a second commit labelled with id a",
    raise: () =>
      gitOf({
        branches: [{ id: "main" }],
        commits: [{ id: "a", branch: "main" }, { id: "a-2", label: "a", branch: "main" }]
      })
  },
  // journey (1)
  {
    code: "journey/score",
    model: "a journey task scored 7",
    raise: () => checkOf(journey.diagram)({ tasks: [{ id: "t", name: "Tea", score: 7 }] })
  },
  // pie (2)
  { code: "pie/no-slices", model: "a pie with no slices", raise: () => pieOf({ slices: [] }) },
  {
    code: "pie/empty",
    model: "a pie whose only slice is 0",
    raise: () => pieOf({ slices: [{ label: "A", value: 0 }] })
  },
  // quadrantChart (3)
  { code: "quadrantChart/empty", model: "a quadrant with no points or labels", raise: () => quadOf({ points: [] }) },
  {
    code: "quadrantChart/class",
    model: "a point in class hott when hot is defined",
    raise: () =>
      quadOf({ classes: { hot: { color: "#e11d48" } }, points: [{ label: "A", x: 0.5, y: 0.5, class: "hott" }] })
  },
  {
    code: "quadrantChart/color",
    model: "a point coloured nope",
    raise: () => quadOf({ points: [{ label: "A", x: 0.5, y: 0.5, color: "nope" }] })
  },
  // radar (3)
  { code: "radar/empty", model: "a radar with no axes or curves", raise: () => radarOf({ axes: [], curves: [] }) },
  {
    code: "radar/axes",
    model: "a radar curve on only two axes",
    raise: () => radarOf({ axes: [{ id: "a" }, { id: "b" }], curves: [{ id: "c", values: [1, 2] }] })
  },
  {
    code: "radar/range",
    model: "a radar with min 5 and max 2",
    raise: () =>
      radarOf({
        axes: [{ id: "a" }, { id: "b" }, { id: "c" }],
        curves: [{ id: "c", values: [1, 2, 3] }],
        min: 5,
        max: 2
      })
  },
  // sankey (5)
  {
    code: "sankey/empty",
    model: "a sankey with no links",
    raise: () => sankeyOf({ nodes: [{ name: "A" }], links: [] })
  },
  {
    code: "sankey/zero",
    model: "a sankey whose only flow is 0",
    raise: () => sankeyOf({ nodes: [{ name: "A" }, { name: "B" }], links: [{ source: "A", target: "B", value: 0 }] })
  },
  {
    code: "sankey/self",
    model: "a node flowing into itself",
    raise: () => sankeyOf({ nodes: [{ name: "A" }], links: [{ source: "A", target: "A", value: 5 }] })
  },
  {
    code: "sankey/cycle",
    model: "a flow from A to B and back to A",
    raise: () =>
      sankeyOf({
        nodes: [{ name: "A" }, { name: "B" }],
        links: [{ source: "A", target: "B", value: 5 }, { source: "B", target: "A", value: 3 }]
      })
  },
  {
    code: "sankey/color",
    model: "a sankey node coloured nope",
    raise: () =>
      sankeyOf({
        nodes: [{ name: "A", color: "nope" }, { name: "B" }],
        links: [{ source: "A", target: "B", value: 5 }]
      })
  },
  // sequence (10)
  {
    code: "sequence/split-block",
    model: "a step back in loop b1 after leaving it",
    raise: () =>
      seqOf({
        participants: [{ id: "a" }, { id: "b" }],
        steps: [
          { type: "loop", id: "b1", label: "retry" },
          { type: "message", from: "a", to: "b", text: "hi", in: "b1" },
          { type: "message", from: "b", to: "a", text: "out" },
          { type: "message", from: "a", to: "b", text: "again", in: "b1" }
        ]
      })
  },
  {
    code: "sequence/not-a-block",
    model: "a step in missing block b9",
    raise: () =>
      seqOf({
        participants: [{ id: "a" }, { id: "b" }],
        steps: [{ type: "message", from: "a", to: "b", text: "hi", in: "b9" }]
      })
  },
  {
    code: "sequence/wrong-branch",
    model: "an else branch inside a par block",
    raise: () =>
      seqOf({
        participants: [{ id: "a" }, { id: "b" }],
        steps: [{ type: "par", id: "p1", label: "both" }, { type: "else", in: "p1", label: "other" }]
      })
  },
  {
    code: "sequence/created-twice",
    model: "creating b after b already spoke",
    raise: () =>
      seqOf({
        participants: [{ id: "a" }, { id: "b" }],
        steps: [
          { type: "message", from: "a", to: "b", text: "hi" },
          { type: "message", from: "a", to: "b", text: "new", create: true }
        ]
      })
  },
  {
    code: "sequence/inactive",
    model: "deactivating a when a is not active",
    raise: () =>
      seqOf({
        participants: [{ id: "a" }, { id: "b" }],
        steps: [{ type: "message", from: "a", to: "b", text: "done", deactivate: true }]
      })
  },
  {
    code: "sequence/note-participants",
    model: "a note left of a naming b too",
    raise: () =>
      seqOf({
        participants: [{ id: "a" }, { id: "b" }],
        steps: [{ type: "note", side: "left", at: "a", and: "b", text: "hi" }]
      })
  },
  {
    code: "sequence/no-participants",
    model: "a sequence with no participants",
    raise: () => seqOf({ participants: [], steps: [] })
  },
  {
    code: "sequence/over-without-par",
    model: "over: true on a loop block",
    raise: () =>
      seqOf({
        participants: [{ id: "a" }, { id: "b" }],
        steps: [{ type: "loop", id: "b1", over: true, label: "x" }]
      })
  },
  {
    code: "sequence/destroyed-by-itself",
    model: "a destroys itself in a self-message",
    raise: () =>
      seqOf({
        participants: [{ id: "a" }],
        steps: [{ type: "message", from: "a", to: "a", text: "bye", destroy: "receiver" }]
      })
  },
  {
    code: "sequence/participant-in-two-boxes",
    model: "participant p declared in two boxes",
    raise: () => read("sequenceDiagram\n  box A\n    participant p\n  end\n  box B\n    participant p\n  end")
  },
  // venn (5)
  { code: "venn/empty", model: "a venn with no sets", raise: () => vennOf({ sets: [] }) },
  { code: "venn/size", model: "a set of size 0", raise: () => vennOf({ sets: [{ id: "A", size: 0 }] }) },
  {
    code: "venn/big",
    model: "an overlap larger than set A",
    raise: () =>
      vennOf({ sets: [{ id: "A", size: 2 }, { id: "B", size: 5 }], overlaps: [{ sets: ["A", "B"], size: 4 }] })
  },
  {
    code: "venn/style",
    model: "a style targeting missing set Z",
    raise: () => vennOf({ sets: [{ id: "A", size: 5 }], styles: [{ on: ["Z"], style: { fill: "#f00" } }] })
  },
  {
    code: "venn/color",
    model: "a style filled with nope",
    raise: () => vennOf({ sets: [{ id: "A", size: 5 }], styles: [{ on: ["A"], style: { fill: "nope" } }] })
  },
  // xychart (7)
  {
    code: "xychart/no-series",
    model: "an xychart with no series",
    raise: () => xyOf({ series: [], rows: [{ label: "Q1", values: [] }] })
  },
  {
    code: "xychart/no-rows",
    model: "an xychart with no rows",
    raise: () => xyOf({ series: [{ kind: "bar" }], rows: [] })
  },
  {
    code: "xychart/values",
    model: "a row with two values for one series",
    raise: () => xyOf({ series: [{ kind: "bar" }], rows: [{ label: "Q1", values: [1, 2] }] })
  },
  {
    code: "xychart/notes",
    model: "a row with two notes for one series",
    raise: () => xyOf({ series: [{ kind: "line" }], rows: [{ label: "Q1", values: [1], notes: ["a", "b"] }] })
  },
  {
    code: "xychart/axis",
    model: "a y axis with min 10 and max 0",
    raise: () => xyOf({ series: [{ kind: "bar" }], rows: [{ label: "Q1", values: [1] }], y: { min: 10, max: 0 } })
  },
  {
    code: "xychart/resized",
    model: "an 800 px chart drawn at 390 px",
    raise: () =>
      drawModel(xychart.diagram, { width: 800, series: [{ kind: "bar" }], rows: [{ label: "Q1", values: [1] }] }, 390)
  },
  {
    code: "xychart/range",
    model: "a value 20 past y max 10",
    raise: () =>
      drawModel(xychart.diagram, {
        series: [{ kind: "bar" }],
        rows: [{ label: "Q1", values: [20] }],
        y: { min: 0, max: 10 }
      }, 1440)
  }
]

const run = (list: ReadonlyArray<Case>): ReadonlyArray<Case & { readonly problem?: Problem.Problem }> =>
  list.map((c) => {
    const problem = c.raise().find((p) => p.code === c.code)
    return problem === undefined ? c : { ...c, problem }
  })

/** Each built-in case with the problem its model raised under its code, or none. */
export const raise = (): ReadonlyArray<Case & { readonly problem?: Problem.Problem }> => run(cases)

/** Each type-specific case with the problem its model raised under its code, or none. */
export const raiseTypeCodes = (): ReadonlyArray<Case & { readonly problem?: Problem.Problem }> => run(typeCases)
