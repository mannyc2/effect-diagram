// Every built-in problem code (`Problem.codes`) and every type's own code (`Diagram.codes`), each raised by a small
// model through the public API alone: a model's checks (`Diagram.problems`), a text read (`Mermaid.read`), a drawing
// at a width (`Diagram.draw`), a drawing's lint (`Scene.lint`), a look's audit (`Look.audit`) or a timeline's
// (`Motion.audit`). `raise` runs every built-in case and keeps the problem with its code, fix and all; the types'
// own cases are in check-every-type-code.ts, and `raiseTypeCodes` runs those.
import * as Diagram from "effect-diagram/Diagram"
import * as Look from "effect-diagram/Look"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Motion from "effect-diagram/Motion"
import * as Scene from "effect-diagram/Scene"
import { mermaid as flowchart } from "effect-diagram/types/flowchart/mermaid"
import * as Viewport from "effect-diagram/Viewport"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import { type Case, checkOf, codecs, drawModel, measured, type Raised, raiseEach, read } from "./check-cases.ts"

export { raiseTypeCodes } from "./check-every-type-code.ts"

const check = checkOf(flowchart.diagram)
const layOut = (model: unknown, width?: number) => drawModel(flowchart.diagram, model, width)
/** A text read, salvaged and drawn at a width in the standard look and `override`. */
const drawn = (text: string, width: number, override?: Look.Override) => {
  const r = Mermaid.read(codecs)(text)
  if (Result.isFailure(r)) throw new Error(`${text} does not read`)
  const codec = Array.findFirst(codecs, (c) => c.diagram.name === r.success.type)
  if (Option.isNone(codec)) throw new Error(`no codec draws ${r.success.type}`)
  const diagram = codec.value.diagram
  const { model, problems } = Diagram.salvage(diagram, r.success.model)
  const out = measured(Diagram.draw(diagram, model, { width, look: Look.merge(Look.standard, override) }))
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

const ids = Array.makeBy(8, (i) => `s${i + 1}`)
/** Eight steps in a line, held across: no narrow form may turn them. */
const heldAcross = {
  nodes: Array.map(ids, (id) => ({ id })),
  edges: Array.map(ids.slice(1), (to, i) => ({ from: ids[i], to })),
  layout: { direction: "LR", forms: ["as-written"] }
}
const nineSlices = Array.join(Array.makeBy(9, (i) => `  "slice ${i + 1}" : ${i + 1}`), "\n")
const { caption } = Look.standard.metrics.type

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
          direction: "TB",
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
    model: "a and b, its target, pinned at one x",
    raise: () =>
      layOut({
        nodes: [{ id: "a" }, { id: "b" }],
        edges: [{ from: "a", to: "b" }],
        layout: { direction: "LR", rules: [{ _tag: "Pin", part: "a", x: 0 }, { _tag: "Pin", part: "b", x: 0 }] }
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
    raise: () => Scene.lint(drawn(`flowchart LR\n  ${Array.join(ids, " --> ")}`, 390).scene)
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
        safeArea: Viewport.safeBox(Viewport.vertical({ safe: { top: 220, bottom: 420 } }))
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
      Array.map(
        Motion.audit(Motion.timeline([
          { _tag: "Show", scene: drawn("flowchart LR\n  a --> b", 390).scene },
          { _tag: "Reveal", targets: ["nodes/b"], duration: 400, preset: "zoom" }
        ])),
        (f) => f.problem
      )
  }
]

/** Each built-in case with the problem its model raised under its code, or none. */
export const raise = (): ReadonlyArray<Raised> => raiseEach(cases)
