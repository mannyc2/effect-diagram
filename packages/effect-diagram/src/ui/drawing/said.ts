/**
 * A scene's description as HTML for a screen reader, hidden from sight: Markdown's blocks as its view writes them,
 * with no parser, so a page with a drawing carries none.
 */
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { safeText } from "../../internal/scene/svg.ts"
import type * as Scene from "../../Scene.ts"

export const HIDDEN = "position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap"

/** A table row's cells: split at the pipes no backslash escapes, the outer pipes dropped. */
const cellsOf = (line: string): ReadonlyArray<string> =>
  line.replace(/^\|/, "").replace(/(?<!\\)\|$/, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"))

/** A delimiter row's alignment per column, when the line is one for `n` columns. */
const alignsOf = (line: string | undefined, n: number) => {
  const cells = line?.includes("-") === true ? cellsOf(line) : []
  return cells.length === n && cells.every((c) => /^:?-+:?$/.test(c))
    ? cells.map((c) => (c.endsWith(":") ? (c[0] === ":" ? "center" : "right") : c[0] === ":" ? "left" : undefined))
    : undefined
}

const BLOCK = /^(#{1,6}([ \t]|$)|[-*+][ \t]|\d{1,9}[.)][ \t])/
/** A list item: its indent, its bullet or number and delimiter, the spaces after, its text. */
const ITEM = /^( *)(?:([-*+])|(\d{1,9})([.)]))( {1,4}|[ \t]+)(.*)$/

/**
 * Markdown's blocks as its view writes them, the words as they are: paragraphs, headings from h3, lists (nested by
 * indent, each item's lines those indented to its text or lazily continuing it) and tables.
 */
const blocks = <Msg>(h: Html.H<Msg>, raw: ReadonlyArray<string>): Array<View.Content<Msg>> => {
  const lines = raw.map((l) => l.trim())
  const indent = (j: number) => raw[j]?.search(/\S/) ?? -1
  const out: Array<View.Content<Msg>> = []
  let text: Array<string> = []
  const flush = () => {
    if (text.length > 0) out.push(h.p.children(text.join("\n")))
    text = []
  }
  const readList = (start: number, first: RegExpExecArray): number => {
    const mark = first[2] ?? first[4]
    const items: Array<Array<string>> = []
    let col = 0
    // The next item: one with the same mark, not inside the last item's text.
    const sibling = (j: number) => {
      const it = ITEM.exec(raw[j] ?? "")
      return it !== null && (it[2] ?? it[4]) === mark && (items.length === 0 || indent(j) < col) ? it : undefined
    }
    let i = start
    for (; i < lines.length; i++) {
      const it = sibling(i)
      if (it !== undefined) {
        col = it[0].length - (it[6] ?? "").length
        items.push([it[6] ?? ""])
      } else if (lines[i] === "") {
        // A blank line ends the list, unless more of the item or its next item follows.
        const next = lines.findIndex((l, j) => j > i && l !== "")
        if (next < 0 || (sibling(next) === undefined && indent(next) < col)) break
        items.at(-1)?.push("")
      } else if (indent(i) >= col) items.at(-1)?.push((raw[i] ?? "").slice(col))
      else if (lines[i - 1] !== "" && !BLOCK.test(lines[i] ?? "")) items.at(-1)?.push(lines[i] ?? "")
      else break
    }
    const lis = items.map((xs) => h.li.children(blocks(h, xs)))
    out.push(
      first[3] === undefined ? h.ul.children(lis) : h.ol.attr("start", String(Number(first[3]))).children(lis)
    )
    return i - 1
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? ""
    const heading = /^(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?$/.exec(line)
    const item = ITEM.exec(raw[i] ?? "")
    const head = line.includes("|") ? cellsOf(line) : []
    const aligns = head.length === 0 ? undefined : alignsOf(lines[i + 1], head.length)
    if (line === "") flush()
    else if (heading !== null) {
      flush()
      out.push(h.el(`h${Math.min(6, (heading[1] ?? "").length + 2)}`).children(heading[2] ?? ""))
    } else if (item !== null && (text.length === 0 || item[3] === undefined || Number(item[3]) === 1)) {
      flush()
      i = readList(i, item)
    } else if (aligns !== undefined) {
      flush()
      const row = (cells: ReadonlyArray<string>, th: boolean) =>
        h.tr.children(cells.map((c, j) => (th ? h.th : h.td).style({ textAlign: aligns[j] }).children(c)))
      const body = []
      for (i += 2; i < lines.length && lines[i] !== "" && !BLOCK.test(lines[i] ?? ""); i++) {
        body.push(row(cellsOf(lines[i] ?? ""), false))
      }
      out.push(h.table.children(h.thead.children(row(head, true)), h.tbody.children(body)))
      i--
    } else text.push(line)
  }
  flush()
  return out
}

/**
 * The description as HTML for a screen reader (feature 52), as Markdown writes it (`blocks`): no parser, so a page
 * with a drawing carries none. Hidden from sight.
 * @stability experimental
 */
export const said = <Msg>(h: Html.H<Msg>, scene: Scene.Scene) =>
  scene.description === ""
    ? undefined
    : h.div.attrs({ class: "ed-said", style: HIDDEN }).children(blocks(h, safeText(scene.description).split("\n")))
