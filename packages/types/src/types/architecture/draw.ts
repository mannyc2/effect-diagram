/**
 * Architecture diagram, part 2 of 4: the drawing and its forms. Type-only imports of the model: no Schema here.
 *
 * A service is its icon in a square with its title under it: Mermaid's five (`database`, `server`, `disk`,
 * `internet`, `cloud`) are drawn here, a pack's icon (`logos:aws-s3`) when the look has a shape by that name, and any
 * other as a card, reported. A service with words in place of an icon is a box holding them over its title. A
 * junction is a dot where its edges meet, a group a box round what it holds, its icon and title in the corner. An
 * edge leaves and enters by the sides it names (a `Port` rule at each end) with arrowheads where it says; `fromGroup`
 * and `toGroup` end it at the border of the group round its part.
 *
 * The grid engine places parts by those sides, and `Align` rules (Mermaid's `align`) put them in rows and columns.
 * Forms, each filling only what the author left unset: `grid` (the grid engine, square lines), `compact` (the grid
 * with tighter gaps and line labels as numbered notes), then `narrow` (the layered engine top to bottom, notes too)
 * where no grid fits. An engine that does not read sides (stress, manual) is not handed them, and the layered engine
 * only those along its flow (top and bottom, top to bottom), so no line turns back through its own service; there,
 * services joined to nothing take a rank each, down the flow, rather than all sharing the first.
 *
 * @since 1.0.0
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Fit from "@effect-diagram/core/Fit"
import { type Named, namesOf, says, targetsOf } from "@effect-diagram/core/kit/Draw"
import * as Kit from "@effect-diagram/core/kit/Graph"
import * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Layout from "@effect-diagram/layout/Layout"
import type * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import { memoize } from "effect/Function"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as String from "effect/String"
import type { ArchitectureDiagram } from "./model.ts"

const { $is: ruleIs } = /*#__PURE__*/ Data.taggedEnum<Layout.Rule>()
const isAlign = /*#__PURE__*/ ruleIs("Align")
const isGap = /*#__PURE__*/ ruleIs("Gap")
const isPin = /*#__PURE__*/ ruleIs("Pin")
const isPort = /*#__PURE__*/ ruleIs("Port")
const { $is: markIs } = /*#__PURE__*/ Data.taggedEnum<Scene.Mark>()
const isPath = /*#__PURE__*/ markIs("Path")

const ICON = 48
// dprint-ignore: a table, the glyphs on a 24 px grid; `shapes` sets each in a square, inset by a seventh
const GLYPHS: Readonly<Record<string, string>> = {
  database: "M4 6C4 4.3 7.6 3 12 3C16.4 3 20 4.3 20 6C20 7.7 16.4 9 12 9C7.6 9 4 7.7 4 6ZM4 6L4 18M20 6L20 18M4 18C4 19.7 7.6 21 12 21C16.4 21 20 19.7 20 18M4 12C4 13.7 7.6 15 12 15C16.4 15 20 13.7 20 12",
  server: "M3 4L21 4L21 11L3 11ZM3 13L21 13L21 20L3 20ZM11 7.5L17 7.5M11 16.5L17 16.5M6 7.5L8 7.5M6 16.5L8 16.5",
  disk: "M5 3L19 3L19 21L5 21ZM12 6.5C14.2 6.5 16 8.3 16 10.5C16 12.7 14.2 14.5 12 14.5C9.8 14.5 8 12.7 8 10.5C8 8.3 9.8 6.5 12 6.5ZM8 18L11 18",
  internet: "M12 3C17 3 21 7 21 12C21 17 17 21 12 21C7 21 3 17 3 12C3 7 7 3 12 3ZM3 12L21 12M12 3C14 3 15.6 7 15.6 12C15.6 17 14 21 12 21C10 21 8.4 17 8.4 12C8.4 7 10 3 12 3Z",
  cloud: "M7 18C4.8 18 3 16.2 3 14C3 12.2 4.3 10.7 6.1 10.1C6.9 7.6 9.2 6 12 6C14.6 6 16.8 7.6 17.6 9.6C20 9.9 21.8 11.8 21.8 14C21.8 16.2 20 18 17.8 18Z",
  card: "M7 4L17 4C18.7 4 20 5.3 20 7L20 17C20 18.7 18.7 20 17 20L7 20C5.3 20 4 18.7 4 17L4 7C4 5.3 5.3 4 7 4ZM8 8.5L16 8.5M8 12L16 12M8 15.5L13 15.5"
}
/** A junction: a dot 10 px across in the middle of an icon's room, so it lines up with the icons beside it. */
const DOT =
  "M0.5 0.396C0.557 0.396 0.604 0.443 0.604 0.5C0.604 0.557 0.557 0.604 0.5 0.604C0.443 0.604 0.396 0.557 0.396 0.5C0.396 0.443 0.443 0.396 0.5 0.396Z"
/**
 * The icons as shapes, each a square and its glyph, named `icon-` and the icon's name so a look's shape of the same
 * name (flowchart's `cloud`) does not stand in for one; and the junction's dot. Made once, when first drawn.
 */
const shapes = /*#__PURE__*/ memoize((glyphs: Readonly<Record<string, string>>): Record<string, Look.ShapeDef> =>
  Record.fromEntries([
    ...Array.map(Record.toEntries(glyphs), ([name, d]) => {
      // pattern-exception: PAT-04 — a glyph's numbers scaled into the unit square (no Effect form: String.replace takes no replacer function)
      // oxlint-disable-next-line effecttsgo/prefer-effect-string
      const unit = d.replace(
        /[\d.]+/g,
        (n) => globalThis.String(Math.round(1000 / 7 + (globalThis.Number(n) * 5000) / 168) / 1000)
      )
      return [`icon-${name}`, { path: `M0 0L1 0L1 1L0 1Z${unit}` }] as const
    }),
    ["icon-dot", { path: DOT }]
  ])
)

/** Alt text: the title, the counts, and the first services. */
export const describe = (model: ArchitectureDiagram): string =>
  says({
    title: model.title,
    kind: "architecture diagram",
    counts: [[model.services.length, "service", "services"], [model.edges.length, "edge", "edges"]],
    items: namesOf(model.services)
  })

export const drawing = (model: ArchitectureDiagram, context: Diagram.DrawAttempt): ReturnType<typeof Kit.draw> => {
  const problems: Array<Problem.Problem> = []
  const own = shapes(GLYPHS)
  const spaces = new Set(Array.map(model.groups ?? [], (g) => g.id))
  const group = (g: string | undefined) => (g !== undefined && spaces.has(g) ? `groups/${g}` : undefined)
  /** An icon's shape: Mermaid's five, else the look's by its name (a pack's), else a card, reported. */
  const icon = (name: string | undefined, at: string): string | undefined => {
    if (name !== undefined && Record.has(own, `icon-${name}`)) return `icon-${name}`
    if (name === undefined || Record.has(context.look.shapes, name)) return name
    problems.push(Problem.make("unknown-shape", at, `the icon ${name} is not in the look; a card`))
    return "icon-card"
  }
  const parts = new Map<string, { readonly key: string; readonly group?: string | undefined }>()
  const nodes = Array.map(model.services, (s): Kit.NodeSpec => {
    const part = { key: `services/${s.id}`, id: s.id, element: s, group: group(s.group) }
    parts.set(s.id, part)
    const ruleIcon = context.style(part.key, "node").icon
    const shape = icon(ruleIcon ?? s.icon, ruleIcon === undefined ? `/services/${s.id}/icon` : `/services/${s.id}`)
    if (shape === undefined && s.text !== undefined) {
      return { ...part, label: s.label === undefined ? s.text : `${s.text}\n${s.label}`, shape: "box" }
    }
    return { ...part, label: s.label ?? "", shape: shape ?? "box", figure: [ICON, ICON] }
  })
  for (const j of model.junctions ?? []) {
    const part = { key: `junctions/${j.id}`, id: j.id, element: j, group: group(j.group) }
    parts.set(j.id, part)
    nodes.push({ ...part, label: "", shape: "icon-dot", figure: [ICON, ICON] })
  }
  const keys = Part.keysOf(model.edges, Kit.EDGES)
  const ports: Array<Layout.Rule> = []
  const edges = Array.flatMap(model.edges, (e, i): Array<Kit.EdgeSpec> => {
    const key = `edges/${keys[i] ?? ""}`
    const a = parts.get(e.from)
    const b = parts.get(e.to)
    if (a === undefined || b === undefined) {
      problems.push(
        Problem.make("omitted", `/${key}`, `the edge's end ${a === undefined ? e.from : e.to} is no service`)
      )
      return []
    }
    ports.push({ _tag: "Port", lines: [key], end: "from", side: e.fromSide })
    ports.push({ _tag: "Port", lines: [key], end: "to", side: e.toSide })
    const head = e.arrow === "to" || e.arrow === "both"
    const tail = e.arrow === "from" || e.arrow === "both"
    return [{
      key,
      id: keys[i] ?? "",
      element: e,
      from: (e.fromGroup === true ? a.group : undefined) ?? a.key,
      to: (e.toGroup === true ? b.group : undefined) ?? b.key,
      label: e.label,
      line: "solid",
      head: head ? "arrow" : "none",
      tail: tail ? "arrow" : "none"
    }]
  })
  const spec: Kit.Spec = {
    type: "architecture",
    title: model.title,
    description: model.description ?? describe(model),
    nodes,
    edges,
    groups: Array.map(model.groups ?? [], (g) => {
      const ruleIcon = context.style(`groups/${g.id}`, "group").icon
      const named = ruleIcon ?? g.icon
      const label = g.label ?? (named === undefined ? undefined : "")
      return {
        key: `groups/${g.id}`,
        id: g.id,
        element: g,
        label,
        parent: group(g.parent),
        icon: icon(named, ruleIcon === undefined ? `/groups/${g.id}/icon` : `/groups/${g.id}`)
      }
    }),
    shapes: own,
    problems
  }
  // The sides as `Port` rules, for an engine that reads them; another draws its lines its own way, unreported. The
  // layered engine gets the sides along its flow only: a line leaving across it (a left side, top to bottom) turns
  // back through its own service and title. Services joined to nothing, and named by no rule of the author's, follow
  // one another down its flow, a rank each, rather than all sharing its first. They go ahead of the author's rules,
  // which win, and whose problems keep their pointers.
  const engine = Option.getOrElse(
    Array.findFirst(context.engines, (e) => e.name === context.settings.engine),
    () => Layout.grid
  )
  if (engine.name !== "layered") {
    return Kit.draw(spec, context, () => ({ rules: engine.honors.includes("Port") ? ports : [] }))
  }
  const dir = context.settings.direction
  const tb = dir === undefined || dir === "TB" || dir === "BT"
  const along = Array.filter(ports, (r) => isPort(r) && (r.side === "top" || r.side === "bottom") === tb)
  const services = Array.map(model.services, (s) => ["services", s.id, s, `services/${s.id}`] as const)
  const named = new Set(Array.flatMap(context.settings.rules ?? [], (r) => {
    const ids = isPin(r) ? [r.part] : isGap(r) ? [r.from, r.to] : "targets" in r ? r.targets : []
    return targetsOf(ids, services, "architecture")
  }))
  const joined = new Set(Array.flatMap(model.edges, (e) => [e.from, e.to]))
  const alone = Array.filter(model.services, (s) => !joined.has(s.id) && !named.has(`services/${s.id}`))
  const order: Layout.Rule = { _tag: "Order", targets: Array.map(alone, (s) => `services/${s.id}`), axis: "flow" }
  return Kit.draw(spec, context, () => ({ rules: [...along, ...(alone.length > 1 ? [order] : [])] }))
}

export const forms: ReadonlyArray<Fit.Form<ArchitectureDiagram>> = [
  { name: "grid", settings: () => ({ engine: "grid", routes: "orthogonal" }) },
  {
    name: "compact",
    settings: () => ({ engine: "grid", routes: "orthogonal", spacing: { node: 16, rank: 24 }, edgeLabels: "notes" })
  },
  {
    name: "narrow",
    settings: () => ({ engine: "layered", direction: "TB", edgeLabels: "notes", routes: "orthogonal" })
  }
]

/** The grid first (the default), then layered, stress and manual. */
export const engines: ReadonlyArray<Layout.Engine> = [Layout.grid, Layout.layered, Layout.stress, Layout.manual]

/** A box's corners, x0 y0 x1 y1, round a run of x y numbers. */
const corners = (q: ReadonlyArray<number>) => {
  const xs = Array.filter(q, (_, i) => i % 2 === 0)
  const ys = Array.filter(q, (_, i) => i % 2 === 1)
  return [
    Number.ReducerMin.combineAll(xs),
    Number.ReducerMin.combineAll(ys),
    Number.ReducerMax.combineAll(xs),
    Number.ReducerMax.combineAll(ys)
  ] as const
}

/**
 * Each line that runs through a service or junction it does not join, said as an `overlap`: square lines between a
 * dense diagram's cells can cross a part in their way, and the reader would take the part for a stop on the line.
 */
const through = (model: ArchitectureDiagram, scene: Scene.Scene): Scene.Scene => {
  const keys = Part.keysOf(model.edges, Kit.EDGES)
  const ends = new Map<string, readonly [string, string]>(
    Array.map(model.edges, (e, i) => [`edges/${keys[i] ?? ""}`, [e.from, e.to]])
  )
  const parts = Array.flatMap(scene.marks, (m) =>
    isPath(m) && m.role === "node" && m.part !== undefined
      ? [{ part: m.part, box: corners(m.outline.contours[0]?.points ?? []) }]
      : [])
  const crosses = (q: ReadonlyArray<number>, a: number, b: number, c: number, d: number): boolean => {
    for (let i = 0; i + 7 < q.length; i += 6) {
      for (let k = 0; k <= 10; k++) {
        const t = k / 10
        const u = 1 - t
        const at = (j: number) =>
          u ** 3 * v(q, i + j) + 3 * u * u * t * v(q, i + j + 2) +
          3 * u * t * t * v(q, i + j + 4) + t ** 3 * v(q, i + j + 6)
        const x = at(0)
        const y = at(1)
        if (x > a + 1 && x < c - 1 && y > b + 1 && y < d - 1) return true
      }
    }
    return false
  }
  const said: Array<Problem.Problem> = []
  for (const line of scene.marks) {
    const joins = line.part === undefined ? undefined : ends.get(line.part)
    if (!isPath(line) || line.role !== "edge" || String.includes(line.id, "#") || joins === undefined) continue
    const q = line.outline.contours[0]?.points ?? []
    const [x0, y0, x1, y1] = corners(q)
    for (const { part, box: [a, b, c, d] } of parts) {
      if (
        Array.some(joins, (id) => String.endsWith(part, `/${id}`)) || c < x0 || a > x1 || d < y0 || b > y1 ||
        !crosses(q, a, b, c, d)
      ) {
        continue
      }
      const message = `the line ${line.part} runs through ${part}, which it does not join`
      said.push(Problem.make("overlap", `/${line.part}`, message, { related: [part] }))
    }
  }
  return said.length === 0 ? scene : { ...scene, fit: { ...scene.fit, problems: [...scene.fit.problems, ...said] } }
}
const v = (q: ReadonlyArray<number>, i: number): number => q[i] ?? 0

/** The codes that say a layout rule was not kept as asked. */
const REPORTS: ReadonlyArray<string> = ["unhonored", "unmet", "clash", "pin-against-flow"]

/**
 * Each `Align` rule on its parts' starts or ends that the drawing misses where the engine met it, said `unmet`: the
 * engine lines up the room it gives a part, and a junction's room is an icon's (so its dot lines up with the icons
 * beside it) with the dot drawn in its middle, so a junction aligned by its room's start or end with a service stands
 * 19 px in from the service's. Measured as the reader sees it, on each service's and junction's drawn box (its own
 * marks but lines); a rule already said is left as it is.
 */
const inset = (model: ArchitectureDiagram, rules: ReadonlyArray<Layout.Rule>, scene: Scene.Scene): Scene.Scene => {
  const parts: ReadonlyArray<Named> = [
    ...Array.map(model.services, (s): Named => ["services", s.id, s, `services/${s.id}`]),
    ...Array.map(model.junctions ?? [], (j): Named => ["junctions", j.id, j, `junctions/${j.id}`])
  ]
  const nodes = new Set(Array.map(parts, ([, , , n]) => n))
  const boxOf = (k: string): Scene.Box | undefined => {
    const own = Array.filter(scene.marks, (m) => m.part === k && m.role !== "edge")
    return own.length === 0 ? undefined : Scene.bounds(own)
  }
  const said = (at: string) =>
    Array.some(
      [...scene.layout, ...scene.fit.problems],
      (p) => REPORTS.includes(p.code) && (p.at === at || String.startsWith(p.at, `${at}/`))
    )
  const missed = Array.flatMap(rules, (r, i): Array<Problem.Problem> => {
    const at = Layout.ruleAt(i)
    if (!isAlign(r) || r.at === undefined || r.at === "center" || said(at)) return []
    const [lo, size] = r.axis === "x" ? (["x", "width"] as const) : (["y", "height"] as const)
    const ends = Array.flatMap(targetsOf(r.targets, parts, "architecture"), (k) => {
      const b = nodes.has(k) ? boxOf(k) : undefined
      return b === undefined ? [] : [b[lo] + (r.at === "end" ? b[size] : 0)]
    })
    if (ends.length < 2) return []
    const spread = Number.ReducerMax.combineAll(ends) - Number.ReducerMin.combineAll(ends)
    return spread > 0.5
      ? [Problem.removable(
        "unmet",
        at,
        `the engine lined up the parts' rooms, but drawn their ${r.at}s are ${spread.toFixed(1)} px apart on ${r.axis}`
      )]
      : []
  })
  return missed.length === 0 ? scene : { ...scene, layout: [...scene.layout, ...missed] }
}

/** The Schema-free members: `Diagram.draw(drawable)` draws with them; `index.ts` builds the type from them. */
export const drawable: Diagram.Drawable<ArchitectureDiagram> = {
  name: "architecture",
  describe,
  drawing: (model, context) =>
    Effect.map(
      drawing(model, context),
      (scene) => through(model, inset(model, context.settings.rules ?? [], scene))
    ),
  forms,
  engines,
  draws: /*#__PURE__*/ Kit.DRAWS.concat("icon"),
  // A junction is a dot in the lines' colour, under the look's rules.
  styles: (model) =>
    Array.map(model.junctions ?? [], (j) => [`junctions/${j.id}`, { fill: "edge", stroke: "edge" }] as const)
}
