/**
 * Sankey, part 4 of 4: the Mermaid grammar and codec. `sankey` or `sankey-beta`, then RFC 4180 CSV rows
 * (`source, target, value`) and `config.sankey` front matter.
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as M from "@effect-diagram/core/kit/Model"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Grammar from "@effect-diagram/grammar/Grammar"
import * as Array from "effect/Array"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as String from "effect/String"
import { Sankey as SankeyType } from "./index.ts"
import { ALIGNMENT, type Sankey, SHOW_VALUES } from "./model.ts"

const field = (name: string, report: Grammar.Report) => {
  if (name === "" || String.trim(name) !== name) {
    R.unsupported(report, `Mermaid's sankey trims the name ${R.chartQuote(name)}`)
  }
  return /[",\r\n]/.test(name) ? `"${String.replace(name, /"/g, "\"\"")}"` : name
}

const row: Grammar.Pattern<Sankey> = {
  pattern: "{rest:Rest}",
  read: (m, v, cx) => {
    const raw = globalThis.String(v["rest"])
    const parsed = R.csvRow(raw)
    if (Result.isFailure(parsed)) return cx.fail(parsed.failure)
    const f = parsed.success
    const [source = "", target = "", cell = ""] = Array.map(f, (s) => String.trim(s))
    const value = Number.parseFloat(cell)
    if (f.length !== 3 || !Number.isFinite(value) || value < 0) {
      return cx.fail(`not a flow (source, target, a value of 0 or more): ${String.slice(raw, 0, 60)}`)
    }
    const known = new Set(Array.map(m.nodes, (n) => n.name))
    const added = Array.map(
      Array.filter([source, ...(target === source ? [] : [target])], (n) => !known.has(n)),
      (name) => ({
        name
      })
    )
    return { ...m, nodes: [...m.nodes, ...added], links: [...m.links, { source, target, value }] }
  }
}

const affix = (key: "prefix" | "suffix"): Grammar.FrontField<Sankey> => ({
  read: (m, v) =>
    typeof v === "string" || typeof v === "number"
      ? (globalThis.String(v) === "" ? m : { ...m, [key]: globalThis.String(v) })
      : undefined,
  write: (m) => m[key]
})

/** The sankey grammar. */
export const grammar: Grammar.Grammar<Sankey> = /*#__PURE__*/ Grammar.make<Sankey>({
  keyword: "sankey",
  aliases: ["sankey-beta"],
  empty: () => ({ nodes: [], links: [] }),
  header: /*#__PURE__*/ R.header("sankey-beta", "sankey"),
  patterns: [row],
  front: {
    section: "sankey",
    fields: {
      width: /*#__PURE__*/ R.num("width", /*#__PURE__*/ M.bounds(SankeyType, "width")),
      height: /*#__PURE__*/ R.num("height", /*#__PURE__*/ M.bounds(SankeyType, "height")),
      nodeWidth: /*#__PURE__*/ R.num("nodeWidth", /*#__PURE__*/ M.bounds(SankeyType, "nodeWidth")),
      nodePadding: /*#__PURE__*/ R.num("nodePadding", /*#__PURE__*/ M.bounds(SankeyType, "nodePadding")),
      showValues: /*#__PURE__*/ R.bool("showValues", SHOW_VALUES),
      prefix: /*#__PURE__*/ affix("prefix"),
      suffix: /*#__PURE__*/ affix("suffix"),
      labelStyle: {
        read: (m, v) => (v === "default" ? m : v === "outlined" ? { ...m, outlined: true } : undefined),
        write: (m) => (m.outlined === true ? "outlined" : undefined)
      },
      nodeAlignment: /*#__PURE__*/ R.oneOf("alignment", ["left", "right", "center"] as const, ALIGNMENT),
      linkColor: {
        read: (m, v, report) => {
          if (typeof v !== "string") return undefined
          if (v === "gradient") R.lossy({ report }, "linkColor gradient is drawn as source")
          return v === "source" || v === "gradient" ? m : { ...m, linkColor: v }
        },
        write: (m) => m.linkColor
      }
    },
    read: (m, path, value) => {
      if (!String.startsWith(path, "config.sankey.nodeColors.") || typeof value !== "string") return undefined
      const name = String.slice(path, 25)
      if (!Array.some(m.nodes, (n) => n.name === name)) return undefined
      return { ...m, nodes: Array.map(m.nodes, (n) => (n.name === name ? { ...n, color: value } : n)) }
    },
    write: (m) => {
      const colours = Array.flatMap(m.nodes, (n) => (n.color === undefined ? [] : [[n.name, n.color] as const]))
      return R.plainFront(
        m,
        colours.length === 0 ? undefined : { config: { sankey: { nodeColors: Record.fromEntries(colours) } } }
      )
    }
  },
  write: (m, w, report) => {
    w.line("sankey")
    const first: Array<string> = []
    for (const l of m.links) for (const n of [l.source, l.target]) if (!first.includes(n)) first.push(n)
    if (Array.join(first, "\n") !== Array.join(Array.map(m.nodes, (n) => n.name), "\n")) {
      R.unsupported(report, "Mermaid's sankey names nodes by their first flow, and orders them so", "/nodes")
    }
    for (const l of m.links) w.line(`${field(l.source, report)},${field(l.target, report)},${R.written(l.value)}`)
  }
})

/** `sankey` text in and out. */
export const mermaid: Mermaid.Codec<Sankey> = /*#__PURE__*/ Mermaid.make(SankeyType, grammar)
