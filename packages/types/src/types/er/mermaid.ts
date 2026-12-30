/**
 * Mermaid `erDiagram`: entities with their attributes, relationships, and frames (`subgraph`).
 *
 * @since 1.0.0
 */
import * as K from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as F from "@effect-diagram/grammar/Grammar"
import * as Array from "effect/Array"
import * as String from "effect/String"
import { ErDiagram } from "./index.ts"

const lines = /*#__PURE__*/ F.of(ErDiagram)

const KEYWORD = /^(one|many|to|u|end|subgraph|class|classdef|style|direction)$/i
/** An entity's or a frame's name: plain, or quoted when it holds other characters or is a word of the grammar. */
const NAME: F.Names = {
  re: "(?:\"[^\"]*\"|[^\\s\"|{}:\\[\\]]+?)(?::::[\\w,-]+)?",
  read: (raw) => {
    const [, said = "", names] = /^("[^"]*"|.*?)(?::::([\w,-]+))?$/.exec(raw) ?? []
    return { ...K.idOf(said, "entity"), class: names }
  },
  write: (id) => (/^[\p{L}_][\p{L}\p{N}_.-]*$/u.test(id) && !KEYWORD.test(id) ? id : `"${id}"`)
}
/** An attribute's type or name: a whole word, in backticks when it is more than one plain word. */
const WORD: F.As = {
  re: "`[^`]*`|[^\\s\"`]+(?![^\\s\"`])",
  read: (raw) => K.clean(raw),
  write: (w) => (/^[\p{L}_*][\p{L}\p{N}_.,()[\]*-]*$/u.test(w) ? w : `\`${w}\``)
}
/** A key in either case: a list reads its items with no regard to the form's `ignoreCase`. */
const KEY: F.As = { re: "\\b[PpFfUu][Kk]\\b", read: String.toUpperCase, write: globalThis.String }
const COMMENT: F.As = /*#__PURE__*/ (() => ({ ...K.LABEL, re: "\"[^\"]*\"" }))()
/** A relationship's label: a word as it is, any other quoted. */
const SAID: F.As =
  /*#__PURE__*/ (() => ({ ...K.LABEL, re: ".*", write: (s) => (/^[\w-]+$/.test(s) ? s : K.quote(s)) }))()

// dprint-ignore: a cardinality, its mark at the left end and at the right, and its words
const CARDS = [
  ["only-one", "||", "||", "only one", "one", "1"],
  ["zero-or-one", "|o", "o|", "zero or one", "one or zero"],
  ["zero-or-more", "}o", "o{", "zero or more", "zero or many", "0+", "many(0)", "many"],
  ["one-or-more", "}|", "|{", "one or more", "one or many", "1+", "many(1)"],
  ["parent", "u"]
] as const
const LINE = [[undefined, "--", "to"], [false, "..", ".-", "-.", "optionally to"], [true, "--"]] as const

const STYLED: K.Styled = { colls: ["entities"], names: NAME }

/** A crow's-foot mark's brace masked, so the block reader takes it for no block. */
const split = (text: string): ReadonlyArray<F.Line> => {
  const masked = String.replace(String.replace(text, /([o|])\{/g, "$1\uE000"), /\}([o|])/g, "\uE001$1")
  return Array.map(K.braced(masked), (l) => ({
    ...l,
    text: String.replace(String.replace(l.text, /\uE000/g, "{"), /\uE001/g, "}")
  }))
}

export const grammar: K.Form = /*#__PURE__*/ (() => ({
  keyword: "erDiagram",
  expects: "an entity, an attribute such as string name, a relationship such as A ||--o{ B : has, or a subgraph",
  lines: split,
  ignoreCase: true,
  directed: true,
  styled: STYLED,
  statements: [
    K.meta(),
    K.direction("frames"),
    lines.part("entities", F.line`${F.name(NAME)}${F.opt`[${F.text("label", K.LABEL)}]`}${F.opt`${K.classes}`}`, {
      open: "{",
      close: "}",
      body: [F.each(
        "attributes",
        F.line`${F.text("type", WORD)} ${F.text("name", WORD)}${F.opt` ${F.list("keys", ",", KEY)}`}${F.opt` ${
          F.text("comment", COMMENT)
        }`}`,
        true
      )]
    }),
    lines.group("frames", F.line`subgraph ${F.name(NAME)}${F.opt` [${F.text("label", K.LABEL)}]`}`, { close: "end" }),
    lines.add(
      "relationships",
      F.line`${F.ref("from", NAME, "entities")} ${F.words("fromCardinality", CARDS)}${F.words("identifying", LINE)}${
        F.words("toCardinality", CARDS, 1)
      } ${F.ref("to", NAME, "entities")}${F.opt` : ${F.text("label", SAID, "\"\"")}`}`
    ),
    K.styles(STYLED)
  ]
}))()

export const mermaid = /*#__PURE__*/ Mermaid.make(ErDiagram, grammar)
