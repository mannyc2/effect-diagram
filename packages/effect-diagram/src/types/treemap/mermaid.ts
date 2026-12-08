/**
 * Treemap, part 4 of 4: the Mermaid grammar and codec. `treemap-beta` (or `treemap`), then a node a line indented
 * under its section, `classDef` rules, `title`/`accTitle`/`accDescr`, and `config.treemap` front matter.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/treemap/parser.ts, model.ts), Copyright (c) 2026 kepano, MIT
 * License; the licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import * as Grammar from "../../Grammar.ts"
import * as R from "../../internal/formats/mermaid/index.ts"
import * as Keys from "../../internal/model/keys.ts"
import type * as Look from "../../Look.ts"
import * as Mermaid from "../../Mermaid.ts"
import { Treemap } from "./index.ts"
import type { Treemap as Model } from "./model.ts"

type Node = { -readonly [K in keyof Model["nodes"][number]]: Model["nodes"][number][K] }
type State = R.TreeState<Node> & { readonly rules: Array<Look.Rule> }

const ROW = /^("[^"]*"|'[^']*')\s*(?:[:,]\s*([\d_.,]+))?\s*(?::::([A-Za-z_]\w*))?\s*(?:%%.*)?$/s
const DEF = /^classDef\s+([A-Za-z_]\w+)(?:\s+([^;\n]*))?;?\s*$/

/** A look rule as a `classDef` line, when it is one: on one class only, and its CSS reads back as the same style. */
const lineOf = (r: Look.Rule): string | undefined => {
  const c = r.when.class ?? ""
  const css = R.cssOf(r.set)?.replace(
    /,/g,
    (m, i: number, s: string) => (s.slice(0, i).split("(").length > s.slice(0, i).split(")").length ? "\\," : m)
  )
  const ok = Object.keys(r.when).length === 1 && /^[A-Za-z_]\w+$/.test(c) && css !== undefined
  return ok && Keys.same(R.styleOf(css), r.set) ? `classDef ${c} ${css};` : undefined
}

const line: Grammar.Pattern<State> = {
  pattern: "{s:Rest}",
  read: (s, v, cx) => {
    const t = String(v["s"] ?? "").trim()
    const meta = R.readMeta(s, t)
    if (meta !== undefined) return meta
    const def = DEF.exec(t)
    if (def !== null) {
      return void s.rules.push({ when: { class: def[1] ?? "" }, set: R.styleOf(def[2] ?? "", cx) })
    }
    const [, quoted, num, c] = ROW.exec(t) ?? []
    if (quoted === undefined) return cx.fail("expected a quoted node, a classDef or a title")
    const name = quoted.slice(1, -1)
    const [id, parent] = R.pushTree(s, cx.span.column - 1, name, num === undefined)
    const n: Node = { id }
    if (name !== id) n.name = name
    if (parent !== undefined) n.parent = parent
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
  lines: (text) => R.joinLines(text, (t) => /^\s*accDescr\s*\{/.test(t) && !t.includes("}")),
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
      nodeWidth: /*#__PURE__*/ R.num("width", { min: 1, max: 400, scale: 10, round: "round" }),
      nodeHeight: /*#__PURE__*/ R.num("height", { min: 1, max: 400, scale: 10, round: "round" })
    },
    write: (m) => R.plainFront(m, { look: R.carry(m.look, lineOf).look })
  },
  write: (m, w, report) =>
    w.block("treemap-beta", () => {
      R.writeTree(m.nodes, (n, kids, hasKids, next) => {
        const lossy = (what: string) => R.lossy({ report }, `${n.id}${what}`, `/nodes/${n.id}`)
        const name = n.name ?? n.id
        const said = /\n/.test(name) || (name.includes("\"") && name.includes("'")) ? name.replace(/["\n]/g, " ") : name
        if (said !== name) lossy(`'s name is written as ${said}`)
        R.checkId(next(said), n.id, "nodes", report)
        const value = n.value === undefined || hasKids ? "" : `: ${R.written(n.value)}`
        if (n.value !== undefined && (hasKids || Number(value.slice(2)) !== n.value)) lossy("'s value is not kept")
        const c = n.class !== undefined && /^[A-Za-z_]\w*$/.test(n.class) ? `:::${n.class}` : ""
        if (n.class !== undefined && c === "") lossy(`'s class ${n.class} is not kept: Mermaid takes one class name`)
        const row = `${said.includes("\"") ? `'${said}'` : `"${said}"`}${value}${c}`
        if (hasKids) w.block(row, kids)
        else w.line(row)
      })
      for (const s of R.carry(m.look, lineOf).lines) w.line(s)
    })
})

export const mermaid = /*#__PURE__*/ Mermaid.make(Treemap, grammar)
