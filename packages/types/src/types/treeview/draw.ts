/**
 * Tree view. An entry a row, indented under its directory by the tree engine's outline, with a guide from each
 * directory down to its entries; directories bold, an entry of class `highlight` on the accent's tint with its outline
 * and guide in the accent, notes muted in a column after the names, wrapped in the room. Icons are kept, not drawn,
 * which is said. One form; a model's `layout` may turn it (LR draws a tidy tree).
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as D from "@effect-diagram/core/kit/Draw"
import * as Kit from "@effect-diagram/core/kit/Graph"
import * as S from "@effect-diagram/core/kit/Sheet"
import * as Tree from "@effect-diagram/core/kit/Tree"
import * as Problem from "@effect-diagram/doc/Problem"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as String from "effect/String"
import * as Struct from "effect/Struct"
import type { TreeView } from "./model.ts"

const { $is: markIs } = /*#__PURE__*/ Data.taggedEnum<Scene.Mark>()
const isRect = /*#__PURE__*/ markIs("Rect")

type Entry = TreeView["entries"][number]

/**
 * Directories bold; a highlighted entry on the accent's tint, its outline and its guide in `accentLine`, the accent's
 * colour for lines (3:1 on the tint and the canvas, light and dark). Under the author's rules.
 */
const DIRECTORY: Look.Style = { weight: 600 }
const HIGHLIGHT: Look.Style = {
  fill: "accentTint",
  stroke: "accentLine"
}
const lit = (e: Entry) => String.split(e.class ?? "", /\s+/).includes("highlight")

/** Alt text: the counts, then the tree as an indented list. */
const describe = (model: TreeView): string => {
  const kids = Tree.kidsOf(model.entries)
  const dirs = Array.countBy(model.entries, (e) => e.kind === "directory")
  const lines: Array<string> = []
  const visit = (e: Entry, depth: number): void => {
    const note = e.note === undefined ? "" : `: ${e.note}`
    lines.push(`${String.repeat("  ", depth)}- ${e.name ?? e.id}${e.kind === "directory" ? "/" : ""}${note}`)
    for (const c of kids.get(e.id) ?? []) visit(c, depth + 1)
  }
  for (const e of kids.get(undefined) ?? []) visit(e, 0)
  return D.says({
    title: model.title,
    kind: "tree view",
    counts: [[model.entries.length - dirs, "file", "files"], [dirs, "directory", "directories"]],
    lines
  })
}

const drawing: Diagram.Drawing<TreeView> = (model, attempt) => {
  const { look, measure } = attempt
  const m = look.metrics
  const font = { ...m.font, style: "italic" as const }
  const { edges, nodes } = Tree.spec(
    "entries",
    model.entries,
    (e) => ({ label: e.name ?? e.id, shape: lit(e) ? "round" : "text" })
  )
  const description = model.description ?? describe(model)
  const spec = { type: "treeView", title: model.title, description, nodes, edges, groups: [] }
  const tight = { ...look, metrics: { ...m, space: { ...m.space, nodePadding: [2, 6] as const } } }
  // Each entry's note as the room lays it out: wrapped after the widest name, no narrower than 8 em. A row is as tall
  // as its note, and at least 24 px across, to press (WCAG 2.5.8).
  const notes = new Map<string, Text.Box>()
  let margin = 0
  const arrange = (p: Kit.Prepared): Kit.Arranged => {
    // The widest name's right edge, as the outline indents each entry a rank further than its directory.
    const kids = Tree.kidsOf(model.entries)
    const w = new Map(Array.map(p.nodes, (n) => [n.id, n.w]))
    const reach = (at: number, parent?: string): number =>
      Math.max(
        0,
        ...Array.map(kids.get(parent) ?? [], (e) => Math.max(at + (w.get(e.id) ?? 0), reach(at + p.spacing.rank, e.id)))
      )
    margin = p.margin
    const maxWidth = Math.max(8 * m.font.size, (p.room ?? Infinity) - reach(0) - 16 - 2 * margin)
    for (const { id, note } of model.entries) {
      if (note !== undefined) notes.set(`entries/${id}`, measure({ text: note, font, maxWidth }))
    }
    return { sizes: new Map(Array.map(nodes, ({ key }) => [key, [24, (notes.get(key)?.height ?? -4) + 4]])) }
  }
  return Effect.map(Kit.draw(spec, { ...attempt, look: tight }, arrange), (scene) => {
    const rows = Array.filter(scene.marks, (k): k is Scene.Rect => isRect(k) && k.role === "node")
    const x = Math.max(0, ...Array.map(rows, (r) => r.x + r.width)) + 16
    const marks = [...scene.marks]
    const pen = S.painter(m, marks)
    let width = scene.width
    for (const { height: tall, part, y } of rows) {
      const box = notes.get(part ?? "")
      if (box === undefined) continue
      const words = { given: true, box, font, fill: "text2", width: box.width, height: box.height }
      pen.text(part, "note", words, [x, y + (tall - box.height) / 2], { role: "note" })
      width = Math.max(width, x + box.width + margin)
    }
    const icons = Array.flatMap(
      model.entries,
      ({ icon, id }) =>
        icon === undefined ? [] : [Problem.make("omitted", `/entries/${id}/icon`, `${id}'s icon is kept, not drawn`)]
    )
    return { ...scene, width, marks, fit: { ...scene.fit, problems: [...icons, ...scene.fit.problems] } }
  })
}

export const drawable: Diagram.Drawable<TreeView> = {
  name: "treeView",
  describe,
  drawing,
  // One form: rows, already tight, laid out once.
  forms: [{ name: "rows", settings: () => ({ spacing: { node: 3, rank: 20 } }), tight: false }],
  engines: Tree.engines,
  draws: Kit.DRAWS,
  styles: (model) =>
    Array.flatMap(model.entries, (e) => {
      const own = { ...(e.kind === "directory" ? DIRECTORY : {}), ...(lit(e) ? HIGHLIGHT : {}) }
      return Struct.keys(own).length === 0 ? [] : [[`entries/${e.id}`, own] as const]
    })
}
