/**
 * A tree view: entries nested under the directories that hold them, as a file explorer or a `tree` command
 * shows them, each with a name, an optional icon, a note and a class a page's CSS can match. Rows are
 * drawn in order with guide lines from each directory to its last entry.
 *
 * An entry's marks are named by its path of names from the top, as a file's path names it (`row:src/lib/a.ts`,
 * `name:src/lib/a.ts`), never by its place. Each name is escaped, with a `/` in it written `%2F`, and numbered `#2`
 * and on among its siblings where two share one.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/treeview/model.ts, render.ts, icons.ts), Copyright (c) 2026
 * kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 0.1.0
 */
import { Schema } from "effect"
import * as Part from "../internal/model/PartAnnotation.ts"
import * as Entities from "../internal/text/Entities.ts"
import * as Label from "../text/Label.ts"
import * as Prose from "../internal/text/Prose.ts"
import type { Mark, Picture, Segment, Words } from "../model/Mark.ts"
import { r } from "../model/Mark.ts"
import * as Parts from "../internal/picture/Parts.ts"
import * as Frame from "../internal/kit/Frame.ts"
import * as Text from "../internal/kit/Text.ts"
import * as Problem from "../model/Problem.ts"
import * as Type from "../draw/Type.ts"

export { Sized as Layout } from "../internal/types/Layout.ts"

/**
 * A file or a directory and the entries inside it, with its name and, where it has them, an icon, a class and a note.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Entry = Readonly<{
  name: string
  kind: "file" | "directory"
  icon?: string
  class?: string
  description?: string
  children: ReadonlyArray<Entry>
}>

/**
 * The model as data: what a value must hold to be one, and what each part means.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Model = /* @__PURE__ */ (() => {
  const EntrySchema: Schema.Codec<Entry, Entry> = Schema.Struct({
    name: Schema.String.annotate({ description: "The name as it's written, without a closing slash" }),
    kind: Schema.Literals(["file", "directory"]).annotate({ description: "Whether it's a file or a directory" }),
    icon: Schema.optionalKey(Schema.String.annotate({ description: "An icon's name, pack:name, as a page that has icons knows it" })),
    class: Schema.optionalKey(Schema.String.annotate({ description: "A class name a page's own CSS can match. highlight marks the row" })),
    description: Schema.optionalKey(Schema.String.annotate({ description: "A note, drawn after the name" })),
    children: Schema.Array(Schema.suspend((): Schema.Codec<Entry, Entry> => EntrySchema)).annotate({ description: "The entries inside, in order" })
  }).annotate({ ...Part.named("entry", { steps: true }), title: "Entry", description: "A file or a directory and what is inside it" })
  return Schema.Struct({
    title: Schema.String.annotate({ description: "The tree's name. Empty for none" }),
    entries: Schema.Array(EntrySchema).annotate({ description: "The top-level entries in order" })
  }).annotate({ title: "TreeView", description: "Files and directories nested as a file explorer shows them" })
})()
export type Model = typeof Model.Type

/**
 * The name Mermaid gives its own two icons.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const BUILTIN = "mermaid-treeview"

type Spec = Readonly<Omit<Entry, "children" | "kind"> & { kind?: "file" | "directory"; children?: ReadonlyArray<Spec> }>

const entryOf = (spec: Spec): Entry => ({
  name: spec.name,
  kind: spec.kind ?? (spec.children !== undefined && spec.children.length > 0 ? "directory" : "file"),
  ...(spec.icon === undefined ? {} : { icon: spec.icon }),
  ...(spec.class === undefined ? {} : { class: spec.class }),
  ...(spec.description === undefined ? {} : { description: spec.description }),
  children: (spec.children ?? []).map(entryOf)
})

/**
 * A tree from its entries. An entry with children is a directory unless its spec says otherwise.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = (spec: Readonly<{ title?: string | undefined; entries: ReadonlyArray<Spec> }>): Model => ({
  title: spec.title ?? "",
  entries: spec.entries.map(entryOf)
})

/**
 * Every entry in the order it's drawn, with how deep it is and the path to it.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const walk = (model: Model): ReadonlyArray<Readonly<{ entry: Entry; depth: number; of: ReadonlyArray<string | number> }>> => {
  const out: Array<{ entry: Entry; depth: number; of: ReadonlyArray<string | number> }> = []
  const visit = (entries: ReadonlyArray<Entry>, depth: number, of: ReadonlyArray<string | number>): void => {
    entries.forEach((entry, index) => {
      const here = [...of, index]
      out.push({ entry, depth, of: here })
      visit(entry.children, depth + 1, [...here, "children"])
    })
  }
  visit(model.entries, 0, ["entries"])
  return out
}

/** Each entry's name in its marks' ids, by its path into the model: the names from the top down to it, joined by `/`. */
const namesOf = (model: Model): ReadonlyMap<string, string> => {
  const names = new Map<string, string>()
  const visit = (entries: ReadonlyArray<Entry>, of: ReadonlyArray<string | number>, above: string | undefined): void => {
    const own = Parts.named(entries.map((entry) => entry.name)).map((name) => name.replace(/\//g, "%2F"))
    entries.forEach((entry, index) => {
      const here = [...of, index]
      const name = above === undefined ? (own[index] ?? String(index)) : `${above}/${own[index] ?? index}`
      names.set(here.join("."), name)
      visit(entry.children, [...here, "children"], name)
    })
  }
  visit(model.entries, ["entries"], undefined)
  return names
}

const check = (model: Model): ReadonlyArray<Problem.Problem> => {
  const found: Array<Problem.Problem> = []
  for (const { entry, of } of walk(model)) {
    const path = Problem.pathOf(of)
    if (entry.name.trim() === "") {
      found.push(Problem.make({
        code: "treeview-name",
        severity: "warning",
        path: `${path}.name`,
        what: "An entry has no name",
        why: "Its row is empty",
        fix: "Name the file or the directory"
      }))
    }
  }
  if (model.entries.length === 0) {
    found.push(Problem.make({
      code: "treeview-empty",
      severity: "warning",
      path: "entries",
      what: "The tree has no entries",
      why: "There is nothing to draw",
      fix: "Add the files and directories to show"
    }))
  }
  return found
}

const ICON_GAP = 6
const DESC_GAP = 16
const GUIDE_INSET = 7
const ELBOW = 4
const OVERHANG = 4
const PAD_X = 5
const PAD_Y = 2
const INDENT = 15

const polygon = (points: ReadonlyArray<readonly [number, number]>, at: number, top: number, size: number): ReadonlyArray<Segment> => [
  ...points.map(([x, y], index): Segment => [index === 0 ? "M" : "L", r(at + (x / 24) * size), r(top + (y / 24) * size)]),
  ["Z"]
]

/** The outline of a folder or a file on a 24 by 24 grid, set at `size` pixels. */
const glyph = (kind: "file" | "directory", at: number, top: number, size: number): ReadonlyArray<Segment> =>
  kind === "directory"
    ? polygon([[3, 6.5], [9.2, 6.5], [11.6, 9], [21, 9], [21, 19], [3, 19]], at, top, size)
    : polygon([[6, 3], [14, 3], [19, 8.5], [19, 21], [6, 21]], at, top, size)

const draw = (model: Model, options: Type.Drawing = {}): Picture => {
  const size = options.size ?? 14
  const measure = options.measure
  const room = options.room === undefined ? Infinity : options.room - Frame.PAD * 2
  const rows = walk(model)
  const rowHeight = Math.round(size * 1.5) + 2 * PAD_Y
  const iconSize = size
  const deepest = Math.max(0, ...rows.map((row) => row.depth))
  const natural = INDENT + PAD_X
  const step = options.room === undefined ? natural : Math.min(natural, Math.max(4, (room - 120) / Math.max(1, deepest)))
  const title = Frame.title(model.title, { size, measure, width: Math.max(room, 160), plain: true })
  const titleH = title?.height ?? 0
  const siblingsWithIcon = (entries: ReadonlyArray<Entry>): boolean => entries.some((entry) => entry.icon !== undefined)
  const slotOf = new Map<Entry, boolean>()
  const mark = (entries: ReadonlyArray<Entry>): void => {
    const slot = siblingsWithIcon(entries)
    for (const entry of entries) {
      slotOf.set(entry, slot)
      mark(entry.children)
    }
  }
  mark(model.entries)
  type Named = Readonly<{ entry: Entry; depth: number; of: ReadonlyArray<string | number>; x: number; labelX: number; words: Words }>
  const named: Array<Named> = rows.map((row) => {
    const x = row.depth * step
    const labelX = x + (slotOf.get(row.entry) === true ? iconSize + ICON_GAP : 0)
    const words = Label.layout(Parts.plain(row.entry.name), { size, measure, align: "start", weight: row.entry.kind === "directory" ? 600 : undefined, maxWidth: Math.max(40, room - labelX - 2 * OVERHANG) })
    return { ...row, x, labelX, words }
  })
  const labelRight = Math.max(0, ...named.map((row) => row.labelX + row.words.width))
  const descX = labelRight + DESC_GAP
  const descs = named.map((row) =>
    row.entry.description === undefined ? undefined : Label.layout(Parts.plain(row.entry.description).map((run) => ({ ...run, italic: true })), { size, measure, align: "start", maxWidth: Math.max(40, room - descX) })
  )
  type Laid = Named & Readonly<{ top: number; height: number; cy: number }>
  const laid: Array<Laid> = []
  let y = 0
  named.forEach((row, index) => {
    const height = Math.max(rowHeight, row.words.height + 2 * PAD_Y, (descs[index]?.height ?? 0) + 2 * PAD_Y)
    laid.push({ ...row, top: y, height, cy: y + height / 2 })
    y += height
  })
  let width = labelRight
  descs.forEach((desc) => {
    if (desc !== undefined) width = Math.max(width, descX + desc.width)
  })
  width = Math.max(width, title?.words.width ?? 0)
  const highlighted = (entry: Entry): boolean => (entry.class ?? "").split(/\s+/).includes("highlight")
  const inset = Frame.PAD + (laid.some((row) => highlighted(row.entry)) ? OVERHANG : 0)
  const top = Frame.PAD + titleH
  const marks: Array<Mark> = []
  marks.push(...Frame.marks(title, Math.ceil(width + 2 * inset)))
  const rowOf = new Map<Entry, Laid>(laid.map((row) => [row.entry, row]))
  const names = namesOf(model)
  const nameOf = (of: ReadonlyArray<string | number>): string => names.get(of.join(".")) ?? of.join(".")
  laid.forEach((row) => {
    const { entry } = row
    if (entry.children.length === 0) return
    const gx = inset + row.x + GUIDE_INSET
    const tick = Math.max(gx, inset + row.x + step - PAD_X)
    const lastChild = entry.children[entry.children.length - 1]
    const lastRow = lastChild === undefined ? undefined : rowOf.get(lastChild)
    if (lastRow === undefined) return
    const last = top + lastRow.cy
    const bend = Math.min(ELBOW, tick - gx)
    const segments: Array<Segment> = [["M", r(gx), r(top + row.top + row.height - 2)], ["L", r(gx), r(last - bend)]]
    if (bend > 0) {
      segments.push(["C", r(gx), r(last - bend / 2), r(gx + bend / 2), r(last), r(gx + bend), r(last)], ["L", r(tick), r(last)])
    }
    for (let index = 0; index < entry.children.length - 1 && tick > gx; index++) {
      const child = entry.children[index]
      const sibling = child === undefined ? undefined : rowOf.get(child)
      if (sibling !== undefined) segments.push(["M", r(gx), r(top + sibling.cy)], ["L", r(tick), r(top + sibling.cy)])
    }
    marks.push({ id: `guide:${nameOf(row.of)}`, role: "guide", of: [...row.of], shape: { type: "path", segments }, stroke: "line" })
  })
  laid.forEach((row, index) => {
    const { entry } = row
    const id = nameOf(row.of)
    const cy = top + row.cy
    if (highlighted(entry)) {
      const x = inset + row.x - OVERHANG
      marks.push({
        id: `row:${id}`,
        role: "highlight",
        of: [...row.of],
        shape: { type: "box", x: r(x), y: r(top + row.top + 1), width: r(inset + width + OVERHANG - x), height: r(row.height - 2), radius: 4 },
        fill: "accent",
        opacity: 0.14
      })
    }
    // The page's own icon by that name, as Pele draws one; the entry's glyph otherwise.
    const own = entry.icon === undefined ? undefined : Label.icon(entry.icon, options.icons, iconSize)
    if (entry.icon !== undefined && own !== undefined) {
      marks.push({ id: `icon:${id}`, role: "icon", of: [...row.of, "icon"], kind: entry.icon, shape: { type: "text", x: inset + row.x, y: cy - iconSize / 2, width: iconSize, height: iconSize }, fill: "muted", words: own, title: entry.icon })
    } else if (entry.icon !== undefined) {
      marks.push({
        id: `icon:${id}`,
        role: "icon",
        of: [...row.of, "icon"],
        kind: entry.icon,
        shape: { type: "path", segments: glyph(entry.kind, inset + row.x, cy - iconSize / 2, iconSize) },
        stroke: "muted",
        strokeWidth: 1.25,
        title: entry.icon
      })
    }
    marks.push(Text.mark(`name:${id}`, entry.kind === "directory" ? "directory" : "file", [...row.of, "name"], row.words, { x: inset + row.labelX, top: top + row.top + (row.height - row.words.height) / 2, kind: entry.class }))
    const desc = descs[index]
    if (desc !== undefined) marks.push(Text.mark(`note:${id}`, "description", [...row.of, "description"], desc, { x: inset + descX, top: top + row.top + (row.height - desc.height) / 2, ink: "muted" }))
  })
  const picture: Picture = {
    title: titleOf(model),
    width: Math.ceil(width + 2 * inset),
    height: Math.ceil(top + y + Frame.PAD),
    marks
  }
  return { ...picture, description: describe(model) }
}

/** The tree's title as words say it, or "Tree view" where it has none or only spaces. */
const titleOf = (model: Model): string => (model.title.trim() === "" ? "Tree view" : Entities.decode(model.title))

const describe = (model: Model): string => {
  const lines = [Prose.heading(titleOf(model)), ""]
  const rows = walk(model)
  if (rows.length === 0) return `${lines.join("\n")}A tree with no entries.\n`
  const dirs = rows.filter((row) => row.entry.kind === "directory").length
  lines.push(`A tree of ${rows.length - dirs} files and ${dirs} directories.`, "")
  for (const { entry, depth } of rows) {
    lines.push(`${"  ".repeat(depth)}- ${Entities.decode(entry.name)}${entry.kind === "directory" ? "/" : ""}${entry.description === undefined ? "" : `: ${Entities.decode(entry.description)}`}`)
  }
  return `${lines.join("\n")}\n`
}

/**
 * The tree view as a type: its name, and the functions over its model that title, check, draw and describe it.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const type: Type.Type<Model> = Type.make({
  name: "treeView",
  title: titleOf,
  check,
  draw,
  describe
})
