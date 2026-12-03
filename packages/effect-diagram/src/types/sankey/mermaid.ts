/**
 * Sankey, part 4 of 4: the Mermaid grammar and codec. `sankey` or `sankey-beta`, then a CSV row per flow (`source,
 * target, value`; a field in double quotes may hold commas, line breaks and `""` for a quote; names are trimmed, and a
 * value's leading number is read, as Mermaid's `parseFloat` does). The nodes are named in the order the rows first use
 * them. Front matter's `config.sankey` gives the sizes (`width`, `height`, `nodeWidth`, `nodePadding`), `showValues`,
 * `prefix`, `suffix`, `labelStyle: outlined`, `nodeAlignment`, `linkColor` and `nodeColors` (on the nodes); a title
 * is front matter's, as Mermaid's sankey has no title line. A `gradient` link colour is drawn as `source`, and said.
 *
 * What Mermaid cannot read back is written with an `unsupported` error: a node no flow names, nodes in an order other
 * than the rows' first use, and a name that is empty or has spaces at its ends.
 *
 * @since 1.0.0
 */
import * as Grammar from "../../Grammar.ts"
import * as Text from "../../internal/chartText.ts"
import * as Mermaid from "../../Mermaid.ts"
import { Sankey as SankeyType } from "./index.ts"
import type { Sankey } from "./model.ts"

type P = Grammar.Pattern<Sankey>

/** A CSV row's fields: quoted fields keep commas and line breaks, and `""` is a quote. */
const fields = (row: string): Array<string> => {
  const out: Array<string> = []
  let [cell, quoted, was] = ["", false, false]
  for (let i = 0; i < row.length; i++) {
    const c = row[i] ?? ""
    if (quoted && c === "\"" && row[i + 1] === "\"") [cell, i] = [cell + "\"", i + 1]
    else if (c === "\"") [quoted, was] = [!quoted, true]
    else if (c === "," && !quoted) [out[out.length], cell, was] = [was ? cell : cell.trim(), "", false]
    else cell += c
  }
  if (quoted) throw new Error(`a quote is not closed: ${row.slice(0, 60)}`)
  out.push(was ? cell : cell.trim())
  return out
}

const field = (name: string, report: Grammar.Report) => {
  if (name === "" || name.trim() !== name) {
    report({
      code: "unsupported",
      severity: "error",
      at: "",
      message: `Mermaid's sankey trims the name ${Text.quote(name)}`
    })
  }
  return /[",\r\n]/.test(name) ? `"${name.replace(/"/g, "\"\"")}"` : name
}

const header: P = {
  pattern: "{kw:Word}",
  slots: { kw: { _tag: "Word", of: ["sankey-beta", "sankey"] } },
  read: (m) => m,
  print: () => [{ kw: "sankey" }]
}

const row: P = {
  pattern: "{rest:Rest}",
  slots: {},
  read: (m, v) => {
    const f = fields(String(v["rest"]))
    const [source = "", target = "", cell = ""] = f.map((s) => s.trim())
    const value = Number.parseFloat(cell)
    if (f.length !== 3 || !Number.isFinite(value) || value < 0) {
      throw new Error(`not a flow (source, target, a value of 0 or more): ${String(v["rest"]).slice(0, 60)}`)
    }
    const known = new Set(m.nodes.map((n) => n.name))
    const added = [source, ...(target === source ? [] : [target])].filter((n) => !known.has(n)).map((name) => ({
      name
    }))
    return { ...m, nodes: [...m.nodes, ...added], links: [...m.links, { source, target, value }] }
  },
  print: (m, report) => {
    const first: Array<string> = []
    for (const l of m.links) for (const n of [l.source, l.target]) if (!first.includes(n)) first.push(n)
    if (first.join("\n") !== m.nodes.map((n) => n.name).join("\n")) {
      const message = "Mermaid's sankey names nodes by their first flow, and orders them so"
      report({ code: "unsupported", severity: "error", at: "/nodes", message })
    }
    return m.links.map((l) => ({
      rest: `${field(l.source, report)},${field(l.target, report)},${Text.written(l.value)}`
    }))
  }
}

const SIZES = ["width", "height", "nodeWidth", "nodePadding"] as const

/** The sankey grammar. */
export const grammar: Grammar.Grammar<Sankey> = /*#__PURE__*/ Grammar.make<Sankey>({
  keyword: "sankey",
  aliases: ["sankey-beta"],
  empty: () => ({ nodes: [], links: [] }),
  patterns: [header, row],
  readFront: (m, path, value, report) => {
    const key = path.startsWith("config.sankey.") ? path.slice(14) : ""
    const size = SIZES.find((s) => s === key)
    if (size !== undefined) {
      return typeof value === "number" && value >= (size === "nodePadding" ? 0 : 1)
        ? { ...m, [size]: value }
        : undefined
    }
    if (key === "showValues" && typeof value === "boolean") return value ? m : { ...m, showValues: false }
    if ((key === "prefix" || key === "suffix") && (typeof value === "string" || typeof value === "number")) {
      return String(value) === "" ? m : { ...m, [key]: String(value) }
    }
    if (key === "labelStyle" && (value === "outlined" || value === "default")) {
      return value === "default"
        ? m
        : { ...m, outlined: true }
    }
    if (
      key === "nodeAlignment" && (value === "left" || value === "right" || value === "center" || value === "justify")
    ) {
      return value === "justify" ? m : { ...m, alignment: value }
    }
    if (key === "linkColor" && typeof value === "string") {
      if (value === "gradient") {
        report({ code: "lossy", severity: "info", at: "", message: "linkColor gradient is drawn as source" })
      }
      return value === "source" || value === "gradient" ? m : { ...m, linkColor: value }
    }
    const name = key.startsWith("nodeColors.") ? key.slice(11) : undefined
    if (name === undefined || typeof value !== "string" || !m.nodes.some((n) => n.name === name)) return undefined
    return { ...m, nodes: m.nodes.map((n) => (n.name === name ? { ...n, color: value } : n)) }
  },
  writeFront: (m) => {
    const colours = m.nodes.flatMap((n) => (n.color === undefined ? [] : [[n.name, n.color] as const]))
    return {
      ...(m.title === undefined ? {} : { title: m.title }),
      ...(m.description === undefined ? {} : { description: m.description }),
      ...Text.front(m, "sankey", {
        width: m.width,
        height: m.height,
        nodeWidth: m.nodeWidth,
        nodePadding: m.nodePadding,
        showValues: m.showValues,
        prefix: m.prefix,
        suffix: m.suffix,
        labelStyle: m.outlined === true ? "outlined" : undefined,
        nodeAlignment: m.alignment,
        linkColor: m.linkColor,
        nodeColors: colours.length === 0 ? undefined : Object.fromEntries(colours)
      })
    }
  }
})

/** `sankey` text in and out. */
export const mermaid: Mermaid.Codec<Sankey> = /*#__PURE__*/ Mermaid.make(SankeyType, grammar)
