/**
 * Mermaid as a format: a text read by the grammar of the kind its first line names. Mermaid keeps what is its
 * own: the keywords that open a text, and a grammar for each kind, which holds the type it reads into, so a page
 * that reads only Mermaid needs no table of types. `of` holds the grammars a page gives it, `lazyOf` loads each the
 * first time a text needs it, and `make` takes any way of finding one. `all`, with every grammar, is in
 * `Readers.ts`, and `lazy`, with a loader for each, in `Lazy.ts`, so a page that reads two kinds imports neither
 * table through this module.
 */
import { Effect, Option, Result } from "effect"
import * as Limits from "../draw/Limits.ts"
import * as Format from "../draw/Format.ts"
import * as Problem from "../model/Problem.ts"
import * as Reader from "../internal/model/Reader.ts"
import type * as Grammar from "./Grammar.ts"
import { detect } from "./Source.ts"

const failed = (problems: ReadonlyArray<Problem.Problem>): Format.Found => ({ entries: [], problems })

/** Mermaid, read with the grammar `find` gives for the kind a text's first line names, where it gives one. */
export const make = (find: (kind: string) => Effect.Effect<Option.Option<Grammar.Any>, Format.LoadError>): Format.Format => ({
  name: "mermaid",
  extensions: ["mmd", "mermaid"],
  recognizes: (text) => Option.isSome(detect(text)),
  read: Effect.fnUntraced(function*(text, reading) {
    const detected = detect(text)
    if (Option.isNone(detected)) {
      return failed([Problem.make({
        code: "unknown-type",
        what: "The first line names no type of diagram Mermaid draws",
        why: Reader.UNREAD,
        fix: "Start it with the type, such as `flowchart LR`, `sequenceDiagram` or `pie`",
        at: Problem.atLine(text.replace(/\r\n?/g, "\n"), 1)
      })])
    }
    const found = yield* find(detected.value.type)
    if (Option.isNone(found)) {
      return failed([Problem.make({ code: "no-reader", what: `This page reads no Mermaid ${detected.value.type}`, why: Reader.UNREAD, fix: "Write it as a kind of diagram the page reads" })])
    }
    const grammar = found.value
    // Mermaid's own syntax multiplies edges (`a & b --> c & d`), so its grammar stops at the limit as it reads.
    const options = { maxEdges: reading.limits.edges ?? Limits.DEFAULT.edges }
    // A grammar that can leave a part of the text out says what it left out, and its caller hears it with the diagram.
    const read = grammar.read?.(text, options) ?? Result.map(grammar.decode(text, options), (model): Reader.Read<unknown> => ({ model, notes: [] }))
    return Result.match(read, {
      onSuccess: ({ model, notes }): Format.Found => ({ entries: [{ type: grammar.type, model, line: 1, reader: grammar, words: reading.words, notes }], problems: notes }),
      onFailure: (error) => failed(error.problems)
    })
  })
})

/**
 * Only the kinds given, for a page that reads two.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const of = (...grammars: ReadonlyArray<Grammar.Any>): Format.Format => {
  const byName = new Map(grammars.map((grammar) => [grammar.type.name, grammar]))
  return make((kind) => Effect.succeed(Option.fromUndefinedOr(byName.get(kind))))
}

/**
 * Each kind's grammar, which holds its type, loaded by its loader the first time a text needs it, through
 * `Format.loads`, Effect's `Cache`: a kind loads once, and a grammar that won't load fails the read with a
 * `Format.LoadError` and loads again the next time. The cache initializes inside Effect on first read, so
 * building the format is pure and never calls `Effect.runSync`.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const lazyOf = (loaders: Readonly<Record<string, () => Promise<Grammar.Any>>>): Format.Format => {
  let cached: ((kind: string) => Effect.Effect<Option.Option<Grammar.Any>, Format.LoadError>) | undefined
  const init = Format.loads(loaders, (kind) => `Mermaid's ${kind}`)
  return make(Effect.fnUntraced(function*(kind) {
    const lookup = cached ?? (cached = yield* init)
    return yield* lookup(kind)
  }))
}
