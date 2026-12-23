/**
 * Mermaid `treeView-beta`: an entry a line, indented under its directory or drawn with `├──`, as `tree` prints them.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/treeview/parser.ts, boxDrawing.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import * as K from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as F from "@effect-diagram/grammar/Grammar"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { TreeView } from "./index.ts"
import type { TreeView as Model } from "./model.ts"

const forms = /*#__PURE__*/ F.of(TreeView)
const MARK = ":::\\s*[A-Za-z_][\\w-]*|icon\\([\\w-]*(?::[\\w-]+)?\\)|##.*"
const QUOTE = /^["']|^icon\(|^:::|^##|^(?:title\s|acc(?:Title|Descr)\s*:)|\s(?::::|icon\(|##)|^\s|\s$|^$/
const BRANCH = /[└┗├┣]/

/** Box drawing (`├── name`) as the indent it stands for, four spaces a level, as Mermaid rewrites it. */
const lines = (text: string): ReadonlyArray<F.Line> => {
  const raw = String.split(text, /\r?\n/)
  const boxed = Array.some(raw, (t) => BRANCH.test(t))
  const flat = boxed ? Array.map(raw, String.replace(/\t/g, "    ")) : raw
  // The indent of the first branch drawn: a level's width.
  const unit = Option.getOrElse(
    Array.findFirst(Array.map(flat, (t) => BRANCH.exec(t)?.index ?? 0), Number.isGreaterThan(0)),
    () => 4
  )
  return Array.map(flat, (t, i) => {
    const at = boxed ? BRANCH.exec(t)?.index : undefined
    const text = at !== undefined
      ? String.repeat(" ", 4 * Math.round(at / unit) + 4) + String.replace(String.slice(t, at + 1), /^[─━]*\s*/, "")
      : boxed && /^[\s─━│┃]+$/.test(t)
      ? ""
      : t
    return { line: i + 1, text, endLine: i + 1 }
  })
}

/** A name, with a slash after a directory's, then a class, an icon and a note, in any order. */
const entry: F.Piece<Model["entries"][number]> = {
  re: `(?:("[^"]*"|'[^']*')|(.+?))((?:\\s+(?:${MARK}))*)`,
  read: (to, [quoted, bare = "", marks = ""], cx) => {
    const said = quoted === undefined ? String.trim(bare) : String.slice(quoted, 1, -1)
    const name = String.replace(said, /\/$/, "")
    NAME.read(to, [name], cx)
    if (name !== said) to["kind"] = "directory"
    for (const [, c, icon, note] of String.matchAll(marks, /:::\s*([A-Za-z_][\w-]*)|icon\(([^)]*)\)|##(.*)/g)) {
      if (c !== undefined) to["class"] = c
      else if (icon !== undefined) to["icon"] = icon === "none" || icon === "" ? undefined : icon
      else to["note"] = String.trim(note ?? "") || to["note"]
    }
  },
  write: (e, out) => {
    const name = `${NAME.write(e, out)}${e["kind"] === "directory" ? "/" : ""}`
    const said = !QUOTE.test(name) ? name : String.includes(name, "\"") ? `'${name}'` : `"${name}"`
    const mark = (field: string, text: (s: string) => string) => (e[field] === undefined ? "" : text(F.str(e[field])))
    return `${said}${mark("class", (c) => ` :::${c}`)}${mark("icon", (i) => ` icon(${i})`)}${
      mark("note", (n) => ` ## ${n}`)
    }`
  }
}
const NAME = /*#__PURE__*/ K.words("name", { re: "", read: globalThis.String, write: globalThis.String })
const meta = /*#__PURE__*/ K.meta("front")

export const grammar: K.Form = /*#__PURE__*/ (() => ({
  keyword: "treeView-beta",
  plain: true,
  expects: "a file or a directory, as its name",
  lines,
  whole: /^/,
  takes: { "entries.icon": /^[\w:-]*$/ },
  statements: [
    // After the first entry, a line that starts with `title` is one more.
    F.unwritten({
      ...meta,
      read: (got, cx) => Array.isReadonlyArrayEmpty(cx.parts("entries")) ? meta.read(got, cx) : false
    }),
    forms.group("entries", entry, { tree: true })
  ]
}))()

export const mermaid = /*#__PURE__*/ Mermaid.make(TreeView, grammar)
