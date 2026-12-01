/**
 * Mermaid's `mindmap` text as a mind map, and a map back as Mermaid. The first node is the root, and a node is
 * a branch of the nearest node above it that is indented less, as Mermaid reads it. A node is `id`, or
 * `id[words]`, `id(words)`, `id((words))`, `id)words(`, `id))words((` or `id{{words}}`; `::icon(name)` and
 * `:::classes` on the next line decorate it; `config.mindmap.maxNodeWidth` from the front matter sets where
 * words wrap. A second node that is no branch of the root is refused, as it is by Mermaid.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/mindmap/db.ts, src/diagrams/mindmap/parser.ts), Copyright (c)
 * 2026 kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
 */
import { Result, Schema } from "effect"
import * as Reader from "../internal/model/Reader.ts"
import type { Model, Node } from "../types/Mindmap.ts"
import { type as mindmap } from "../types/Mindmap.ts"
import * as Outline from "../internal/mermaid/Outline.ts"
import { unread, stopped } from "../internal/mermaid/Tokenizer.ts"
import { frontMatter, read as readSource } from "./Source.ts"
import * as ConfigSection from "./ConfigSection.ts"
import * as Grammar from "./Grammar.ts"

/** The mind map's section of the config: where words wrap, any width over 0, at most 2000. */
const MINDMAP = /* @__PURE__ */ ConfigSection.make("mindmap", { maxNodeWidth: Schema.Finite.check(Schema.isGreaterThan(0)) })

type Draft = { id: string; text: string; shape: Node["shape"]; icon?: string; class?: string; children: Array<Draft>; level: number }

const finish = (draft: Draft): Node => ({
  id: draft.id,
  text: draft.text,
  shape: draft.shape,
  ...(draft.icon === undefined ? {} : { icon: draft.icon }),
  ...(draft.class === undefined ? {} : { class: draft.class }),
  children: draft.children.map(finish)
})

const SHAPE: Record<Outline.Brackets, Node["shape"]> = {
  none: "none",
  rounded: "rounded",
  square: "square",
  circle: "circle",
  cloud: "cloud",
  bang: "bang",
  hexagon: "hexagon"
}

/**
 * Mermaid's `mindmap`, read into the mind map's model and written back, with the type it reads into.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const grammar: Grammar.Grammar<Model> = Grammar.make({
  type: mindmap,
  keywords: [["mindmap", /^\s*mindmap/]],
  decode: (text) => {
    const source = readSource(text)
    return stopped(source, "mindmap-syntax", "Write the root first, then each branch indented under the node it grows from, after a line that says `mindmap`", (src) => {
      let root: Draft | undefined
      let base = 0
      let open: Array<Draft> = []
      let last: Draft | undefined
      const parsed = Outline.parse(src, {
        node: (at, level, id, words, shape) => {
          const first = root === undefined
          if (first) base = level
          const here = level - base
          let depth = open.length
          while (depth > 0 && (open[depth - 1]?.level ?? 0) >= here) depth--
          const parent = open[depth - 1]
          if (parent === undefined && !first) return unread(at, `There can be only one root, and no node above "${words}" is indented less than it, so it has no branch to grow from`)
          const node: Draft = { id, text: words, shape: SHAPE[shape], children: [], level: here }
          if (parent === undefined) root = node
          else parent.children.push(node)
          open = [...open.slice(0, depth), node]
          last = node
          return undefined
        },
        icon: (_at, name) => {
          if (last !== undefined && name !== "") last.icon = name
        },
        classes: (_at, names) => {
          if (last !== undefined && names !== "") last.class = names
        }
      }, false)
      if (Result.isFailure(parsed)) return Result.fail(parsed.failure)
      const width = MINDMAP(source.config).maxNodeWidth
      return Result.succeed<Model>({
        title: source.title ?? "",
        ...(width === undefined ? {} : { maxNodeWidth: Math.min(width, 2000) }),
        ...(root === undefined ? {} : { root: finish(root) })
      })
    })
  },
  encode: Reader.always((model) => {
    const id = (value: string): string => value.replace(/[([\n){}]+/g, "_").trim() || "_"
    const quoted = (value: string): string => `"${value.replace(/"/g, "#quot;").replace(/\n/g, "<br/>")}"`
    const lines = [...frontMatter(model.title, model.maxNodeWidth === undefined ? [] : ["config:", "  mindmap:", `    maxNodeWidth: ${model.maxNodeWidth}`]), "mindmap"]
    const brackets: Record<Node["shape"], readonly [string, string]> = {
      none: ["", ""],
      rounded: ["(", ")"],
      square: ["[", "]"],
      circle: ["((", "))"],
      cloud: [")", "("],
      bang: ["))", "(("],
      hexagon: ["{{", "}}"]
    }
    const visit = (node: Node, depth: number): void => {
      const indent = "  ".repeat(depth + 1)
      const [open, close] = brackets[node.shape]
      lines.push(node.shape === "none" ? `${indent}${node.text === node.id && id(node.id) === node.id ? node.id : `${id(node.id)}[${quoted(node.text)}]`}` : `${indent}${id(node.id)}${open}${quoted(node.text)}${close}`)
      if (node.icon !== undefined) lines.push(`${indent}  ::icon(${node.icon})`)
      if (node.class !== undefined) lines.push(`${indent}  :::${node.class}`)
      node.children.forEach((child) => visit(child, depth + 1))
    }
    if (model.root !== undefined) visit(model.root, 0)
    return `${lines.join("\n")}\n`
  })
})
