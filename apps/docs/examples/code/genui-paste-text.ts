// A model writes a model; the library checks it; the problems go back once. The reader pastes RFC 9293's Figure 5
// and asks for the states; the first answer has one edge to a state that isn't there. `Diagram.problems` names it
// at its pointer with the fix, that goes back to the model as the reply, and the second answer checks clean. Both
// answers are a recording: no model is called.
import * as Diagram from "effect-diagram/Diagram"
import { StateDiagram } from "effect-diagram/types/state"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { recordings } from "./genui-answers.ts"

const decodeJson = Schema.decodeResult(Schema.fromJsonString(Schema.Unknown))

const parse = (answer: string): unknown => Result.getOrThrow(decodeJson(answer))
export const [first = "", second = ""] = recordings.paste.answers

/** What checking the first answer says: the reply that goes back to the model. */
export const sentBack = Diagram.problems(StateDiagram)(parse(first))

/** What checking the second answer says. */
export const after = Diagram.problems(StateDiagram)(parse(second))
