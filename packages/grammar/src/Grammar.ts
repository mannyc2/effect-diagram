/**
 * Line grammars that read and write. A grammar is a table of line patterns with typed slots; each pattern updates the
 * read state `S` (either the model `M` directly, or a typed mutable state built into `M` by `finish`), and `write`
 * emits indented text through a `Writer`. One table gives a reader, zero-throw `syntax` diagnostics (`cx.fail`) and
 * source spans (`cx.track`); `write` is the writer the reader is checked against (a pattern's `print` writes only a
 * flat grammar, see `Pattern.print`).
 *
 * Slots read tokens (`Id`, `Label`, `Number`, `Date`, `Word`, `Rest`); `text` reads a slot's value as text.
 *
 * Blocks nest: `Context.blocks` lists open blocks outermost first, each with a typed `scope` (the grammar's `B`) its
 * lines read and write as `cx.scope` and look up outward with `cx.enclosing(key)`; `dividers` split a block at its own depth (`else`,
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
  StateSpec,
  Values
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
  NoScope,
  Open,
  Pattern,
  PrintOut,
  ReadOptions,
  ReadOut,
  Report,
  Scoped,
  Slot,
  Spec,
  StateSpec,
  Value,
  Values,
  Writer
} from "./internal/formats/grammarTypes.ts"

/**
 * Compiles a spec into a grammar. `B` types each open block's scope (`cx.scope`, `cx.enclosing`). A pattern naming
 * a slot tag that no inline slot has and its `slots` lack (a typo, `{n:Nmber}`) throws here, where the grammar is
 * made: a mistake in the grammar, not in a text it reads.
 */
export function make<M>(spec: ModelSpec<M>): Grammar<M>
export function make<M, S>(spec: StateSpec<M, S>): Grammar<M>
export function make<M, S, B>(spec: StateSpec<M, S, B>): Grammar<M>
export function make<M, B>(spec: ModelSpec<M, B>): Grammar<M>
export function make<M, S, B>(spec: Spec<M, S, B>): Grammar<M> {
  return Plain.make(spec)
}

/** A slot's value as text: a number written out; empty when the slot is unset. */
export const text = (values: Values, name: string): string => {
  const v = values[name]
  return v === undefined ? "" : Predicate.isString(v) ? v : globalThis.String(v)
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
