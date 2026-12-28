/**
 * `Diagram.network`: any model drawn from its catalog alone, with the graph kit, for a type with no drawing of its own.
 * A part of an edge collection whose ends are refs (`end: "from"` and `"to"`) is a line between the parts they name;
 * every other part is a box with its label (the collection's `label` field, else its id), and a part whose `parent`
 * ref names another sits inside it, which becomes a group with its label as the caption. The kit lays it out by the
 * type's engine (the first, unless the settings name another; layered when it has none) and paints it in the look. A
 * line whose end names no part, and a parent that names none or holds the part itself, are reported `omitted`.
 */
import type * as Kernel from "@effect-diagram/doc/Kernel"
import * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import type * as Solver from "@effect-diagram/layout/Solver"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import type * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Kit from "../../kit/Graph.ts"
import type * as Diagram from "./diagramTypes.ts"

export const draw = (
  catalog: Part.Catalog,
  model: unknown,
  context: Diagram.DrawAttempt,
  description: string
): Effect.Effect<Scene.Scene, Solver.LayoutError | Kernel.BudgetExceeded> => {
  const colls = Part.keyings(catalog)
  const problems: Array<Problem.Problem> = []
  const omit = (at: string, message: string) => {
    problems.push(Problem.make("omitted", `/${at}`, message))
  }
  const partsOf = (line: boolean) =>
    Array.flatMap(catalog.collections, (c, i) => {
      const elements = Part.elementsOf(model, c.key)
      const coll: Part.Keying = colls[i] ?? c
      if ((c.role === "edge" && coll.ends !== undefined) !== line) return []
      return Array.map(Part.keysOf(elements, coll), (id, j) => {
        const element: Readonly<Record<string, unknown>> = Predicate.isObject(elements[j]) ? elements[j] : {}
        const said = element[c.label ?? ""]
        const text = typeof said === "string" && said !== "" ? said : undefined
        return { from: c.key, key: Part.key({ collection: c.key, id }), id, element, text }
      })
    })
  const boxes = partsOf(false)
  const keys = new Set(Array.map(boxes, (p) => p.key))
  /** What a part's ref field says and the box it names, by the catalog's site for the field `pick` finds. */
  const named = (p: (typeof boxes)[number], pick: (r: Part.RefSite) => boolean) => {
    const site = Array.findFirst(catalog.refs, (r) => r.from === p.from && r.at.length === 1 && pick(r))
    const { at: [field = ""], to } = Option.getOrElse(site, () => ({ at: [], to: [] }))
    const given = p.element[field]
    if (typeof given !== "string") return undefined
    const named = Array.map(to, (collection) => Part.key({ collection, id: given }))
    return { given, field, to: Option.getOrUndefined(Array.findFirst(named, (key) => keys.has(key))) }
  }
  const parent = new Map<string, string>()
  for (const p of boxes) {
    const up = named(p, (r) => r.parent)
    if (up === undefined) continue
    const at = `${p.key}/${up.field}`
    // A parent that leads back to the part would hold it inside itself: it is drawn outside.
    let around = up.to
    while (around !== undefined && around !== p.key) around = parent.get(around)
    if (up.to === undefined) omit(at, `${p.key} sits in ${up.given}, which names no part: drawn outside`)
    else if (around === undefined) parent.set(p.key, up.to)
    else omit(at, `${p.key} would sit inside itself: drawn outside`)
  }
  const holds = new Set(parent.values())
  const box = ({ element, id, key, text }: (typeof boxes)[number]) => ({ key, id, element, label: text ?? id })
  const title = Part.valueAt(model, ["title"])
  return Kit.draw({
    type: "network",
    title: typeof title === "string" ? title : undefined,
    description,
    nodes: Array.map(
      Array.filter(boxes, (p) => !holds.has(p.key)),
      (p) => ({ ...box(p), shape: "box", group: parent.get(p.key) })
    ),
    edges: Array.flatMap(partsOf(true), (p): Array<Kit.EdgeSpec> => {
      const from = named(p, (r) => r.end === "from")?.to
      const to = named(p, (r) => r.end === "to")?.to
      if (from !== undefined && to !== undefined) {
        return [{ ...box(p), from, to, label: p.text, line: "solid", head: "arrow", tail: "none" }]
      }
      omit(p.key, `the line ${p.key} names no part at one end`)
      return []
    }),
    groups: Array.map(
      Array.filter(boxes, (p) => holds.has(p.key)),
      (p) => ({ ...box(p), parent: parent.get(p.key) })
    ),
    problems
  }, context)
}
