/**
 * A scene's description as HTML for a screen reader, hidden from sight: Markdown's blocks as its view writes them,
 * with no parser, so a page with a drawing carries none.
 */
import * as Svg from "@effect-diagram/render/Svg"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as String from "effect/String"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"

export const HIDDEN = "position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap"

/** A table row's cells: split at the pipes no backslash escapes, the outer pipes dropped. */
const cellsOf = (line: string): ReadonlyArray<string> =>
  Array.map(
    String.split(String.replace(String.replace(line, /^\|/, ""), /(?<!\\)\|$/, ""), /(?<!\\)\|/),
    (c) => String.replace(String.trim(c), /\\\|/g, "|")
  )

/** A delimiter row's alignment per column, when the line is one for `n` columns. */
const alignsOf = (line: string | undefined, n: number) => {
  const cells = line !== undefined && String.includes(line, "-") ? cellsOf(line) : []
  return cells.length === n && Array.every(cells, (c) => /^:?-+:?$/.test(c))
    ? Array.map(
      cells,
      (c) => (String.endsWith(c, ":") ? (c[0] === ":" ? "center" : "right") : c[0] === ":" ? "left" : undefined)
    )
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
  const lines = Array.map(raw, (l) => String.trim(l))
  /** Whether line `j` starts at or past column `col`: a blank line starts nowhere. */
  const reaches = (j: number, col: number) =>
    Option.exists(Option.flatMap(Array.get(raw, j), (l) => String.search(l, /\S/)), (n) => n >= col)
  const out: Array<View.Content<Msg>> = []
  let text: Array<string> = []
  const flush = () => {
    if (text.length > 0) out.push(h.p.children(Array.join(text, "\n")))
    text = []
  }
  const readList = (start: number, first: RegExpExecArray): number => {
    const mark = first[2] ?? first[4]
    const items: Array<Array<string>> = []
    let col = 0
    // The next item: one with the same mark, not inside the last item's text.
    const sibling = (j: number) => {
      const it = ITEM.exec(raw[j] ?? "")
      return it !== null && (it[2] ?? it[4]) === mark && (items.length === 0 || !reaches(j, col)) ? it : undefined
    }
    let i = start
    for (; i < lines.length; i++) {
      const it = sibling(i)
      if (it !== undefined) {
        col = it[0].length - (it[6] ?? "").length
        items.push([it[6] ?? ""])
      } else if (lines[i] === "") {
        // A blank line ends the list, unless more of the item or its next item follows.
        const next = Array.findFirstIndex(lines, (l, j) => j > i && l !== "")
        if (Option.isNone(next) || (sibling(next.value) === undefined && !reaches(next.value, col))) break
        items.at(-1)?.push("")
      } else if (reaches(i, col)) items.at(-1)?.push(String.slice(raw[i] ?? "", col))
      else if (lines[i - 1] !== "" && !BLOCK.test(lines[i] ?? "")) items.at(-1)?.push(lines[i] ?? "")
      else break
    }
    const lis = Array.map(items, (xs) => h.li.children(blocks(h, xs)))
    out.push(
      first[3] === undefined
        ? h.ul.children(lis)
        : h.ol.attr("start", globalThis.String(Number(first[3]))).children(lis)
    )
    return i - 1
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? ""
    const heading = /^(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?$/.exec(line)
    const item = ITEM.exec(raw[i] ?? "")
    const head = String.includes(line, "|") ? cellsOf(line) : []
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
        h.tr.children(
          Array.map(aligns, (textAlign, j) => (th ? h.th : h.td).style({ textAlign }).children(cells[j] ?? ""))
        )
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
    : h.div.attrs({ class: "ed-said", style: HIDDEN }).children(
      blocks(h, String.split(Svg.safeText(scene.description), "\n"))
    )
