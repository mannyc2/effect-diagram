/**
 * Line grammars that read and write. A grammar is a table of line patterns with typed slots; each pattern updates the
 * read state `S` (either the model `M` directly, or a typed mutable state built into `M` by `finish`), and `write`
 * emits indented text through a `Writer`. One table gives a reader, a writer, zero-throw `syntax` diagnostics
 * (`cx.fail`), and source spans (`cx.track`), so Mermaid readers round-trip by construction.
 *
 * Blocks nest: `Context.blocks` lists open blocks outermost first, `dividers` split a block at its own depth (`else`,
 * `and`, `option`, `--`), and `body` matches lines scoped strictly inside that block. Lines starting `%%` are comments.
 *
 * @since 1.0.0
 */
import { dual } from "effect/Function"
import * as Predicate from "effect/Predicate"
import * as Plain from "./internal/formats/grammar.ts"
import type {
  Grammar,
  ModelSpec,
  PrintOut,
  ReadOptions,
  ReadOut,
  Spec,
  StateSpec
} from "./internal/formats/grammarTypes.ts"
import { TypeId } from "./internal/formats/grammarTypes.ts"

export {
  /** A grammar's brand: an own string key every grammar carries, so a spread keeps it. `isGrammar` checks it. */
  TypeId
}

/** Whether a value is a grammar: it carries the grammar brand. Total: any value may be asked. */
export const isGrammar = (u: unknown): u is Grammar<unknown> => Predicate.hasProperty(u, TypeId) && u[TypeId] === TypeId

export type {
  BaseSpec,
  Block,
  Context,
  FailOptions,
  FrontField,
  FrontSpec,
  Grammar,
  Line,
  ModelSpec,
  Open,
  Pattern,
  PrintOut,
  ReadOptions,
  ReadOut,
  Report,
  Slot,
  Spec,
  StateSpec,
  Values,
  Writer
} from "./internal/formats/grammarTypes.ts"

export function make<M>(spec: ModelSpec<M>): Grammar<M>
export function make<M, S>(spec: StateSpec<M, S>): Grammar<M>
export function make<M, S>(spec: Spec<M, S>): Grammar<M> {
  return Plain.make(spec)
}

/**
 * Reads text, from the front matter it came with when given one (`options.front`, which `init` gets and patterns see
 * as `front`). Each problem has a span, and `spans` keeps where each element a pattern tracked was read. Plain.
 */
export const read: <M>(grammar: Grammar<M>) => (text: string, options?: ReadOptions) => ReadOut<M> = Plain.read

/** Prints a model via `write` (or each pattern's `print` in table order). Plain. */
export const print: <M>(grammar: Grammar<M>) => (model: M) => PrintOut = Plain.print

/**
 * The grammar under another header keyword (and its aliases): it reads text that opens with one of them and prints
 * the new keyword, as swimlane reads flowchart's lines under `swimlane-beta`. Plain.
 */
export const withKeyword: {
  (keyword: string, aliases?: ReadonlyArray<string>): <M>(grammar: Grammar<M>) => Grammar<M>
  <M>(grammar: Grammar<M>, keyword: string, aliases?: ReadonlyArray<string>): Grammar<M>
} = /*#__PURE__*/ dual((args) => isGrammar(args[0]), Plain.withKeyword)
