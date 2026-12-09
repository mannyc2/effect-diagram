import * as Problem from "effect-diagram/Problem"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import { codecs, keys } from "../src/types.ts"
import { raise, raiseTypeCodes } from "./code/check-every-problem-code.ts"

// Each code under its severity, as the plain guide lists them (Errors, Warnings, Notes), on a card with the model
// that raised it and the fix its problem carries. Every built-in code (`Problem.codes`) and every type's own code
// (`Diagram.codes`) runs as the page is built: a code no model raises stops the build.
const severities = [["error", "Errors"], ["warning", "Warnings"], ["info", "Notes"]] as const
/**
 * A fix's value as code writes it: a record's fields in braces, a list in brackets, the strings inside them in single
 * quotes (a double quote would end the card's label).
 */
const shown = (value: unknown, inner = false): string =>
  Array.isArray(value)
    ? `[${Array.join(Array.map(value, (v) => shown(v, true)), ", ")}]`
    : Predicate.isObject(value)
    ? `{ ${Array.join(Array.map(Record.toEntries(value), ([k, v]) => `${k}: ${shown(v, true)}`), ", ")} }`
    : inner && Predicate.isString(value)
    ? `'${value}'`
    : globalThis.String(value)
/** A fix in words: its operations' own descriptions, else what each does. */
const words = (fix: NonNullable<Problem.Problem["fix"]>) => {
  const said = Array.flatMap(fix, (op) => (op.description === undefined ? [] : [op.description]))
  const done = Array.map(
    fix,
    (op) => op.op === "remove" ? `removes ${op.path}` : `sets ${op.path} to ${shown(op.value)}`
  )
  return Array.join(said.length > 0 ? said : done, ", ")
}
const cardsOf = (
  listed: ReadonlyArray<Problem.CodeInfo | Problem.TypeCodeInfo>,
  found: ReadonlyArray<{ readonly code: string; readonly model: string; readonly problem?: Problem.Problem }>
) =>
  Array.map(listed, (c) => {
    const f = Option.getOrUndefined(Array.findFirst(found, (x) => x.code === c.code))
    if (f?.problem === undefined) throw new Error(`check-every-problem-code: no model raises ${c.code}`)
    return { ...c, model: f.model, fix: f.problem.fix === undefined ? undefined : words(f.problem.fix) }
  })
const board = (cards: ReturnType<typeof cardsOf>) =>
  Array.join([
    "kanban",
    ...Array.flatMap(severities, ([severity, name]) => [
      `  ${severity}[${name}]`,
      ...Array.map(Array.filter(cards, (c) => c.severity === severity), (c) =>
        `    ${String.replace(c.code, "/", "-")}["${c.code}: ${c.model}${
          c.fix === undefined ? "" : `. Fix: ${c.fix}`
        }"]`)
    ])
  ], "\n")

const builtIn = cardsOf(Problem.codes, raise())
const typeDeclared = Array.flatMap(keys, (k) => codecs[k].diagram.codes)
const typeCount = Array.countBy(keys, (k) => codecs[k].diagram.codes.length > 0)
const typeCards = cardsOf(typeDeclared, raiseTypeCodes())
const fixed = Array.countBy(builtIn, (c) => c.fix !== undefined)
const typeFixed = Array.countBy(typeCards, (c) => c.fix !== undefined)

export default Example.make({
  id: "check-every-problem-code",
  title: "Every problem code, with a model that raises it",
  types: ["kanban"],
  features: ["check", "test"],
  level: 3,
  source: {
    from: "own",
    cite:
      "the library's problem codes (Problem.codes and each type's Diagram.codes) and the public API that raises each, at this site's base",
    at: "8b513f70"
  },
  story:
    `The library's ${builtIn.length} built-in codes (Problem.codes) and ${typeCards.length} type-specific codes (Diagram.codes across ${typeCount} types) under their severities, each with a small model that raises it through the public API alone: a model's checks, a text read, a drawing at a width, a drawing's lint (Scene.lint), a look's audit (Look.audit) or a timeline's (Motion.audit). The code runs all ${
      builtIn.length + typeCards.length
    } as the page is built, and a code no model raises stops the build; ${fixed} built-in problems and ${typeFixed} type-specific ones carry a fix, matching the codes tables. One model can raise more than its card's code: eight steps held across a phone raise too-narrow, scrolls and text-floor together.`,
  format: "mermaid",
  text: board(builtIn),
  also: [{
    caption:
      `The types' own ${typeCards.length} codes (Diagram.codes across ${typeCount} types), each raised by a real model through the public API.`,
    text: board(typeCards)
  }],
  code: code("check-every-problem-code.ts")
})
