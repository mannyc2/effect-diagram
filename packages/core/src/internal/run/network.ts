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
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Solver from "@effect-diagram/scene/Solver"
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
  const parts = Array.flatMap(catalog.collections, (c, i) => {
    const elements = Part.elementsOf(model, c.key)
    const coll: Part.Keying = colls[i] ?? c
    return Array.map(Part.keysOf(elements, coll), (id, j) => {
      const element: Readonly<Record<string, unknown>> = Predicate.isObject(elements[j]) ? elements[j] : {}
      const said = element[c.label ?? ""]
      const text = typeof said === "string" && said !== "" ? said : undefined
      return {
        c,
        id,
        key: Part.key({ collection: c.key, id }),
        element,
        text,
        line: c.role === "edge" && coll.ends !== undefined
      }
    })
  })
  const boxes = new Set(Array.flatMap(parts, (p) => (p.line ? [] : [p.key])))
  /** The box a part's ref field names, by the catalog's site for the field `pick` finds. */
  const named = (p: (typeof parts)[number], pick: (r: Part.RefSite) => boolean) =>
    Option.match(Array.findFirst(catalog.refs, (r) => r.from === p.c.key && r.at.length === 1 && pick(r)), {
      onNone: () => ({ to: Option.none<string>(), given: undefined, at: p.key }),
      onSome: (s) => {
        const field = s.at[0] ?? ""
        const v = p.element[field]
        const given = typeof v === "string" ? v : undefined
        const to = given === undefined
          ? Option.none<string>()
          : Option.map(
            Array.findFirst(s.to, (t) => boxes.has(Part.key({ collection: t, id: given }))),
            (t) => Part.key({ collection: t, id: given })
          )
        return { to, given, at: `${p.key}/${field}` }
      }
    })
  const parent = new Map<string, string>()
  for (const p of parts) {
    if (p.line) continue
    const up = named(p, (r) => r.parent)
    if (Option.isSome(up.to)) parent.set(p.key, up.to.value)
    else if (up.given !== undefined) omit(up.at, `${p.key} sits in ${up.given}, which names no part: drawn outside`)
    // A parent that leads back to the part would hold it inside itself: it is drawn outside.
    for (let at = parent.get(p.key), n = 0; at !== undefined && n <= boxes.size; at = parent.get(at), n++) {
      if (at !== p.key) continue
      parent.delete(p.key)
      omit(up.at, `${p.key} would sit inside itself: drawn outside`)
    }
  }
  const holds = new Set(parent.values())
  const box = (p: (typeof parts)[number]) => ({ key: p.key, id: p.id, element: p.element, label: p.text ?? p.id })
  const title = Part.valueAt(model, ["title"])
  return Kit.draw({
    type: "network",
    title: typeof title === "string" ? title : undefined,
    description,
    nodes: Array.flatMap(
      parts,
      (p) => p.line || holds.has(p.key) ? [] : [{ ...box(p), shape: "box", group: parent.get(p.key) }]
    ),
    edges: Array.flatMap(parts, (p): Array<Kit.EdgeSpec> => {
      if (!p.line) return []
      const from = named(p, (r) => r.end === "from").to
      const to = named(p, (r) => r.end === "to").to
      if (Option.isSome(from) && Option.isSome(to)) {
        return [{
          ...box(p),
          from: from.value,
          to: to.value,
          label: p.text,
          line: "solid",
          head: "arrow",
          tail: "none"
        }]
      }
      omit(p.key, `the line ${p.key} names no part at one end`)
      return []
    }),
    groups: Array.flatMap(
      parts,
      (p) => (!p.line && holds.has(p.key) ? [{ ...box(p), parent: parent.get(p.key) }] : [])
    ),
    problems
  }, context)
}
