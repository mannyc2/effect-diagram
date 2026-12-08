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
import * as Plain from "./internal/formats/grammar.ts"
import type * as Problem from "./Problem.ts"

/** Reports a problem at the line being read or the part being printed. */
export type Report = (problem: Problem.Problem) => void

/** A slot in a pattern: id, label, number, date, whole-word enum, or the rest of the line. */
// dprint-ignore: compact union
export type Slot =
  | { readonly _tag: "Id" } | { readonly _tag: "Label" } | { readonly _tag: "Number" }
  | { readonly _tag: "Date"; readonly format?: string | undefined }
  | { readonly _tag: "Word"; readonly of: ReadonlyArray<string> } | { readonly _tag: "Rest" }

/** A matched line's slot values, by slot name. */
export type Values = Readonly<Record<string, unknown>>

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
  readonly print?: ((model: S, report: Report) => ReadonlyArray<Values>) | undefined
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
  readonly read: (model: M, value: unknown, report: Report) => M | undefined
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

type FrontReader<M> = (model: M, path: string, value: unknown, report: Report) => M | undefined
type FrontWriter<M> = (model: M) => Readonly<Record<string, unknown>>
type ReadOut<M> = { readonly model: M; readonly problems: ReadonlyArray<Problem.Problem> }
type PrintOut = { readonly text: string; readonly problems: ReadonlyArray<Problem.Problem> }
type ReadOpts = { readonly ignoreCase?: boolean | undefined; readonly keywords?: ReadonlyArray<string> | undefined }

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

/** A compiled line grammar whose internal read state is encapsulated. */
export interface Grammar<M> {
  readonly keyword: string
  readonly aliases?: ReadonlyArray<string> | undefined
  readonly ignoreCase?: boolean | undefined
  readonly readFront?: FrontReader<M> | undefined
  readonly writeFront?: FrontWriter<M> | undefined
  /** @internal */
  readonly _read: (t: string, s?: Record<string, unknown>, o?: ReadOpts) => ReadOut<M> & {
    readonly spans: Map<string, Array<Problem.Span>>
  }
  /** @internal */
  readonly _print: (model: M, keyword?: string) => PrintOut
}

export function make<M>(spec: ModelSpec<M>): Grammar<M>
export function make<M, S>(spec: StateSpec<M, S>): Grammar<M>
export function make<M, S>(spec: Spec<M, S>): Grammar<M> {
  return Plain.make(spec)
}

/** Reads text; each problem has a span. Plain. */
export const read = <M>(grammar: Grammar<M>) => (text: string): ReadOut<M> => {
  const { model, problems } = Plain.read(grammar)(text)
  return { model, problems }
}

/** Prints a model via `write` (or each pattern's `print` in table order). Plain. */
export const print: <M>(grammar: Grammar<M>) => (model: M) => PrintOut = Plain.print
