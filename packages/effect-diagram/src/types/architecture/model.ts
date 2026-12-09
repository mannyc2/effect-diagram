/**
 * Architecture diagram, part 1 of 4: the model Schema. Services (an icon over a title), junctions where edges meet,
 * and groups that hold them, joined by edges that leave and enter by a side: `left`, `right`, `top` or `bottom`. The
 * sides place the parts: an edge from a's right to b's left puts b right of a. Flowchart's shape: parts annotated,
 * layout and look in the model; Mermaid's `align row` and `align column` lines are `Align` layout rules, and a name
 * in one that is no part is a `dangling-ref`, as any reference to a missing part is.
 *
 * @since 1.0.0
 */
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Schema from "effect/Schema"
import * as SchemaIssue from "effect/SchemaIssue"
import * as M from "../../internal/model/model.ts"
import * as Part from "../../Part.ts"
import * as Problem from "../../Problem.ts"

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
const isStrings = (u: unknown): u is ReadonlyArray<string> => Array.isArray(u) && u.every(Predicate.isString)

/**
 * An `Align` rule (Mermaid's `align`) names the parts it lines up, by id or key: a name that is no service, junction
 * or group is a dangling reference, retargeted to the nearest id within reach or, with none, dropped with its rule.
 */
const aligned = /*#__PURE__*/ Schema.makeFilter((input: unknown) => {
  const ids: Array<readonly [string, string]> = PLACED.flatMap((c) =>
    Part.elementsOf(input, c).flatMap((e) =>
      Predicate.isObject(e) && typeof e["id"] === "string" ? [[c, e["id"]] as const] : []
    )
  )
  const names = new Set(ids.flatMap(([c, id]) => [id, `${c}/${id}`]))
  const layout = Predicate.isObject(input) ? input["layout"] : undefined
  const rules = Predicate.isObject(layout) && Array.isArray(layout["rules"]) ? layout["rules"] : []
  const issues: Array<Schema.FilterIssue> = []
  rules.forEach((r: unknown, i) => {
    if (!Predicate.isObject(r) || r["_tag"] !== "Align" || !isStrings(r["targets"])) return
    const targets = r["targets"]
    const taken = new Set(targets)
    targets.forEach((v, j) => {
      if (names.has(v)) return
      const slash = v.indexOf("/")
      const avail = ids.filter(([c, id]) => !taken.has(id) && !taken.has(`${c}/${id}`))
      let near: string | undefined
      if (slash >= 0) {
        const [col, bare] = [v.slice(0, slash), v.slice(slash + 1)]
        if (PLACED.includes(col)) {
          const hit = Option.getOrUndefined(Problem.suggest(bare, avail.filter(([c]) => c === col).map(([, id]) => id)))
          near = hit === undefined ? undefined : `${col}/${hit}`
        } else near = Option.getOrUndefined(Problem.suggest(v, avail.map(([c, id]) => `${c}/${id}`)))
      } else near = Option.getOrUndefined(Problem.suggest(v, avail.map(([, id]) => id)))
      const at = Part.pointer(["layout", "rules", i, "targets", j])
      const fix = near !== undefined
        ? { op: "replace", path: at, value: near, description: `retargets ${v} to ${near}, the nearest id` }
        : { op: "remove", path: Part.pointer(["layout", "rules", i]), description: `removes the align of ${v}` }
      const message = `the align names ${v}, which is no part of ${PLACED.join(" or ")}`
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
export const Model: Schema.Codec<ArchitectureDiagram, unknown> = _Model
