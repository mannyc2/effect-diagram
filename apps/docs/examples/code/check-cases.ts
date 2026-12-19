// A case of check-every-problem-code: a problem code, a small model in a few words, and how that model raises its
// problems through the public API alone. A case reads a text (`Mermaid.read`), checks a model (`Diagram.problems`)
// or salvages and draws one (`Diagram.draw`); `raiseEach` runs each case and keeps the problem under its code.
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import type * as Problem from "effect-diagram/Problem"
import * as Text from "effect-diagram/Text"
import { mermaid as cynefin } from "effect-diagram/types/cynefin/mermaid"
import { mermaid as eventmodeling } from "effect-diagram/types/eventmodeling/mermaid"
import { mermaid as flowchart } from "effect-diagram/types/flowchart/mermaid"
import { mermaid as gantt } from "effect-diagram/types/gantt/mermaid"
import { mermaid as gitgraph } from "effect-diagram/types/gitgraph/mermaid"
import { mermaid as journey } from "effect-diagram/types/journey/mermaid"
import { mermaid as kanban } from "effect-diagram/types/kanban/mermaid"
import { mermaid as pie } from "effect-diagram/types/pie/mermaid"
import { mermaid as quadrant } from "effect-diagram/types/quadrant/mermaid"
import { mermaid as radar } from "effect-diagram/types/radar/mermaid"
import { mermaid as sankey } from "effect-diagram/types/sankey/mermaid"
import { mermaid as sequence } from "effect-diagram/types/sequence/mermaid"
import { mermaid as treemap } from "effect-diagram/types/treemap/mermaid"
import { mermaid as venn } from "effect-diagram/types/venn/mermaid"
import { mermaid as wardley } from "effect-diagram/types/wardley/mermaid"
import { mermaid as xychart } from "effect-diagram/types/xychart/mermaid"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Match from "effect/Match"
import * as Option from "effect/Option"
import * as Result from "effect/Result"

// oxlint-disable-next-line typescript/no-explicit-any -- one list holds every type's codec
export const codecs: ReadonlyArray<Mermaid.Codec<any>> = [
  cynefin,
  eventmodeling,
  flowchart,
  gantt,
  gitgraph,
  journey,
  kanban,
  pie,
  quadrant,
  radar,
  sankey,
  sequence,
  treemap,
  venn,
  wardley,
  xychart
]

/** An Effect that measures text, run with the built-in metrics. */
export const measured = <A, E>(effect: Effect.Effect<A, E, Text.TextMetrics>): A =>
  Effect.runSync(Effect.provideService(effect, Text.TextMetrics, Text.metricsBuiltin))

/** The problems a failure to read carries: none when the text was past its budget. */
const failedWith = Match.typeTags<Problem.DiagramError["reason"], ReadonlyArray<Problem.Problem>>()({
  Invalid: (reason) => reason.problems,
  Unreadable: (reason) => reason.problems,
  TooLarge: () => []
})

/** What reading a text finds, whether it reads or not. */
export const read = (text: string): ReadonlyArray<Problem.Problem> => {
  const r = Mermaid.read(codecs)(text)
  if (Result.isSuccess(r)) return r.success.problems
  return failedWith(r.failure.reason)
}

/** What a diagram's checks find on `model`, within a budget. */
export const checkOf = (diagram: Diagram.Any) => (model: unknown, maxParts?: number) =>
  Diagram.problems(diagram, model, maxParts === undefined ? {} : { budget: { maxParts } })

/** A model salvaged and drawn on `diagram`, with every check and drawing problem. */
export const drawModel = (diagram: Diagram.Any, model: unknown, width?: number) => {
  const { model: checked, problems } = Diagram.salvage(diagram, model)
  return [...problems, ...measured(Diagram.draw(diagram, checked, { width })).problems]
}

export interface Case {
  readonly code: Problem.Problem["code"]
  /** The model, in a few words. */
  readonly model: string
  readonly raise: () => ReadonlyArray<Problem.Problem>
}

/** A case with the problem its model raised under its code, or none. */
export type Raised = Case & { readonly problem?: Problem.Problem }

/** Each case run, with the problem its model raised under its code, or none. */
export const raiseEach = (list: ReadonlyArray<Case>): ReadonlyArray<Raised> =>
  Array.map(list, (c) =>
    Option.match(Array.findFirst(c.raise(), (p) => p.code === c.code), {
      onNone: () => c,
      onSome: (problem) => ({ ...c, problem })
    }))
