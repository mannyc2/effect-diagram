/**
 * Mermaid `journey`: `section` lines, and tasks as `name: score: actor, actor`.
 *
 * @since 1.0.0
 */
import * as K from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as F from "@effect-diagram/grammar/Grammar"
import { Journey } from "./index.ts"

const lines = /*#__PURE__*/ F.of(Journey)
const NAME = /*#__PURE__*/ K.bare(/:/)
const ACTOR = /*#__PURE__*/ K.bare(/[:,]/, "[^,:]*")

export const grammar: K.Form = /*#__PURE__*/ (() => ({
  keyword: "journey",
  expects: "a section, or a task with its score, such as Make tea: 3: Me",
  lines: K.descrLines,
  statements: [
    K.meta("front"),
    lines.group("sections", K.SECTION, K.SECTIONED),
    lines.add(
      "tasks",
      F.line`${F.text("name", NAME)}: ${F.num("score", "a task's score")}${F.opt`: ${F.list("actors", ",", ACTOR)}`}${F
        .opt`${K.dropped("what follows a task's actors is not kept")}`}`
    )
  ]
}))()

export const mermaid = /*#__PURE__*/ Mermaid.make(Journey, grammar)
