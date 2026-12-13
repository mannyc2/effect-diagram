/** The grammar types `Grammar` shares with its reader and writer (`./grammar.ts`); `Grammar` re-exports them. */
import type * as Problem from "@effect-diagram/doc/Problem"

/** Reports a problem at the line being read or the part being printed. */
export type Report = (problem: Problem.Problem) => void

/** A slot in a pattern: id, label, number, date, whole-word enum, or the rest of the line. */
// dprint-ignore: compact union
export type Slot =
  | { readonly _tag: "Id" } | { readonly _tag: "Label" } | { readonly _tag: "Number" }
  | { readonly _tag: "Date"; readonly format?: string | undefined }
  | { readonly _tag: "Word"; readonly of: ReadonlyArray<string> } | { readonly _tag: "Rest" }

/** A matched line's slot values, by slot name: a `Number` slot's a number, every other slot's its text. */
export type Values = Readonly<Record<string, string | number>>

/** Options accepted by `Context.fail`. */
export interface FailOptions {
  readonly span?: Problem.Span | undefined
  readonly code?: Problem.Code | undefined
  readonly fix?: Problem.Problem["fix"] | undefined
}

/** A block open around a line: its slot values, the line it opened on, and scratch the type fills. */
export interface Open<S> {
  readonly block: Block<S>
  readonly values: Values
  readonly line: number
  readonly state: Record<string, unknown>
}

/** What a read gets besides the state and the line's values. */
export interface Context<S> {
  readonly blocks: ReadonlyArray<Open<S>>
  readonly state: Record<string, unknown>
  readonly front: Readonly<Record<string, unknown>>
  readonly report: Report
  readonly fail: (message: string, options?: FailOptions) => void
  readonly track: (collection: string, index: number, span?: Problem.Span) => void
  readonly span: Problem.Span
}

/** One line pattern: `"{from:Id} {arrow:Word} {to:Id} : {label:Rest}"`, how it reads, and optionally how it prints. */
export interface Pattern<S> {
  readonly pattern: string
  readonly slots?: Readonly<Record<string, Slot>> | undefined
  readonly read: (state: S, values: Values, context: Context<S>) => S | void
  readonly print?: ((model: S, report: Report) => ReadonlyArray<Readonly<Record<string, unknown>>>) | undefined
}

/** Lines that open and close a block (`subgraph ... end`, `alt ... else ... end`, `note ... end note`). */
export interface Block<S> {
  readonly open: Pattern<S>
  readonly close: string
  readonly dividers?: ReadonlyArray<Pattern<S>> | undefined
  readonly body?: ReadonlyArray<Pattern<S>> | undefined
  readonly closed?: ((state: S, context: Context<S>) => S | void) | undefined
}

/** Direct indented string writer passed to `write(model, w, report)`. */
export interface Writer {
  readonly line: (text: string) => void
  readonly block: (open: string, body: () => void, close?: string) => void
  readonly divider: (text: string) => void
  readonly indent: (body: () => void) => void
}

/** One bidirectional `config.<section>.<key>` entry in `FrontSpec`. */
export interface FrontField<M> {
  /**
   * The model with `value`, read at `path` (`config.<section>.<key>`, for a problem to name), or undefined when the
   * model keeps none of it: the reader then reports the value `lossy`.
   */
  readonly read: (model: M, value: unknown, report: Report, path: string) => M | undefined
  /** The value to write back at the field's key, or undefined for none. */
  readonly write?: ((model: M) => unknown) | undefined
}

/** Declarative bidirectional front-matter mapping for `config.<section>.*`. */
export interface FrontSpec<M> {
  readonly section: string | ReadonlyArray<string>
  readonly fields: Readonly<Record<string, FrontField<M>>>
  readonly read?: ((model: M, path: string, value: unknown, report: Report) => M | undefined) | undefined
  readonly write?: ((model: M) => Readonly<Record<string, unknown>>) | undefined
}

/** A logical line: where it starts (the column when several share a line) and ends, and its text. */
export interface Line {
  readonly line: number
  readonly column?: number | undefined
  readonly endLine: number
  readonly text: string
}

export type FrontReader<M> = (model: M, path: string, value: unknown, report: Report) => M | undefined

export type FrontWriter<M> = (model: M) => Readonly<Record<string, unknown>>

/** What a read gives: the model, every problem with its span, and where each tracked element was read. */
export interface ReadOut<M> {
  /** The model read, as far as the text went. */
  readonly model: M
  /** Every problem met, each with its span. */
  readonly problems: ReadonlyArray<Problem.Problem>
  /** Each collection's elements' spans by index, as `Context.track` recorded them. */
  readonly spans: ReadonlyMap<string, ReadonlyArray<Problem.Span>>
}

/** What a read starts from besides the text. */
export interface ReadOptions {
  /** The front matter the text came with (Mermaid's YAML header): what `init` gets and patterns see as `front`. */
  readonly front?: Readonly<Record<string, unknown>> | undefined
}

/** What a print gives: the text, and each problem met writing it (a part the grammar cannot write). */
export type PrintOut = { readonly text: string; readonly problems: ReadonlyArray<Problem.Problem> }

export type ReadOpts = {
  readonly ignoreCase?: boolean | undefined
  readonly keywords?: ReadonlyArray<string> | undefined
}

/** Shared fields for `Grammar.make` specifications. */
export interface BaseSpec<M, S> {
  readonly keyword: string
  readonly aliases?: ReadonlyArray<string> | undefined
  readonly header?: Pattern<S> | undefined
  readonly patterns: ReadonlyArray<Pattern<S>>
  readonly blocks?: ReadonlyArray<Block<S>> | undefined
  readonly lines?: ((text: string) => ReadonlyArray<Line>) | undefined
  readonly ignoreCase?: boolean | undefined
  readonly front?: FrontSpec<M> | undefined
  readonly readFront?: FrontReader<M> | undefined
  readonly writeFront?: FrontWriter<M> | undefined
  readonly write?: ((model: M, writer: Writer, report: Report) => void) | undefined
}

/** Grammar specification whose read state is the model `M` itself. */
export interface ModelSpec<M> extends BaseSpec<M, M> {
  readonly empty: () => M
  readonly finish?: ((model: M, context: Context<M>) => M) | undefined
}

/** Grammar specification with a separate typed mutable read state `S` compiled into `M` by `finish`. */
export interface StateSpec<M, S> extends BaseSpec<M, S> {
  readonly init: (context: { readonly front: Readonly<Record<string, unknown>> }) => S
  readonly finish: (state: S, context: Context<S>) => M
}

/** Specification accepted by `Grammar.make`. */
export type Spec<M, S = M> = ModelSpec<M> | StateSpec<M, S>

/** A grammar's brand: an own string key every grammar carries, so a spread keeps it. `Grammar.isGrammar` checks it. */
export const TypeId = "~effect-diagram/grammar/Grammar" as const

/** A grammar's brand, as a type. */
export type TypeId = typeof TypeId

/** A compiled line grammar whose internal read state is encapsulated. */
export interface Grammar<M> {
  /** The brand `Grammar.isGrammar` checks. */
  readonly [TypeId]: TypeId
  readonly keyword: string
  readonly aliases?: ReadonlyArray<string> | undefined
  readonly ignoreCase?: boolean | undefined
  readonly readFront?: FrontReader<M> | undefined
  readonly writeFront?: FrontWriter<M> | undefined
  /** @internal */
  readonly _read: (t: string, s?: Record<string, unknown>, o?: ReadOpts) => ReadOut<M>
  /** @internal */
  readonly _print: (model: M, keyword?: string) => PrintOut
}
