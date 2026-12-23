/**
 * Mermaid `sankey`: a flow a line as CSV, `source,target,value`, and how it is drawn in `config.sankey`.
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as K from "@effect-diagram/core/kit/MermaidForm"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as F from "@effect-diagram/grammar/Form"
import * as Array from "effect/Array"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as String from "effect/String"
import { Sankey } from "./index.ts"
import { ALIGNMENT, SHOW_VALUES } from "./model.ts"

/** A cell, quoted when it holds a comma, a quote or a line break. */
const cell = (u: unknown): string => {
  const s = globalThis.String(u)
  return /[",\r\n]/.test(s) ? `"${String.replace(s, /"/g, "\"\"")}"` : s
}

const flow: F.Statement = {
  line: { re: "(.*)" },
  coll: "links",
  read: ([raw = ""], cx) => {
    const cells = Result.getOrElse(R.csvRow(raw), () => [])
    const [source = "", target = "", amount = ""] = Array.map(cells, String.trim)
    const value = Number.parseFloat(amount)
    if (cells.length !== 3 || !Number.isFinite(value) || value < 0) {
      return cx.fail(`not a flow (source, target, a value of 0 or more): ${String.slice(raw, 0, 60)}`)
    }
    for (const name of [source, target]) {
      if (!Array.some(Array.fromIterable(cx.parts("nodes")), (n) => n["name"] === name)) cx.add("nodes", { name })
    }
    cx.add("links", { source, target, value })
  },
  part: ({ source, target, value }, { line }) => {
    line(`${cell(source)},${cell(target)},${R.written(Number(value))}`)
    return true
  }
}

/** A text before or after each value, which may be written as a number. */
const affix = (key: "prefix" | "suffix"): K.Setting => ({
  read: (m, v) =>
    typeof v !== "string" && typeof v !== "number" ? undefined : v === "" ? m : { ...m, [key]: globalThis.String(v) },
  write: (m) => m[key]
})

export const grammar: K.Form = /*#__PURE__*/ (() => ({
  keyword: "sankey",
  aliases: ["sankey-beta"],
  expects: "a flow, source,target,value",
  lines: K.lines,
  plain: true,
  statements: [flow],
  config: {
    section: "sankey",
    keys: {
      width: "width",
      height: "height",
      nodeWidth: "nodeWidth",
      nodePadding: "nodePadding",
      showValues: { field: "showValues", unless: SHOW_VALUES },
      nodeAlignment: { field: "alignment", unless: ALIGNMENT },
      prefix: affix("prefix"),
      suffix: affix("suffix"),
      labelStyle: {
        read: (m, v) => (v === "default" ? m : v === "outlined" ? { ...m, outlined: true } : undefined),
        write: (m) => (m["outlined"] === true ? "outlined" : undefined)
      },
      linkColor: {
        read: (m, v, report) => {
          if (typeof v !== "string") return undefined
          if (v === "gradient") report(K.lossy("linkColor gradient is drawn as source"))
          return v === "source" || v === "gradient" ? m : { ...m, linkColor: v }
        },
        write: (m) => m["linkColor"]
      },
      nodeColors: {
        read: (m, v, _, name) => {
          const nodes = F.partsOf(m, "nodes")
          if (typeof v !== "string" || !Array.some(nodes, (n) => n["name"] === name)) return undefined
          return { ...m, nodes: Array.map(nodes, (n) => (n["name"] === name ? { ...n, color: v } : n)) }
        },
        write: (m) => {
          const all = Array.filter(F.partsOf(m, "nodes"), (n) => n["color"] !== undefined)
          const colours = Array.map(all, (n) => [globalThis.String(n["name"]), n["color"]] as const)
          return all.length === 0 ? undefined : Record.fromEntries(colours)
        }
      }
    }
  }
}))()

export const mermaid = /*#__PURE__*/ Mermaid.make(Sankey, grammar)
