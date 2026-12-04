/**
 * Architecture diagram, part 1 of 4: the model Schema. Services (an icon over a title), junctions where edges meet,
 * and groups that hold them, joined by edges that leave and enter by a side: `left`, `right`, `top` or `bottom`. The
 * sides place the parts: an edge from a's right to b's left puts b right of a. Flowchart's shape: parts annotated,
 * layout and look in the model; Mermaid's `align row` and `align column` lines are `Align` layout rules, and a name
 * in one that is no part is a `dangling-ref`, as any reference to a missing part is.
 *
 * @since 1.0.0
 */
import * as Schema from "effect/Schema"
import * as SchemaIssue from "effect/SchemaIssue"
import * as Diagram from "../../Diagram.ts"
import * as Keys from "../../internal/keys.ts"
import * as Part from "../../Part.ts"

const NODES = ["services", "junctions"]
/** The side of a part an edge leaves or enters by. */
export const Side = /*#__PURE__*/ Schema.Literals(["left", "right", "top", "bottom"])

export const Service = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id,
    /** The title drawn under the icon; absent, none. */
    label: Schema.optionalKey(Schema.String),
    /** The icon: `database`, `server`, `disk`, `internet` or `cloud`, or a pack's (`logos:aws-s3`) the look has. */
    icon: Schema.optionalKey(Schema.String),
    /** Words drawn in the service's box in place of an icon. */
    text: Schema.optionalKey(Schema.String),
    group: Schema.optionalKey(Part.ref("groups", { parent: true }))
  }).annotate({ identifier: "Service", description: "A thing the architecture holds, its icon over its title" }))()

export const Junction = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id,
    group: Schema.optionalKey(Part.ref("groups", { parent: true }))
  }).annotate({ identifier: "Junction", description: "A point where edges meet" }))()

export const Group = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id,
    label: Schema.optionalKey(Schema.String),
    /** An icon drawn before the title, as a service's. */
    icon: Schema.optionalKey(Schema.String),
    parent: Schema.optionalKey(Part.ref("groups", { parent: true }))
  }).annotate({ identifier: "Group", description: "A frame round services, junctions and other groups" }))()

export const Edge = /*#__PURE__*/ (() =>
  Schema.Struct({
    /** Optional: an edge without an id is keyed `from->to` (`#2` for repeats). */
    id: Schema.optionalKey(Part.Id),
    from: Part.ref(NODES, { end: "from" }),
    /** The side of `from` the edge leaves by. */
    fromSide: Side,
    to: Part.ref(NODES, { end: "to" }),
    toSide: Side,
    label: Schema.optionalKey(Schema.String),
    /** The ends drawn with an arrowhead; absent, neither. */
    arrow: Schema.optionalKey(Schema.Literals(["to", "from", "both"])),
    /** The edge meets the border of the group round `from` (or `to`), not the part (Mermaid's `{group}`). */
    fromGroup: Schema.optionalKey(Schema.Boolean),
    toGroup: Schema.optionalKey(Schema.Boolean)
  }).annotate({ identifier: "Edge", description: "A line from a side of one part to a side of another" }))()

const PLACED = ["services", "junctions", "groups"]
/**
 * An `Align` rule (Mermaid's `align`) names the parts it lines up, by id or key: a name that is no service, junction
 * or group is a dangling reference, retargeted to the nearest id within reach or, with none, dropped with its rule.
 */
const aligned = /*#__PURE__*/ Schema.makeFilter((input: unknown) => {
  const ids = PLACED.flatMap((c) =>
    Keys.elementsOf(input, c).flatMap((e) => (Keys.isRec(e) && typeof e["id"] === "string" ? [[c, e["id"]]] : []))
  )
  const names = new Set(ids.flatMap(([c, id]) => [id, `${c}/${id}`]))
  const layout = Keys.isRec(input) ? input["layout"] : undefined
  const rules = Keys.isRec(layout) && Array.isArray(layout["rules"]) ? layout["rules"] : []
  const issues: Array<Schema.FilterIssue> = []
  rules.forEach((r: unknown, i) => {
    if (!Keys.isRec(r) || r["_tag"] !== "Align" || !Keys.isStrings(r["targets"])) return
    const targets = r["targets"]
    targets.forEach((v, j) => {
      if (names.has(v)) return
      const near = Keys.inReach(v, Keys.nearest(v, ids.map(([, id]) => id ?? "").filter((id) => !targets.includes(id))))
      const at = Keys.pointer(["layout", "rules", i, "targets", j])
      const fix = near !== undefined
        ? { op: "replace", path: at, value: near, description: `retargets ${v} to ${near}, the nearest id` }
        : { op: "remove", path: Keys.pointer(["layout", "rules", i]), description: `removes the align of ${v}` }
      const message = `the align names ${v}, which is no part of ${PLACED.join(" or ")}`
      issues.push({
        path: ["layout", "rules", i, "targets", j],
        issue: new SchemaIssue.InvalidValue({ message, "diagram/code": "dangling-ref", "diagram/fix": [fix] })
      })
    })
  })
  return issues.length === 0 ? undefined : issues
})

export const Model = /*#__PURE__*/ (() =>
  Schema.Struct({
    ...Diagram.fields,
    services: Part.collection(Service, { role: "node", label: "label" }),
    junctions: Schema.optionalKey(Part.collection(Junction, { role: "node" })),
    groups: Schema.optionalKey(Part.collection(Group, { role: "group", label: "label" })),
    edges: Part.collection(Edge, { role: "edge", label: "label" })
  }).check(Part.acyclic("groups", "parent"), aligned).annotate({
    identifier: "ArchitectureDiagram",
    title: "Architecture diagram"
  }))()

export type ArchitectureDiagram = typeof Model.Type
