/**
 * Treemap, part 4 of 4: the Mermaid grammar and codec. `treemap-beta` (or `treemap`), then a node a line indented
 * under its section, `classDef` rules, `title`/`accTitle`/`accDescr`, and `config.treemap` front matter.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/treemap/parser.ts, model.ts), Copyright (c) 2026 kepano, MIT
 * License; the licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as M from "@effect-diagram/core/kit/Model"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Patch from "@effect-diagram/doc/Patch"
import * as Grammar from "@effect-diagram/grammar/Grammar"
import type * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import * as String from "effect/String"
import * as Struct from "effect/Struct"
import { Treemap } from "./index.ts"
import type { Treemap as Model } from "./model.ts"

type Node = { -readonly [K in keyof Model["nodes"][number]]: Model["nodes"][number][K] }
type State = R.TreeState<Node> & { readonly rules: Array<Look.Rule> }

const ROW = /^("[^"]*"|'[^']*')\s*(?:[:,]\s*([\d_.,]+))?\s*(?::::([A-Za-z_]\w*))?\s*(?:%%.*)?$/s
const DEF = /^classDef\s+([A-Za-z_]\w+)(?:\s+([^;\n]*))?;?\s*$/

/** Each comma inside parentheses escaped (`\,`), so a `classDef` reads it as part of its value, not between two. */
const commasEscaped = (css: string): string => {
  let depth = 0
  return Array.join(
    Array.map(String.split(css, ","), (piece, i) => {
      const comma = i === 0 ? "" : depth > 0 ? "\\," : ","
      depth += String.split(piece, "(").length - String.split(piece, ")").length
      return comma + piece
    }),
    ""
  )
}

/** A look rule as a `classDef` line, when it is one: on one class only, and its CSS reads back as the same style. */
const lineOf = (r: Look.Rule): string | undefined => {
  const c = r.when.class ?? ""
  const set = R.cssOf(r.set)
  const css = set === undefined ? undefined : commasEscaped(set)
  const ok = Struct.keys(r.when).length === 1 && /^[A-Za-z_]\w+$/.test(c) && css !== undefined
  return ok && Patch.same(R.styleOf(css), r.set) ? `classDef ${c} ${css};` : undefined
}

const line: Grammar.Pattern<State> = {
  pattern: "{s:Rest}",
  read: (s, v, cx) => {
    const t = String.trim(globalThis.String(v["s"] ?? ""))
    const meta = R.readMeta(s, t)
    if (meta !== undefined) return meta
    const def = DEF.exec(t)
    if (def !== null) {
      return void s.rules.push({ when: { class: def[1] ?? "" }, set: R.styleOf(def[2] ?? "", cx) })
    }
    const [, quoted, num, c] = ROW.exec(t) ?? []
    if (quoted === undefined) return cx.fail("expected a quoted node, a classDef or a title")
    const name = String.slice(quoted, 1, -1)
    const [id, parent] = R.pushTree(s, cx.span.column - 1, name, num === undefined)
    const n: Node = { id }
    if (name !== id) n.name = name
    if (parent !== undefined) n.parent = parent
    // pattern-exception: PAT-04 — a row's value without its commas, for every row read (bench: treemap parse 1.012 with this regex replace through effect/String, 1.006 native)
    // oxlint-disable-next-line effecttsgo/prefer-effect-string
    if (num !== undefined) n.value = Number.parseFloat(num.replace(/,/g, ""))
    if (!Number.isFinite(n.value ?? 0)) return cx.fail(`${num} is not a number`)
    if (c !== undefined) n.class = c
    cx.track("nodes", s.items.push(n) - 1)
  }
}

/** The treemap grammar: the header, then a node a line indented under its section, then the classes. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model, State>({
  keyword: "treemap-beta",
  aliases: ["treemap"],
  init: () => ({ ...R.initTree<Node>(), rules: [] }),
  header: /*#__PURE__*/ R.header("treemap-beta", "treemap"),
  patterns: [line],
  lines: R.descrLines,
  finish: (s) => ({
    ...R.plainFront(s),
    ...(s.rules.length > 0 ? { look: { rules: s.rules } } : {}),
    nodes: s.items
  }),
  front: {
    section: "treemap",
    fields: {
      valueFormat: /*#__PURE__*/ R.str("valueFormat"),
      showValues: /*#__PURE__*/ R.bool("showValues"),
      nodeWidth: /*#__PURE__*/ R.num("width", /*#__PURE__*/ M.bounds(Treemap, "width", { scale: 10, round: "round" })),
      nodeHeight: /*#__PURE__*/ R.num(
        "height",
        /*#__PURE__*/ M.bounds(Treemap, "height", { scale: 10, round: "round" })
      )
    },
    write: (m) => R.plainFront(m, { look: R.carry(m.look, lineOf).look })
  },
  write: (m, w, report) =>
    w.block("treemap-beta", () => {
      R.writeTree(m.nodes, (n, kids, hasKids, next) => {
        const lossy = (what: string) => R.lossy({ report }, `${n.id}${what}`, `/nodes/${n.id}`)
        const name = n.name ?? n.id
        const said = /\n/.test(name) || (String.includes(name, "\"") && String.includes(name, "'"))
          ? String.replace(name, /["\n]/g, " ")
          : name
        if (said !== name) lossy(`'s name is written as ${said}`)
        R.checkId(next(said), n.id, "nodes", report)
        const value = n.value === undefined || hasKids ? "" : `: ${R.written(n.value)}`
        if (n.value !== undefined && (hasKids || Number(String.slice(value, 2)) !== n.value)) {
          lossy("'s value is not kept")
        }
        const c = n.class !== undefined && /^[A-Za-z_]\w*$/.test(n.class) ? `:::${n.class}` : ""
        if (n.class !== undefined && c === "") lossy(`'s class ${n.class} is not kept: Mermaid takes one class name`)
        const row = `${String.includes(said, "\"") ? `'${said}'` : `"${said}"`}${value}${c}`
        if (hasKids) w.block(row, kids)
        else w.line(row)
      })
      for (const s of R.carry(m.look, lineOf).lines) w.line(s)
    })
})

export const mermaid = /*#__PURE__*/ Mermaid.make(Treemap, grammar)
