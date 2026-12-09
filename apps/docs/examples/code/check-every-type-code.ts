// Each type's own problem codes (`Diagram.codes`, 50 across eleven types), each raised by a small model through the
// public API alone, as check-every-problem-code raises the built-in ones: a model's checks, a text read or a drawing
// at a width. `raiseTypeCodes` runs every case and keeps the problem with its code, fix and all.
import { mermaid as gantt } from "effect-diagram/types/gantt/mermaid"
import { mermaid as gitgraph } from "effect-diagram/types/gitgraph/mermaid"
import { mermaid as journey } from "effect-diagram/types/journey/mermaid"
import { mermaid as pie } from "effect-diagram/types/pie/mermaid"
import { mermaid as quadrant } from "effect-diagram/types/quadrant/mermaid"
import { mermaid as radar } from "effect-diagram/types/radar/mermaid"
import { mermaid as sankey } from "effect-diagram/types/sankey/mermaid"
import { mermaid as sequence } from "effect-diagram/types/sequence/mermaid"
import { mermaid as venn } from "effect-diagram/types/venn/mermaid"
import { mermaid as xychart } from "effect-diagram/types/xychart/mermaid"
import * as String from "effect/String"
import { type Case, checkOf, drawModel, type Raised, raiseEach, read } from "./check-cases.ts"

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
        today: `${String.repeat(" ", 4_000_001)}2026-01-01`,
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

/** Each type-specific case with the problem its model raised under its code, or none. */
export const raiseTypeCodes = (): ReadonlyArray<Raised> => raiseEach(typeCases)
