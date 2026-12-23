/**
 * Mermaid `info`: `showInfo`, a title and a description.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/info/parser.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as K from "@effect-diagram/core/kit/MermaidForm"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as F from "@effect-diagram/grammar/Form"
import { Info } from "./index.ts"

const lines = /*#__PURE__*/ F.of(Info)
const SHOW = /*#__PURE__*/ F.words("showInfo", [[true, "showInfo"]])

export const grammar: K.Form = /*#__PURE__*/ (() => ({
  keyword: "info",
  header: F.line`info${F.opt` ${SHOW}`}`,
  expects: "showInfo, a title or a description",
  lines: R.descrLines,
  statements: [K.meta("front"), F.unwritten(lines.own(F.line`${F.opt`info`}${F.some(SHOW)}`))]
}))()

export const mermaid = /*#__PURE__*/ Mermaid.make(Info, grammar)
