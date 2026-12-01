/**
 * Mermaid's `treemap` (or `treemap-beta`) as a model, and a model back as Mermaid: its title, its tree as
 * indented rows (`"Section"` with rows indented under it, `"Leaf": 12`), `:::class` on a row, and `classDef`
 * for styles rows share. A row belongs to the nearest section above it that is indented less. Front matter's
 * `config.treemap` gives the size (ten times `nodeWidth` by ten times `nodeHeight`), `showValues` and
 * `valueFormat`.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/treemap/parser.ts, model.ts), Copyright (c) 2026 kepano,
 * MIT License; the licence's text is in test/corpus/LICENSE-pele.
 */
import { Result, Schema } from "effect"
import * as Reader from "../internal/model/Reader.ts"
import { isSection, type Leaf, type Model, type Node, type Section, type as treemap } from "../types/Treemap.ts"
import * as Emit from "../internal/mermaid/Emit.ts"
import * as Run from "../internal/mermaid/chart/Run.ts"
import type { Unread } from "../internal/mermaid/Tokenizer.ts"
import { parseTreemap } from "../internal/mermaid/chart/TreemapParser.ts"
import * as Source from "./Source.ts"
import * as ConfigSection from "./ConfigSection.ts"
import * as Grammar from "./Grammar.ts"

/** The treemap's section of the config: a node's size of at least 1, at most 400, drawn ten times over. */
const TREEMAP = /* @__PURE__ */ ConfigSection.make("treemap", {
  nodeWidth: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(1)),
  nodeHeight: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(1)),
  showValues: Schema.Boolean,
  valueFormat: Schema.String
})

type Item =
  | Readonly<{ level: number; node: Section; section: true }>
  | Readonly<{ level: number; node: Leaf; section: false }>

const parse = (src: string, source: Source.Source): Result.Result<Model, Unread> =>
  Result.map(parseTreemap(src), (ast): Model => {
    const classes = new Map<string, Array<string>>()
    for (const row of ast.TreemapRows) {
      if (row.$type !== "ClassDefStatement") continue
      let styles = classes.get(row.className)
      if (styles === undefined) classes.set(row.className, (styles = []))
      // An escaped comma stays in the value; the others separate declarations.
      const text = (row.styleText ?? "").replace(/\\,/g, "§§§").replace(/,/g, ";").replace(/§§§/g, ",")
      for (const style of text.split(";")) if (style.trim() !== "") styles.push(style.trim())
    }
    const items: Array<Item> = []
    for (const row of ast.TreemapRows) {
      if (row.$type !== "TreemapRow") continue
      const { item } = row
      const named = item.classSelector === undefined ? {} : { class: item.classSelector }
      if (item.$type === "Leaf") {
        items.push({ level: row.indent ?? 0, section: false, node: { name: item.name, value: item.value, ...named } })
      } else {
        items.push({ level: row.indent ?? 0, section: true, node: { name: item.name, children: [], ...named } })
      }
    }
    // A row belongs to the nearest section above it that is indented less.
    type Open = { node: { name: string; class?: string; children: Array<Node> }; level: number }
    const roots: Array<Node> = []
    const stack: Array<Open> = []
    for (const item of items) {
      const open: Open | undefined = item.section ? { node: { ...item.node, children: [] }, level: item.level } : undefined
      const node: Node = open === undefined ? item.node : open.node
      while (stack.length > 0 && (stack[stack.length - 1]?.level ?? 0) >= item.level) stack.pop()
      const parent = stack[stack.length - 1]
      if (parent === undefined) roots.push(node)
      else parent.node.children.push(node)
      if (open !== undefined) stack.push(open)
    }
    const config = TREEMAP(source.config)
    const heading = ast.title !== undefined && ast.title !== "" ? ast.title : source.title
    const used = Object.fromEntries([...classes].filter(([, styles]) => styles.length > 0))
    return {
      ...(heading === undefined ? {} : { title: heading }),
      ...(ast.accTitle === undefined || ast.accTitle === "" ? {} : { accTitle: ast.accTitle.replace(/^\s+/g, "") }),
      ...(ast.accDescr === undefined || ast.accDescr === "" ? {} : { accDescr: ast.accDescr.replace(/\n\s+/g, "\n") }),
      roots,
      ...(Object.keys(used).length === 0 ? {} : { classes: used }),
      ...(config.showValues === false ? { showValues: false } : {}),
      ...(config.valueFormat === undefined ? {} : { valueFormat: config.valueFormat }),
      ...(config.nodeWidth === undefined ? {} : { width: Math.round(Math.min(config.nodeWidth, 400) * 10) }),
      ...(config.nodeHeight === undefined ? {} : { height: Math.round(Math.min(config.nodeHeight, 400) * 10) })
    }
  })

const quote = (name: string): string => (name.includes('"') ? `'${name}'` : `"${name}"`)

const rows = (nodes: ReadonlyArray<Node>, depth: number): ReadonlyArray<string> =>
  nodes.flatMap((node): ReadonlyArray<string> => {
    const indent = "  ".repeat(depth)
    const selector = node.class === undefined ? "" : `:::${node.class}`
    return isSection(node)
      ? [`${indent}${quote(node.name)}${selector}`, ...rows(node.children, depth + 1)]
      : [`${indent}${quote(node.name)}: ${node.value}${selector}`]
  })

const encode = (model: Model): string => {
  const title = Source.titled(
    model.title,
    Source.LANGIUM_TITLE,
    Emit.configBlock("treemap", {
      nodeWidth: model.width === undefined ? undefined : model.width / 10,
      nodeHeight: model.height === undefined ? undefined : model.height / 10,
      showValues: model.showValues === false ? false : undefined,
      valueFormat: model.valueFormat === undefined ? undefined : `'${model.valueFormat.replace(/'/g, "''")}'`
    })
  )
  return [
    ...title.front,
    "treemap-beta",
    ...(title.line === undefined ? [] : [`title ${title.line}`]),
    ...Emit.accLines(model, ""),
    ...rows(model.roots, 1),
    ...Object.entries(model.classes ?? {}).map(([name, styles]) => `classDef ${name} ${styles.join(",")};`)
  ].join("\n") + "\n"
}

/**
 * Mermaid's `treemap`, read into the treemap's model and written back, with the type it reads into.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const grammar: Grammar.Grammar<Model> = Grammar.make({
  type: treemap,
  keywords: [["treemap", /^\s*treemap/]],
  decode: (text) => Run.readResult("treemap", "a treemap", text, parse, { closed: true }),
  encode: Reader.always(encode)
})
