// A diagram that forms as the question is typed. After each word, the question so far goes to `Agent.guide` as a
// need; it ranks the types by the words their guide lines share with it. The first type's own example, which
// `Agent.guide` gives for a type in the line form, is read and checked, and drawn as a ghost of the picture to come.
// No model is called: the ghost is the type's example, not an answer, and it changes only when the ranking does.
import * as Agent from "effect-diagram/Agent"
import * as Diagram from "effect-diagram/Diagram"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as String from "effect/String"
import { read } from "../../src/read.ts"
import { codecs, keys } from "../../src/types.ts"

/**
 * The question, written from this site's own pages (flowchart-format-render's pipeline and the plain guide's "My
 * text has a mistake"): the docs keep no record of the questions readers ask.
 */
export const question = "Where a text goes: a pipeline with a decision before it is drawn"
const words = String.split(question, " ")

export interface Ghost {
  /** How many words of the question were typed. */
  readonly words: number
  /** The type ranked first, with its example in the line form; none while no type's words are in the question. */
  readonly type?: string
  readonly example?: string
  /** The problems reading and checking the example found. */
  readonly problems?: number
}

/** What `Agent.guide` answers, told apart by tag. */
const { $is: isGuide } = Data.taggedEnum<Agent.GuideResult>()
/** A need's answer: the types ranked by the words they share with it. */
const isRanking = isGuide("Types")
/** A type's answer: its guide, with its example in the line form. */
const isTypeGuide = isGuide("Type")

const types = Diagram.register(Array.map(keys, (k) => codecs[k].diagram))

/** The ghost after each word of the question. */
export const ghosts = Effect.forEach(Array.map(words, (_, i) => i + 1), (n) =>
  Effect.gen(function*() {
    const need = Array.join(words.slice(0, n), " ")
    // A ranking names at most three types; when none fits, guide lists them all and says no diagram is an answer.
    const ranked = yield* Agent.guide({ need })
    const best = isRanking(ranked) && ranked.types.length <= 3 ? ranked.types[0]?.type : undefined
    if (best === undefined) return { words: n }
    const guided = yield* Agent.guide({ type: best })
    const example = isTypeGuide(guided) ? guided.example : ""
    const r = read("lines", example)
    const problems = Result.isSuccess(r)
      ? r.success.problems.length + Diagram.problems(r.success.diagram, r.success.model).length
      : r.failure.length
    return { words: n, type: best, example, problems }
  }), { concurrency: 1 }).pipe(Effect.provide(types))

/** The ghosts as a reader sees them change: each the first time it is drawn, with the word that brought it. */
export const changes = (all: ReadonlyArray<Ghost>): ReadonlyArray<Ghost & { readonly word: string }> =>
  Array.flatMap(
    all,
    (g, i) => g.type !== undefined && g.type !== all[i - 1]?.type ? [{ ...g, word: words[i] ?? "" }] : []
  )
