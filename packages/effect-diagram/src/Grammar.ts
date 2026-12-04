/**
 * Line grammars that read and write. A grammar is a table of line patterns with typed slots; each pattern says
 * how a matched line changes the model and how a part of the model prints as a line. One table gives a reader,
 * a writer and source spans, so Mermaid readers round-trip by construction.
 *
 * Blocks nest: a read gets a `Context` with the blocks open around its line (each with its slot values and a
 * scratch record the type fills, such as the id it gave the block), and a block may take divider lines that split
 * it (`else`, `and`, `option`). Printing nests too: `rows` returns the model's lines in order with their children,
 * and a block's row is followed by its close line. Lines starting `%%` are comments.
 *
 * Source: d2 (pattern tables with typed slots), s2 (R20: nested blocks, dividers, rows, a grammar's own lines).
 * Effect's own parsers (`effect/encoding`) handle JSON5, JSONC, YAML and TOML; CSV for chart data is in `Data`.
 *
 * @since 1.0.0
 */
import * as Plain from "./internal/grammar.ts"
import type * as Problem from "./Problem.ts"

/** Reports a problem at the line being read or the part being printed. */
export type Report = (problem: Problem.Problem) => void

/**
 * A slot in a pattern: an id, a quoted or bare label, a number, a date, one of some words (whole words only: `opt`
 * does not match `option`), or the rest of the line. A statement too rich for slots (flowchart's `a & b --> c`) is a
 * `Rest` slot that `read` parses itself, reporting through its context at the line's span.
 */
export type Slot =
  | { readonly _tag: "Id" }
  | { readonly _tag: "Label" }
  | { readonly _tag: "Number" }
  | { readonly _tag: "Date"; readonly format?: string | undefined }
  | { readonly _tag: "Word"; readonly of: ReadonlyArray<string> }
  | { readonly _tag: "Rest" }

/** A matched line's slot values, by slot name. */
export type Values = Readonly<Record<string, unknown>>

/** A block open around a line: its slot values, the line it opened on, and scratch the type fills. */
export interface Open<M> {
  readonly block: Block<M>
  readonly values: Values
  readonly line: number
  readonly state: Record<string, unknown>
}

/** What a read gets besides the model and the line's values. */
export interface Context<M> {
  /** The blocks open around the line, outermost first. A block's own lines (open, dividers, close) see it last. */
  readonly blocks: ReadonlyArray<Open<M>>
  /** Scratch for the whole read, for what later lines need (a part named before it exists). */
  readonly state: Record<string, unknown>
  /** Adds a problem; a problem without a span gets the line's. */
  readonly report: Report
  readonly span: Problem.Span
}

/** One line pattern: `"{from:Id} {arrow:Word} {to:Id} : {label:Rest}"`, how it reads, and how it prints. */
export interface Pattern<M> {
  readonly pattern: string
  readonly slots: Readonly<Record<string, Slot>>
  readonly read: (model: M, values: Values, context: Context<M>) => M
  readonly print?: ((model: M, report: Report) => ReadonlyArray<Values>) | undefined
}

/** Lines that open and close a block (`subgraph ... end`, `alt ... else ... end`). */
export interface Block<M> {
  readonly open: Pattern<M>
  readonly close: string
  /** Lines that split the open block into parts: `else` in `alt`, `and` in `par`, `option` in `critical`. */
  readonly dividers?: ReadonlyArray<Pattern<M>> | undefined
  /** Runs when the close line is read, or at the end of the text for a block left open. */
  readonly closed?: ((model: M, context: Context<M>) => M) | undefined
}

/** One printed line: a pattern and its values, and the lines inside it (a block's body, a divider's part). */
export interface Row<M> {
  readonly pattern: Pattern<M>
  readonly values: Values
  readonly children?: ReadonlyArray<Row<M>> | undefined
}

/** A logical line: where it starts (the column when several share a line) and ends, and its text. */
export interface Line {
  readonly line: number
  readonly column?: number | undefined
  readonly endLine: number
  readonly text: string
}

export interface Grammar<M> {
  readonly keyword: string
  /** More header keywords this grammar reads (`xychart-beta` beside `xychart`). */
  readonly aliases?: ReadonlyArray<string> | undefined
  readonly empty: () => M
  readonly patterns: ReadonlyArray<Pattern<M>>
  readonly blocks?: ReadonlyArray<Block<M>> | undefined
  /** Runs once after the last line. */
  readonly finish?: ((model: M, context: Context<M>) => M) | undefined
  /**
   * Cuts text into logical lines (sequence's `;` and `#`). The default runs a line on while a quote or a `{` is
   * open, so quoted labels may span lines, and lets a line end in `;`.
   */
  readonly lines?: ((text: string) => ReadonlyArray<Line>) | undefined
  /** Patterns match in any case (Mermaid's sequence lexer). */
  readonly ignoreCase?: boolean | undefined
  /**
   * Reads one front-matter leaf the core does not take, by its dotted path (`config.sequence.mirrorActors`,
   * `displayMode`), or returns `undefined` to have it reported `lossy` (see `Mermaid.read`).
   */
  readonly readFront?: ((model: M, path: string, value: unknown, report: Report) => M | undefined) | undefined
  /**
   * The inverse of `readFront`: the front matter to write, nested. `Mermaid.write` adds `layout:` and `look:` unless
   * this returns them itself: what its lines do not carry (a direction in the header, a style as a `style` line).
   */
  readonly writeFront?: ((model: M) => Readonly<Record<string, unknown>>) | undefined
  /**
   * The model's lines in order, nested (a block's body and its dividers' parts as children), reporting what the text
   * cannot hold; in place of the patterns' `print`s, so sections, tasks and clicks interleave.
   */
  readonly rows?: ((model: M, report: Report) => ReadonlyArray<Row<M>>) | undefined
}

export const make = <M>(grammar: Grammar<M>): Grammar<M> => grammar

/**
 * Reads text; each problem has a span. A `%%{init}%%` line is a comment here: `Mermaid.read` applies it. The read's
 * `Context.state` starts empty here; through `Mermaid.read` it starts with the front matter at the key
 * `mermaid/front`, the directives' config merged under its `config`, so a line can depend on it (gitGraph's
 * `mainBranchName`). Plain.
 */
export const read: <M>(
  grammar: Grammar<M>
) => (text: string) => { readonly model: M; readonly problems: ReadonlyArray<Problem.Problem> } = Plain.read

/**
 * Prints a model: its `rows` nested and indented, each block followed by its close line, or else each pattern's
 * `print` in table order. Returns what they reported. Plain.
 */
export const print: <M>(
  grammar: Grammar<M>
) => (model: M) => { readonly text: string; readonly problems: ReadonlyArray<Problem.Problem> } = Plain.print
