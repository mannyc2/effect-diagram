/** The grammar types `Grammar` shares with its reader and writer (`./grammar.ts`); `Grammar` re-exports them. */
import type * as Problem from "@effect-diagram/doc/Problem"

/** Reports a problem at the line being read or the part being printed. */
export type Report = (problem: Problem.Problem) => void

/**
 * A slot in a pattern: id, label, number, date, whole-word enum, or the rest of the line; or one of the intra-line codecs:
 *
 * - `Quoted`: a double-quoted string, its `\x` escapes undone (`x` as `escapes` maps it, else itself).
 * - `Meta`: `@{ key: value, … }` metadata, as its pairs (a value quoted `"…"` or `'…'`, or up to the next comma).
 * - `Shape`: a bracketed text, the brackets one of `of`'s pairs (`{ round: ["(", ")"] }`), as `{ shape, text }`.
 * - `List`: text cut at each `sep` (`,` unless given) outside double quotes, each piece trimmed.
 * - `Arrow`: one of `of`'s tokens (`{ "-->": "solid" }`), as what it stands for; the longest token first.
 *
 * A `{name:Tag}` in a pattern's text takes the tags that need no table: `Id`, `Label`, `Number`, `Date`, `Rest`,
 * `Quoted`, `Meta` and `List`. Any other tag there is no slot, and `Grammar.make` refuses the grammar.
 */
// dprint-ignore: compact union
export type Slot =
  | { readonly _tag: "Id" } | { readonly _tag: "Label" } | { readonly _tag: "Number" }
  | { readonly _tag: "Date"; readonly format?: string | undefined }
  | { readonly _tag: "Word"; readonly of: ReadonlyArray<string> } | { readonly _tag: "Rest" }
  | { readonly _tag: "Quoted"; readonly escapes?: Readonly<Record<string, string>> | undefined }
  | { readonly _tag: "Meta" }
  | { readonly _tag: "Shape"; readonly of: Readonly<Record<string, readonly [open: string, close: string]>> }
  | { readonly _tag: "List"; readonly sep?: string | undefined }
  | { readonly _tag: "Arrow"; readonly of: Readonly<Record<string, string>> }

/** The tags a pattern's text may name inline, `{name:Tag}`: the slots that need no table. */
export const INLINE = ["Id", "Label", "Number", "Date", "Rest", "Quoted", "Meta", "List"] as const

/** A `Shape` slot's value: the shape its brackets name, and the text inside them. */
export type Shaped = { readonly shape: string; readonly text: string }

/**
 * A slot's value: a `Number` slot's a number, a `List`'s its pieces, a `Meta`'s its pairs, a `Shape`'s a `Shaped`, every
 * other slot's its text.
 */
export type Value = string | number | ReadonlyArray<string> | Readonly<Record<string, string>>

/** A matched line's slot values, by slot name (`Grammar.text`, `list`, `meta` and `shaped` read one typed). */
export type Values = Readonly<Record<string, Value>>

/** Options accepted by `Context.fail`. */
export interface FailOptions {
  readonly span?: Problem.Span | undefined
  readonly code?: Problem.Code | undefined
  readonly fix?: Problem.Problem["fix"] | undefined
}

/** The scope of a grammar's blocks when it keeps none. */
export type NoScope = Readonly<Record<never, never>>

/** A block's scope as it fills: each of `B`'s fields, writable and unset until a line sets it. */
export type Scoped<B> = { -readonly [K in keyof B]?: B[K] }

/**
 * A block open around a line: its slot values, the line it opened on, and its `scope`: the scratch a grammar keeps
 * while the block is open (its id, the ids read inside it), typed by the grammar's `B` and empty when it opens.
 */
export interface Open<S, B = NoScope> {
  readonly block: Block<S, B>
  readonly values: Values
  readonly line: number
  readonly scope: Scoped<B>
}

/** What a read gets besides the state and the line's values. */
export interface Context<S, B = NoScope> {
  /** The open blocks, outermost first. */
  readonly blocks: ReadonlyArray<Open<S, B>>
  /** The innermost open block's scope, to read and write; outside every block, a fresh one nothing keeps. */
  readonly scope: Scoped<B>
  /** `key` in the scope of the innermost open block that has it set, past the innermost `skip` blocks. */
  readonly enclosing: <K extends keyof B>(key: K, skip?: number) => B[K] | undefined
  /** The read's own scratch, shared by every line: `mermaid/front` holds the front matter. */
  readonly state: Record<string, unknown>
  readonly front: Readonly<Record<string, unknown>>
  readonly report: Report
  readonly fail: (message: string, options?: FailOptions) => void
  readonly track: (collection: string, index: number, span?: Problem.Span) => void
  readonly span: Problem.Span
}

/** One line pattern: `"{from:Id} {arrow:Word} {to:Id} : {label:Rest}"`, how it reads, and optionally how it prints. */
export interface Pattern<S, B = NoScope> {
  readonly pattern: string
  readonly slots?: Readonly<Record<string, Slot>> | undefined
  readonly read: (state: S, values: Values, context: Context<S, B>) => S | void
  /**
   * The values to print the pattern with, one line each, for a `ModelSpec` grammar without `write` (`S` is then the
   * model): the header and each pattern in table order, then each block's open line and its close. Values print as
   * written, unquoted, and block bodies and dividers do not print, so only a flat grammar round-trips this way; every
   * built-in type writes its text with `write` instead.
   */
  readonly print?: ((model: S, report: Report) => ReadonlyArray<Readonly<Record<string, unknown>>>) | undefined
}

/**
 * Lines that open and close a block (`subgraph ... end`, `alt ... else ... end`, `note ... end note`). While it is
 * open, its patterns see its scope as `cx.scope` (`Open.scope`).
 */
export interface Block<S, B = NoScope> {
  readonly open: Pattern<S, B>
  readonly close: string
  readonly dividers?: ReadonlyArray<Pattern<S, B>> | undefined
  readonly body?: ReadonlyArray<Pattern<S, B>> | undefined
  readonly closed?: ((state: S, context: Context<S, B>) => S | void) | undefined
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

/** Shared fields for `Grammar.make` specifications; `B` types each open block's scope. */
export interface BaseSpec<M, S, B = NoScope> {
  readonly keyword: string
  readonly aliases?: ReadonlyArray<string> | undefined
  readonly header?: Pattern<S, B> | undefined
  readonly patterns: ReadonlyArray<Pattern<S, B>>
  readonly blocks?: ReadonlyArray<Block<S, B>> | undefined
  readonly lines?: ((text: string) => ReadonlyArray<Line>) | undefined
  readonly ignoreCase?: boolean | undefined
  readonly front?: FrontSpec<M> | undefined
  readonly readFront?: FrontReader<M> | undefined
  readonly writeFront?: FrontWriter<M> | undefined
  readonly write?: ((model: M, writer: Writer, report: Report) => void) | undefined
}

/** Grammar specification whose read state is the model `M` itself. */
export interface ModelSpec<M, B = NoScope> extends BaseSpec<M, M, B> {
  readonly empty: () => M
  readonly finish?: ((model: M, context: Context<M, B>) => M) | undefined
}

/** Grammar specification with a separate typed mutable read state `S` compiled into `M` by `finish`. */
export interface StateSpec<M, S, B = NoScope> extends BaseSpec<M, S, B> {
  readonly init: (context: { readonly front: Readonly<Record<string, unknown>> }) => S
  readonly finish: (state: S, context: Context<S, B>) => M
}

/** Specification accepted by `Grammar.make`. */
export type Spec<M, S = M, B = NoScope> = ModelSpec<M, B> | StateSpec<M, S, B>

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
