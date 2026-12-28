/**
 * Architecture diagram, part 1 of 4: the model Schema. Services (an icon over a title), junctions where edges meet,
 * and groups that hold them, joined by edges that leave and enter by a side: `left`, `right`, `top` or `bottom`. The
 * sides place the parts: an edge from a's right to b's left puts b right of a. Flowchart's shape: parts annotated,
 * layout and look in the model; Mermaid's `align row` and `align column` lines are `Align` layout rules, and a name
 * in one that is no part is a `dangling-ref`, as any reference to a missing part is.
 *
 * @since 1.0.0
 */
import * as M from "@effect-diagram/core/kit/Model"
import * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Schema from "effect/Schema"
import * as SchemaIssue from "effect/SchemaIssue"
import * as String from "effect/String"

const NODES = ["services", "junctions"]
/** The side of a part an edge leaves or enters by. */
export const Side = /*#__PURE__*/ Schema.Literals(["left", "right", "top", "bottom"])

export const Service = /*#__PURE__*/ (() =>
  M.struct({
    id: Part.Id,
    /** The title drawn under the icon; absent, none. */
    label: M.str,
    /** The icon: `database`, `server`, `disk`, `internet` or `cloud`, or a pack's (`logos:aws-s3`) the look has. */
    icon: M.str,
    /** Words drawn in the service's box in place of an icon. */
    text: M.str,
    group: M.optRef("groups", true)
  }, ["Service", "A thing the architecture holds, its icon over its title"]))()

export const Junction =
  /*#__PURE__*/ (() =>
    M.struct({ id: Part.Id, group: M.optRef("groups", true) }, ["Junction", "A point where edges meet"]))()

export const Group = /*#__PURE__*/ (() =>
  M.struct({
    ...M.groupFields("groups"),
    /** An icon drawn before the title, as a service's. */
    icon: M.str
  }, ["Group", "A frame round services, junctions and other groups"]))()

export const Edge = /*#__PURE__*/ (() =>
  M.struct({
    /** Optional: an edge without an id is keyed `from->to` (`#2` for repeats). */
    id: M.idOpt,
    ...M.ends(NODES),
    /** The side of `from` the edge leaves by. */
    fromSide: Side,
    toSide: Side,
    label: M.str,
    /** The ends drawn with an arrowhead; absent, neither. */
    arrow: M.optLit(["to", "from", "both"]),
    /** The edge meets the border of the group round `from` (or `to`), not the part (Mermaid's `{group}`). */
    fromGroup: M.bool,
    toGroup: M.bool
  }, ["Edge", "A line from a side of one part to a side of another"]))()

const PLACED = ["services", "junctions", "groups"]
const isStrings = (u: unknown): u is ReadonlyArray<string> => Array.isArray(u) && Array.every(u, Predicate.isString)

/**
 * An `Align` rule (Mermaid's `align`) names the parts it lines up, by id or key: a name that is no service, junction
 * or group is a dangling reference, retargeted to the nearest id within reach or, with none, dropped with its rule.
 */
const aligned = /*#__PURE__*/ Schema.makeFilter((input: unknown) => {
  const ids: Array<readonly [string, string]> = Array.flatMap(
    PLACED,
    (c) =>
      Array.flatMap(
        Part.elementsOf(input, c),
        (e) => Predicate.isObject(e) && typeof e["id"] === "string" ? [[c, e["id"]] as const] : []
      )
  )
  const names = new Set(Array.flatMap(ids, ([c, id]) => [id, `${c}/${id}`]))
  const layout = Predicate.isObject(input) ? input["layout"] : undefined
  const rules = Predicate.isObject(layout) && Array.isArray(layout["rules"]) ? layout["rules"] : []
  const issues: Array<Schema.FilterIssue> = []
  Array.forEach(rules, (r: unknown, i) => {
    const targets = Predicate.isObject(r) ? r["targets"] : undefined
    if (!Predicate.isTagged(r, "Align") || !isStrings(targets)) return
    const taken = new Set(targets)
    Array.forEach(targets, (v, j) => {
      if (names.has(v)) return
      const avail = Array.filter(ids, ([c, id]) => !taken.has(id) && !taken.has(`${c}/${id}`))
      // The nearest id: in the collection the target names, when it names one of the placed ones; else any.
      const near = Option.match(String.indexOf(v, "/"), {
        onNone: () => Problem.suggest(v, Array.map(avail, ([, id]) => id)),
        onSome: (slash) => {
          const col = String.slice(v, 0, slash)
          const bare = String.slice(v, slash + 1)
          return PLACED.includes(col)
            ? Option.map(
              Problem.suggest(bare, Array.map(Array.filter(avail, ([c]) => c === col), ([, id]) => id)),
              (hit) => `${col}/${hit}`
            )
            : Problem.suggest(v, Array.map(avail, ([c, id]) => `${c}/${id}`))
        }
      })
      const at = Part.pointer(["layout", "rules", i, "targets", j])
      const fix = Option.match(near, {
        onNone: () => ({
          op: "remove",
          path: Part.pointer(["layout", "rules", i]),
          description: `removes the align of ${v}`
        }),
        onSome: (n) => ({ op: "replace", path: at, value: n, description: `retargets ${v} to ${n}, the nearest id` })
      })
      const message = `the align names ${v}, which is no part of ${Array.join(PLACED, " or ")}`
      issues.push({
        path: ["layout", "rules", i, "targets", j],
        issue: new SchemaIssue.InvalidValue({ message, "diagram/code": "dangling-ref", "diagram/fix": [fix] })
      })
    })
  })
  return issues.length === 0 ? undefined : issues
})

const _Model = /*#__PURE__*/ (() =>
  M.model({
    services: Part.collection(Service, { role: "node", label: "label" }),
    junctions: M.opt(Part.collection(Junction, { role: "node" })),
    groups: M.opt(Part.collection(Group, { role: "group", label: "label" })),
    edges: Part.collection(Edge, { role: "edge", label: "label" })
  }, { identifier: "ArchitectureDiagram", title: "Architecture diagram" }).check(
    Part.acyclic("groups", "parent"),
    aligned
  ))()

export interface ArchitectureDiagram extends M.Of<typeof _Model> {}
export type Side = typeof Side.Type
export type Service = typeof Service.Type
export type Junction = typeof Junction.Type
export type Group = typeof Group.Type
export type Edge = typeof Edge.Type
export const Model: Schema.Codec<ArchitectureDiagram, unknown> = _Model
