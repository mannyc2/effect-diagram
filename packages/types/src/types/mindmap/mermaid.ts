/**
 * Mind map, part 4 of 4: the Mermaid grammar and codec. `mindmap`, then an idea a line indented under its parent,
 * optional `::icon(name)` / `:::classes`, and `config.mindmap.maxNodeWidth`.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/mindmap/parser.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Grammar from "@effect-diagram/grammar/Grammar"
import * as String from "effect/String"
import { Mindmap } from "./index.ts"
import type { Mindmap as Model } from "./model.ts"

type Node = { -readonly [K in keyof Model["nodes"][number]]: Model["nodes"][number][K] }
type State = R.TreeState<Node>
type Shape = NonNullable<Node["shape"]>

const NODE =
  /^([^([){}]*)(\(\(|\)\)|\{\{|\(-|-\)|[[()])(?:"`([^`"]*)`"|"([^"]*)"|([^)\](}"][^)\](}]*))(\)\)|\(\(|\(-|\}\}|-\)|[\])(])$/su
// dprint-ignore: tables
const OPENS: Readonly<Record<string, Shape>> = { "[": "square", "((": "circle", ")": "cloud", "))": "bang", "{{": "hexagon" }
// dprint-ignore: tables
const BRACKETS: Readonly<Record<Shape, readonly [string, string]>> = {
  rounded: ["(", ")"], square: ["[", "]"], circle: ["((", "))"], cloud: [")", "("], bang: ["))", "(("], hexagon: ["{{", "}}"]
}
const BARE = /^(?!:::|%%|mindmap$)[^\s([){}"](?:[^([){}"\n]*[^\s([){}"])?$/i
const PLAIN = /^[^)\](}"\n]+$/

const decoration = (field: "icon" | "class"): Grammar.Pattern<State> => ({
  pattern: field === "icon" ? "::icon({v:Rest})" : ":::{v:Rest}",
  read: (s, v) => {
    const last = s.items.at(-1)
    const value = String.trim(globalThis.String(v["v"] ?? ""))
    if (last !== undefined && value !== "") last[field] = value
  }
})

/**
 * A node line's parts from NODE's match (none: the line is bare words): the text its id comes from, its words, its
 * shape.
 */
const partsOf = (t: string, b: RegExpExecArray | null) => {
  const [, raw = t, start = "", md, quoted, plain, end = ""] = b ?? []
  // pattern-exception: PAT-04 — a node's quotes decoded, for every node read (bench: mindmap parse 1.016 with this regex replace through effect/String, 0.991 native)
  // oxlint-disable-next-line effecttsgo/prefer-effect-string
  const words = (md ?? quoted ?? plain ?? String.trim(raw)).replace(/#quot;/g, "\"")
  const shape = start === "(" ? (end === ")" ? "rounded" : "cloud") : OPENS[start]
  return { key: b && String.trim(raw) ? raw : words, words, shape }
}

const node: Grammar.Pattern<State> = {
  pattern: "{s:Rest}",
  read: (s, v, cx) => {
    if (s.headed !== true) return cx.fail("a mind map starts with mindmap")
    const t = globalThis.String(v["s"] ?? "")
    const b = NODE.exec(t)
    if (b === null && /[([){}]/.test(t)) {
      return cx.fail(
        `${String.slice(t, 0, 60)} is not a node: write id[words], id(words), id((words)), id))words((, or words`
      )
    }
    const { key, words, shape } = partsOf(t, b)
    const level = cx.span.column - 1
    const [id, parent] = R.pushTree(s, level - (s.base ??= level), key)
    if (parent === undefined && s.items.length > 0) {
      return cx.fail(`there can be only one root, and no node above ${String.slice(words, 0, 40)} is indented less`)
    }
    const n: Node = {
      id,
      ...(words !== id && { label: words }),
      ...(parent !== undefined && { parent }),
      ...(shape && { shape })
    }
    cx.track("nodes", s.items.push(n) - 1)
  }
}

const textOf = (n: Node, report: Grammar.Report): string => {
  const words = n.label ?? n.id
  if (n.shape === undefined && R.slug(words) === n.id && BARE.test(words)) return words
  const [open, close] = n.shape === undefined ? ["(-", "-)"] : BRACKETS[n.shape]
  if (String.includes(words, "\n") && !/[`"]/.test(words)) return `${n.id}${open}"\`${words}\`"${close}`
  if (String.includes(words, "\n")) R.lossy({ report }, `${n.id}'s line breaks are <br/>`, `/nodes/${n.id}/label`)
  const inner = PLAIN.test(words) && n.shape !== undefined
    ? words
    : `"${String.replace(String.replace(words, /"/g, "#quot;"), /\n/g, "<br/>")}"`
  return `${n.id}${open}${inner}${close}`
}

/** The mind map grammar: `mindmap`, an idea a line indented under its parent, icons and classes, front matter. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model, State>({
  keyword: "mindmap",
  init: R.initTree,
  patterns: [
    /*#__PURE__*/ R.onceHeader(["mindmap"], "a node"),
    /*#__PURE__*/ decoration("class"),
    /*#__PURE__*/ decoration("icon"),
    node
  ],
  lines: (text) => R.joinLines(text, (t) => /[[(){]"[^"]*$/.test(t)),
  ignoreCase: true,
  finish: (s) => ({ nodes: s.items }),
  front: {
    section: "mindmap",
    fields: { maxNodeWidth: /*#__PURE__*/ R.num("maxNodeWidth", { min: 1, max: 2000 }) },
    write: R.plainFront
  },
  write: (m, w, report) =>
    w.block("mindmap", () =>
      R.writeTree(m.nodes, (n, kids, hasKids) => {
        const line = textOf(n, report)
        if (n.icon === undefined && n.class === undefined && !hasKids) return w.line(line)
        w.block(line, () => {
          if (n.icon !== undefined) w.line(`::icon(${n.icon})`)
          if (n.class !== undefined) w.line(`:::${n.class}`)
          kids()
        })
      }))
})

export const mermaid = /*#__PURE__*/ Mermaid.make(Mindmap, grammar)
