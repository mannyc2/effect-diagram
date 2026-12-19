/**
 * Flowchart's drawing under a type's name: flowchart's (`draw.ts`), and swimlane's, whose model is a flowchart's.
 * Internal: the package exports `drawing` from `draw.ts`, not this module. The kit's spec carries the type's name, so
 * a look rule's `type` selector picks the type drawn.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Fit from "@effect-diagram/core/Fit"
import { namesOf, says } from "@effect-diagram/core/kit/Draw"
import * as Kit from "@effect-diagram/core/kit/Graph"
import * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import type { Flowchart } from "./model.ts"

export { DRAWS } from "@effect-diagram/core/kit/Graph"

/** An invisible line (`~~~`) only spaces its ends, as Mermaid's does: the layout places it and nothing is drawn. */
export const unmarked: Diagram.Unmarked<Flowchart> = (model, part) =>
  part.collection === "edges" &&
  Array.some(
    Array.zip(Part.keysOf(model.edges, Kit.EDGES), model.edges),
    ([key, e]) => key === part.id && e.line === "invisible"
  )

/** Alt text: the title, the counts, and the first steps. */
export const describe = (model: Flowchart): string => {
  const groups = model.groups?.length ?? 0
  return says({
    title: model.title,
    kind: "flowchart",
    counts: [[model.nodes.length, "step", "steps"], [model.edges.length, "line", "lines"]],
    within: groups > 0 ? [groups, "group", "groups"] : undefined,
    items: namesOf(model.nodes)
  })
}

/**
 * The drawing's scene under a type's name: flowchart gives it as a visual (kit/Draw's `pictured`), swimlane as it is.
 * `adjust` is the type's change to the spec for the attempt (swimlane's narrow lanes). What the attempt's `needs`
 * measured (`needsOf`) is drawn from when it measured this drawing's own spec.
 */
export const drawingOf = (
  type: string,
  adjust?: (spec: Kit.Spec, attempt: Diagram.DrawAttempt) => Kit.Spec
) =>
(model: Flowchart, attempt: Diagram.DrawAttempt): ReturnType<typeof Kit.draw> => {
  const needed = attempt.prepared instanceof Measured && attempt.prepared.by(type, model, attempt)
    ? attempt.prepared
    : undefined
  const { problems, spec: made } = needed?.made ?? specOf(type, model)
  const spec = adjust?.(made, attempt) ?? made
  return Effect.map(
    Kit.draw(spec, attempt, undefined, spec === made ? needed?.p : undefined),
    (scene) =>
      problems.length === 0
        ? scene
        : { ...scene, fit: { ...scene.fit, problems: [...problems, ...scene.fit.problems] } }
  )
}

/** A model's spec for the kit, with the problems found building it. */
interface Made {
  readonly spec: Kit.Spec
  readonly problems: ReadonlyArray<Problem.Problem>
}

/** What a form's `needs` made and measured for an attempt, handed to its drawing (`DrawAttempt.prepared`). */
class Measured {
  readonly type: string
  readonly model: Flowchart
  readonly attempt: Diagram.DrawAttempt
  readonly made: Made
  readonly p: Kit.Prepared
  constructor(type: string, model: Flowchart, attempt: Diagram.DrawAttempt) {
    this.type = type
    this.model = model
    this.attempt = attempt
    this.made = specOf(type, model)
    this.p = Kit.prepare(this.made.spec, attempt)
  }
  /** Whether it was made of this model for this attempt: a drawing handed on in another look or room measures anew. */
  by(
    type: string,
    model: Flowchart,
    { engines, look, measure, previous, settings, style, width }: Diagram.DrawAttempt
  ) {
    const a = this.attempt
    return this.type === type && this.model === model && a.settings === settings && a.look === look &&
      a.style === style && a.measure === measure && a.width === width && a.engines === engines &&
      a.previous === previous
  }
}

/** What a form needs, `bound` read from the measured parts before layout, which the attempt's draw then takes. */
export const needsOf = (type: string, bound: (p: Kit.Prepared) => Fit.Need) =>
(
  model: Flowchart,
  attempt: Diagram.DrawAttempt
): Fit.Need => {
  const prepared = new Measured(type, model, attempt)
  return { ...bound(prepared.p), prepared }
}

/** The kit's spec of a model and the problems found building it, built anew. */
const specOf = (type: string, model: Flowchart): Made => {
  const problems: Array<Problem.Problem> = []
  const groupIds = new Set(Array.map(model.groups ?? [], (g) => g.id))
  const nodeIds = new Set(Array.map(model.nodes, (n) => n.id))
  const end = (id: string) => (nodeIds.has(id) ? `nodes/${id}` : groupIds.has(id) ? `groups/${id}` : undefined)
  const keys = Part.keysOf(model.edges, Kit.EDGES)
  const edges = Array.flatMap(model.edges, (e, i): Array<Kit.EdgeSpec> => {
    const from = end(e.from)
    const to = end(e.to)
    if (from !== undefined && to !== undefined) {
      const { head = "arrow", line = "solid", tail = "none" } = e
      // A line spans 1 to 16 ranks; more (or fewer) is drawn at the nearest and reported.
      const length = e.length === undefined ? undefined : Number.clamp(e.length, { minimum: 1, maximum: 16 })
      if (length !== e.length) {
        problems.push(
          Problem.make(
            "unhonored",
            `/edges/${keys[i]}/length`,
            `the line ${keys[i]} spans ${length} ranks, not ${e.length}`
          )
        )
      }
      return [{
        key: `edges/${keys[i]}`,
        id: keys[i] ?? "",
        element: e,
        from,
        to,
        label: e.label,
        line,
        head,
        tail,
        length
      }]
    }
    const at = `/edges/${keys[i]}/${from === undefined ? "from" : "to"}`
    problems.push(Problem.make("omitted", at, `the line ${keys[i]} names no part; it is not drawn`))
    return []
  })
  const group = (g: string | undefined) => (g !== undefined && groupIds.has(g) ? `groups/${g}` : undefined)
  const spec: Kit.Spec = {
    type,
    title: model.title,
    description: model.description ?? describe(model),
    nodes: Array.map(model.nodes, (n) => ({
      key: `nodes/${n.id}`,
      id: n.id,
      element: n,
      label: n.label ?? n.id,
      shape: n.shape ?? "box",
      group: group(n.group),
      link: n.link
    })),
    edges,
    groups: Array.map(model.groups ?? [], (g) => ({
      key: `groups/${g.id}`,
      id: g.id,
      element: g,
      label: g.label ?? g.id,
      parent: group(g.parent)
    }))
  }
  return { spec, problems }
}
