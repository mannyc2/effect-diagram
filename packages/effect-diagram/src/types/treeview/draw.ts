/**
 * Tree view, part 2 of 4: the drawing, Schema-free. An entry a row, indented under its directory by the tree
 * engine's outline, with a guide from each directory down to its entries; directories bold, an entry of class
 * `highlight` tinted, notes muted in a column after the names, wrapped in the room. Icons are kept, not drawn (an
 * `omitted` note says so). One form, `rows`; a model's `layout` may turn it (LR draws a tidy tree).
 *
 * @since 1.0.0
 */
import type * as Diagram from "../../Diagram.ts"
import type * as Fit from "../../Fit.ts"
import * as Compose from "../../internal/compose.ts"
import * as Kit from "../../internal/graph.ts"
import { counted } from "../../internal/keys.ts"
import * as Run from "../../internal/run.ts"
import type * as Layout from "../../Layout.ts"
import type * as Look from "../../Look.ts"
import type * as Problem from "../../Problem.ts"
import type * as Scene from "../../Scene.ts"
import type { TreeView } from "./model.ts"

type Entry = TreeView["entries"][number]

/** Directories bold, a highlighted entry tinted; an author's rule on the same entries wins. */
const RULES: ReadonlyArray<Look.Rule> = [
  { when: { where: { kind: { is: "directory" } } }, set: { weight: 600 } },
  { when: { role: "node", class: "highlight" }, set: { fill: "accentTint", stroke: "accentTint" } }
]

/** Each entry's entries, the top ones under `undefined`. */
const kidsOf = (model: TreeView): Map<string | undefined, Array<Entry>> => {
  const ids = new Set(model.entries.map((e) => e.id))
  const kids = new Map<string | undefined, Array<Entry>>()
  for (const e of model.entries) {
    const p = e.parent !== e.id && ids.has(e.parent ?? "") ? e.parent : undefined
    kids.set(p, [...(kids.get(p) ?? []), e])
  }
  return kids
}

/** Alt text: the counts, then the tree as an indented list. */
export const describe = (model: TreeView): string => {
  const [kids, dirs] = [kidsOf(model), model.entries.filter((e) => e.kind === "directory").length]
  const files = counted(model.entries.length - dirs, "file", "files")
  const out = [`${model.title ?? "A tree view"}: ${files} and ${counted(dirs, "directory", "directories")}.`]
  const visit = (e: Entry, depth: number): void => {
    const note = e.note === undefined ? "" : `: ${e.note}`
    out.push(`${"  ".repeat(depth)}- ${e.name ?? e.id}${e.kind === "directory" ? "/" : ""}${note}`)
    for (const c of kids.get(e.id) ?? []) visit(c, depth + 1)
  }
  for (const e of kids.get(undefined) ?? []) visit(e, 0)
  return out.join("\n")
}

/**
 * Each note on its entry's row, in a column after the widest name, wrapped at `wide` and `margin` from the right;
 * icons said omitted.
 */
const finish = (scene: Scene.Scene, model: TreeView, context: Diagram.Context, wide: number, margin: number) => {
  const rows = new Map<string | undefined, Scene.Rect>()
  for (const m of scene.marks) if (m._tag === "Rect" && m.role === "node") rows.set(m.part, m)
  const right = Math.max(0, ...Array.from(rows.values(), (r) => r.x + r.width))
  const [x, font] = [right + 16, { ...context.look.metrics.font, style: "italic" as const }]
  let width = scene.width
  const notes: Array<Scene.Mark> = []
  for (const e of model.entries) {
    const r = rows.get(`entries/${e.id}`)
    if (e.note === undefined || r === undefined) continue
    const box = context.measure({ text: e.note, font, maxWidth: wide })
    const y = r.y + (r.height - box.height) / 2 + box.ascent
    const { lines, widths } = box
    const id = `entries/${e.id}#note`
    notes.push({
      _tag: "Text",
      id,
      role: "note",
      part: r.part,
      x,
      y,
      lines,
      widths,
      font,
      anchor: "start",
      paint: { fill: "text2" }
    })
    width = Math.max(width, x + box.width + margin)
  }
  const icons = model.entries.flatMap((e): Array<Problem.Problem> =>
    e.icon === undefined
      ? []
      : [{
        code: "omitted",
        severity: "warning",
        at: `/entries/${e.id}/icon`,
        message: `${e.id}'s icon is kept, not drawn`
      }]
  )
  const problems = [...icons, ...scene.fit.problems]
  // A guide reports as the entry it leads to.
  const marks = scene.marks.map((m) =>
    m.part?.startsWith("lines/") === true ? { ...m, part: `entries/${m.part.slice(6)}` } : m
  )
  return { ...scene, width, marks: [...marks, ...notes], fit: { ...scene.fit, problems } }
}

export const drawing: Diagram.Drawing<TreeView> = (model, context) => {
  const kids = kidsOf(model)
  const nodes = model.entries.map((e) => ({
    key: `entries/${e.id}`,
    id: e.id,
    element: e,
    label: e.name ?? e.id,
    shape: (e.class ?? "").split(/\s+/).includes("highlight") ? "round" : "text"
  }))
  const edges = Array.from(kids).flatMap(([p, list]) =>
    p === undefined ? [] : list.map((e) => ({
      key: `lines/${e.id}`,
      id: e.id,
      element: undefined,
      from: `entries/${p}`,
      to: `entries/${e.id}`,
      line: "solid" as const,
      head: "none",
      tail: "none"
    }))
  )
  const m = context.look.metrics
  const look: Look.Look = {
    ...context.look,
    metrics: { ...m, space: { ...m.space, nodePadding: [2, 6] } },
    rules: [...RULES, ...context.look.rules]
  }
  const description = model.description ?? describe(model)
  const spec = { type: "treeView", title: model.title, description, nodes, edges, groups: [] }
  // Notes wrap in the room after the widest name, no narrower than 8 em, each row as tall as its note; every row is at
  // least 24 px across, to press (WCAG 2.5.8).
  let [wide, margin] = [Infinity, 0]
  const arrange = (p: Kit.Prepared): Kit.Arranged => {
    // The widest name's right edge, as the outline indents each entry a rank further than its directory.
    const [w, rank] = [new Map(p.nodes.map((n) => [n.id, n.w])), p.spacing.rank]
    const font = { ...m.font, style: "italic" as const }
    const reach = (list: ReadonlyArray<Entry>, at: number): number =>
      Math.max(0, ...list.map((e) => Math.max(at + (w.get(e.id) ?? 0), reach(kids.get(e.id) ?? [], at + rank))))
    margin = p.margin
    wide = Math.max(8 * m.font.size, (p.room ?? Infinity) - reach(kids.get(undefined) ?? [], 0) - 16 - 2 * margin)
    const h = (s?: string) => (s === undefined ? 0 : context.measure({ text: s, font, maxWidth: wide }).height + 4)
    return { sizes: new Map(model.entries.map((e) => [`entries/${e.id}`, [24, h(e.note)]])) }
  }
  return Run.map(Kit.draw(spec, { ...context, look }, arrange), (scene) => finish(scene, model, context, wide, margin))
}

/** One form: rows, already tight, laid out once. */
export const forms: ReadonlyArray<Fit.Form<TreeView>> = [
  { name: "rows", settings: () => ({ spacing: { node: 3, rank: 20 } }), tight: false }
]

/** The tree engine first (the default), then layered and manual, for a model that names one. */
export const engines: ReadonlyArray<Layout.Engine> = [Compose.tree, Compose.layered, Compose.manual]

export const drawable: Diagram.Drawable<TreeView> = { name: "treeView", drawing, forms, engines }
