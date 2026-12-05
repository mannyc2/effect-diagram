import * as Problem from "effect-diagram/Problem"
import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import { raise } from "./code/check-every-problem-code.ts"

// Each code under its severity, as the plain guide lists them (Errors, Warnings, Notes), on a card with the model
// that raised it and the fix its problem carries. The cases run as the page is built: a code no model raises stops
// the build.
const found = raise()
/** A fix in words: its operations' own descriptions, else what each does. */
const words = (fix: NonNullable<Problem.Problem["fix"]>) => {
  const said = fix.flatMap((op) => (op.description === undefined ? [] : [op.description]))
  const done = fix.map((op) => (op.op === "remove" ? `removes ${op.path}` : `sets ${op.path} to ${String(op.value)}`))
  return (said.length > 0 ? said : done).join(", ")
}
const severities = [["error", "Errors"], ["warning", "Warnings"], ["info", "Notes"]] as const
const cards = Problem.codes.map((c) => {
  const f = found.find((x) => x.code === c.code)
  if (f?.problem === undefined) throw new Error(`check-every-problem-code: no model raises ${c.code}`)
  return { ...c, model: f.model, fix: f.problem.fix === undefined ? undefined : words(f.problem.fix) }
})
const fixed = cards.filter((c) => c.fix !== undefined).length

export default Example.make({
  id: "check-every-problem-code",
  title: "Every problem code, with a model that raises it",
  types: ["kanban"],
  features: ["check", "test"],
  level: 3,
  source: {
    from: "own",
    cite: "the library's problem codes (Problem.codes) and the public API that raises each, at this site's base",
    at: "8b513f70"
  },
  story:
    `The library's ${cards.length} built-in codes under their severities, each with the smallest model found that raises it through the public API alone: a model's checks, a text read, a drawing at a width, a drawing's lint (Scene.lint) or a look's audit (Look.audit). The code runs all ${cards.length} as the page is built, and a code no model raises stops the build; ${fixed} of the problems they raise carry a fix, as the codes table says they should. One model can raise more than its card's code: eight steps held across a phone raise too-narrow, scrolls and text-floor together.`,
  format: "mermaid",
  text: [
    "kanban",
    ...severities.flatMap(([severity, name]) => [
      `  ${severity}[${name}]`,
      ...cards.filter((c) => c.severity === severity).map((c) =>
        `    ${c.code}["${c.code}: ${c.model}${c.fix === undefined ? "" : `. Fix: ${c.fix}`}"]`
      )
    ])
  ].join("\n"),
  code: code("check-every-problem-code.ts")
})
