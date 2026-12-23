/**
 * Mermaid `mindmap`: an idea a line, indented under its parent, its shape by its brackets, with an icon and classes.
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as K from "@effect-diagram/core/kit/MermaidForm"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as F from "@effect-diagram/grammar/Form"
import * as Array from "effect/Array"
import * as String from "effect/String"
import { Mindmap } from "./index.ts"

const lines = /*#__PURE__*/ F.of(Mindmap)

// dprint-ignore: a table
const SHAPES = [
  ["rounded", "(", ")"], ["square", "[", "]"], ["circle", "((", "))"], ["cloud", ")", "("], ["bang", "))", "(("],
  ["hexagon", "{{", "}}"], [undefined, "(-", "-)"]
] as const
const BARE = /^(?!:::|%%|mindmap$)[^\s([){}"](?:[^([){}"\n]*[^\s([){}"])?$/i

/** An idea: its words, or `id[words]` in the brackets of its shape. */
const idea: F.Piece<{ readonly id: string; readonly label?: string; readonly shape?: (typeof SHAPES)[number][0] }> = {
  re: "([^(\\[){}]*)(?:(\\(\\(|\\)\\)|\\{\\{|\\(-|-\\)|[\\[()])(?:\"`([^`\"]*)`\"|\"([^\"]*)\"|([^)\\](}\"][^)\\](}]*))"
    + "(\\)\\)|\\(\\(|\\(-|\\}\\}|-\\)|[\\])(]))?",
  read: (to, [raw = "", open, md, quoted, plain, close], cx) => {
    const words = String.replace(md ?? quoted ?? plain ?? String.trim(raw), /#quot;/g, "\"")
    const taken = (id: string) => cx.find("nodes", id) !== undefined
    const id = F.unique(R.slug(open !== undefined && String.trim(raw) !== "" ? raw : words), taken, "_")
    // A cloud may open with either bracket: `)words(` and `(words(`.
    const [shape] = Array.filter(SHAPES, ([, o]) => o === (open === "(" && close === "(" ? ")" : open))
    Object.assign(to, { id, label: words === id ? undefined : words, shape: shape?.[0] })
    cx.later(() => {
      const [root] = cx.parts("nodes")
      const { parent } = cx.find("nodes", id) ?? {}
      if (parent === undefined && root?.["id"] !== id) {
        cx.fail(`there can be only one root, and no node above ${String.slice(words, 0, 40)} is indented less`)
      }
    })
  },
  write: ({ id, label = id, shape }) => {
    const words = globalThis.String(label)
    if (shape === undefined && R.slug(words) === id && BARE.test(words)) return words
    const [[, open, close] = ["", "", ""]] = Array.filter(SHAPES, ([name]) => name === shape)
    const inner = String.includes(words, "\n") && !/[`"]/.test(words)
      ? `"\`${words}\`"`
      : shape !== undefined && /^[^)\](}"\n]+$/.test(words)
      ? words
      : `"${String.replace(String.replace(words, /"/g, "#quot;"), /\n/g, "<br/>")}"`
    return `${F.str(id)}${open}${inner}${close}`
  }
}
const REST: F.As = { re: ".*?", read: String.trim, write: globalThis.String }

export const grammar: K.Form = /*#__PURE__*/ (() => ({
  keyword: "mindmap",
  ignoreCase: true,
  plain: true,
  expects: "a node: id[words], id(words), id((words)), id))words((, or words",
  lines: (text) => R.joinLines(text, (t) => /[[(){]"[^"]*$/.test(t)),
  statements: [
    lines.group("nodes", idea, {
      tree: true,
      body: [F.own(F.line`::icon(${F.text("icon", REST)})`, true), F.own(F.line`:::${F.text("class", REST)}`)]
    })
  ],
  config: { section: "mindmap", keys: { maxNodeWidth: "maxNodeWidth" } }
}))()

export const mermaid = /*#__PURE__*/ Mermaid.make(Mindmap, grammar)
