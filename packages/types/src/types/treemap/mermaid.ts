/**
 * Mermaid `treemap-beta`: a node a line, `"words": value`, indented under its section, then `classDef` lines.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/treemap/parser.ts, model.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as K from "@effect-diagram/core/kit/MermaidForm"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Patch from "@effect-diagram/doc/Patch"
import * as F from "@effect-diagram/grammar/Form"
import * as String from "effect/String"
import * as Struct from "effect/Struct"
import { Treemap } from "./index.ts"

const lines = /*#__PURE__*/ F.of(Treemap)

/** Each comma inside parentheses escaped (`\,`), so a `classDef` reads it as part of its value, not between two. */
const commasEscaped = (css: string): string =>
  R.replaceWith(css, /\([^)]*\)/g, (all) => String.replace(all, /,/g, "\\,"))

const STYLED: K.Styled = {
  colls: ["nodes"],
  names: { re: "", read: (id) => ({ id }), write: globalThis.String },
  only: true,
  // A rule on one class only, when its CSS reads back as the same style.
  more: ({ set, when }) => {
    const css = commasEscaped(R.cssOf(set) ?? "")
    const ok = Struct.keys(when).length === 1 && /^[A-Za-z_]\w+$/.test(when.class ?? "") && css !== ""
    return ok && Patch.same(R.styleOf(css), set) ? `classDef ${when.class} ${css};` : undefined
  }
}

const WORDS: F.As = {
  re: "\"[^\"]*\"|'[^']*'",
  read: (raw) => String.slice(raw, 1, -1),
  write: (s) =>
    String.includes(s, "\"") && !String.includes(s, "'") ? `'${s}'` : `"${String.replace(s, /["\n]/g, " ")}"`
}
/** A leaf's size, its thousands apart; a section has none. */
const value: F.Piece<{ readonly value?: number | undefined }> = {
  re: "[:,]\\s*([\\d_.,]+)",
  read: (to, [raw = ""], cx) => {
    const n = Number.parseFloat(String.replace(raw, /,/g, ""))
    if (!Number.isFinite(n)) return cx.fail(`${raw} is not a number`)
    to["value"] = n
  },
  write: (n, out) =>
    n["value"] === undefined || out.held("nodes", n).length > 0 ? undefined : `: ${F.written(Number(n["value"]))}`
}
const CLASS: F.Piece<unknown> = {
  re: ":::([A-Za-z_]\\w*)",
  read: (to, [name]) => void (to["class"] = name),
  write: ({ class: name }) => (/^[A-Za-z_]\w*$/.test(F.str(name)) ? `:::${F.str(name)}` : undefined)
}

export const grammar: K.Form = /*#__PURE__*/ (() => ({
  keyword: "treemap-beta",
  aliases: ["treemap"],
  expects: "a quoted node, such as \"Rent\": 1200, a classDef or a title",
  lines: R.descrLines,
  styled: STYLED,
  statements: [
    K.meta("front"),
    lines.group("nodes", F.line`${K.words("name", WORDS)}${F.opt`${value}`}${F.opt`${CLASS}`}`, {
      tree: true,
      leaf: (n) => n["value"] !== undefined
    }),
    K.styles(STYLED)
  ],
  config: {
    section: "treemap",
    keys: {
      valueFormat: "valueFormat",
      showValues: "showValues",
      nodeWidth: { field: "width", scale: 10 },
      nodeHeight: { field: "height", scale: 10 }
    }
  }
}))()

export const mermaid = /*#__PURE__*/ Mermaid.make(Treemap, grammar)
