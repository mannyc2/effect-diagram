/**
 * Mermaid `requirementDiagram`: requirements and elements with their fields, and the relations between them.
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as K from "@effect-diagram/core/kit/MermaidForm"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as F from "@effect-diagram/grammar/Form"
import * as String from "effect/String"
import { RequirementDiagram } from "./index.ts"

const lines = /*#__PURE__*/ F.of(RequirementDiagram)
const BOTH = ["requirements", "elements"]

const KEYWORD =
  /^(\w+requirement|requirement(diagram)?|designconstraint|element|id|text|risk|verifymethod|type|docref|low|medium|high|analysis|demonstration|inspection|test|contains|copies|derives|satisfies|verifies|refines|traces|style|classdef|class|title)$/i
/** A requirement's or an element's name: a word, or quoted. */
const NAME: F.Names = {
  re: "\"[^\"]*\"|\\w[^:,{<>=\\-\"]*?",
  read: (raw) => R.idOf(String.trim(raw), "requirement"),
  write: (id) => (/^\w+$/.test(id) && !KEYWORD.test(id) ? id : `"${id}"`)
}
const HEAD: F.Names = { ...NAME, re: "\"[^\"]*\"|[^:]+?" }

// dprint-ignore: a table
const KINDS = [
  [undefined, "requirement"], ["requirement", "requirement"], ["functional", "functionalRequirement"],
  ["interface", "interfaceRequirement"], ["performance", "performanceRequirement"],
  ["physical", "physicalRequirement"], ["design-constraint", "designConstraint"]
] as const
const WAYS = ["analysis", "demonstration", "inspection", "test"] as const
const TYPES = /*#__PURE__*/ K.same("contains", "copies", "derives", "satisfies", "verifies", "refines", "traces")

const STYLED: K.Styled = { colls: BOTH, names: NAME }

export const grammar: K.Form = /*#__PURE__*/ (() => ({
  keyword: "requirementDiagram",
  expects: "a requirement or element with its {, or a relation such as a - satisfies -> b",
  lines: R.braced,
  ignoreCase: true,
  directed: true,
  styled: STYLED,
  statements: [
    K.meta(),
    K.direction(),
    lines.part("requirements", F.line`${F.words("kind", KINDS)} ${F.name(HEAD, true)}${F.opt`${K.classes}`}`, {
      open: "{",
      close: "}",
      always: true,
      body: [
        F.own(F.line`id: ${F.text("number", K.LABEL)}`),
        F.own(F.line`text: ${F.text("text", K.LABEL)}`),
        F.own(F.line`risk: ${F.choice("risk", "a risk", ["low", "medium", "high"])}`),
        F.own(F.line`verifymethod: ${F.choice("verification", "a way to verify", WAYS)}`)
      ]
    }),
    lines.part("elements", F.line`element ${F.name(HEAD, true)}${F.opt`${K.classes}`}`, {
      open: "{",
      close: "}",
      always: true,
      body: [
        F.own(F.line`type: ${F.text("type", K.LABEL)}`),
        F.own(F.line`docref: ${F.text("reference", K.LABEL)}`)
      ]
    }),
    lines.add("relations", F.line`${F.ref("from", NAME)} - ${F.words("type", TYPES)} -> ${F.ref("to", NAME)}`),
    lines.add("relations", F.line`${F.ref("to", NAME)} <- ${F.words("type", TYPES)} - ${F.ref("from", NAME)}`),
    {
      line: { re: `(${NAME.re})\\s*:::\\s*(.+)` },
      read: ([raw = "", names], { find }) => {
        for (const c of BOTH) F.classify(find(c, NAME.read(raw).id) ?? {}, names)
      }
    },
    K.styles(STYLED)
  ]
}))()

export const mermaid = /*#__PURE__*/ Mermaid.make(RequirementDiagram, grammar)
