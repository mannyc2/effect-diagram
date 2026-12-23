/**
 * Mermaid `journey`: `section` lines, and tasks as `name: score: actor, actor`.
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as K from "@effect-diagram/core/kit/MermaidForm"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as F from "@effect-diagram/grammar/Form"
import { Journey } from "./index.ts"

const lines = /*#__PURE__*/ F.of(Journey)
const NAME = /*#__PURE__*/ K.bare(/:/)
const ACTOR = /*#__PURE__*/ K.bare(/[:,]/, "[^,]*")

export const grammar: K.Form = /*#__PURE__*/ (() => ({
  keyword: "journey",
  expects: "a section, or a task with its score, such as Make tea: 3: Me",
  lines: R.descrLines,
  statements: [
    K.meta("front"),
    lines.group("sections", F.line`section ${F.text("name", NAME)}`, {
      id: (s) => R.dashSlug(globalThis.String(s["name"]), "section"),
      sep: "-"
    }),
    lines.add(
      "tasks",
      F.line`${F.text("name", NAME)}: ${F.num("score", "a task's score")}${F.opt`: ${F.list("actors", ",", ACTOR)}`}`
    )
  ]
}))()

export const mermaid = /*#__PURE__*/ Mermaid.make(Journey, grammar)
