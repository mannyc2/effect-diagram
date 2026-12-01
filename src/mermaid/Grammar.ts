/**
 * One of Mermaid's kinds: a grammar that reads Mermaid's text into the model of the type it holds, and writes the
 * model back where Mermaid can say it. Each of `src/mermaid`'s kinds exports one as `grammar`, and Mermaid's
 * tables find them there, so no type knows Mermaid and no list of kinds is kept by hand.
 *
 * Also how a grammar reads, as Mermaid reads it: front matter, directives and comments blanked with every line
 * where it was, the type its first line names checked, and each entity code hidden as Mermaid hides it. A grammar
 * answers with a model or a failure, and the failure is put at the line and column the author wrote, however the
 * codes hidden moved the text the grammar read.
 */
import { Option, Result } from "effect"
import type * as Type from "../draw/Type.ts"
import * as Limits from "../draw/Limits.ts"
import * as Problem from "../model/Problem.ts"
import * as Reader from "../internal/model/Reader.ts"
import * as Sanitize from "../internal/picture/Sanitize.ts"
import { encodeEntities, writtenCodes } from "../internal/mermaid/Codes.ts"
import { type Edit, inputOffset, type Place, placing } from "./Edits.ts"
import type { Name } from "../types/index.ts"
import * as Source from "./Source.ts"

export type { Place } from "./Edits.ts"

/**
 * One of Mermaid's kinds: its grammar, which reads the text into the type it holds and writes it back.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export interface Grammar<Model> extends Reader.Reader<Model> {
  /** The type the text is read into. */
  readonly type: Type.Type<Model>
  /**
   * The names Mermaid reports the kind by, each with the start of a first line that names it, tried in order, so
   * the flowchart's `flowchart-elk` comes before its `graph` and `flowchart`.
   */
  readonly keywords: ReadonlyArray<readonly [string, RegExp]>
}

/** Any of Mermaid's grammars, whatever its model. */
export interface Any extends Reader.Any {
  readonly type: Type.Any
  readonly keywords: ReadonlyArray<readonly [string, RegExp]>
}

/** A grammar whose reader says what it left out of a text beside the model: its `read` is there to call. */
export type Reading<Model> = Grammar<Model> & Readonly<{ read: NonNullable<Grammar<Model>["read"]> }>

/** A grammar from the type it reads into and its reader's functions, with its `read` where it is given one. */
export const make = <Model, Given extends Omit<Grammar<Model>, "format">>(grammar: Given & Omit<Grammar<Model>, "format">): NoInfer<Given> & Grammar<Model> => ({ ...grammar, format: "mermaid" })

/** Why a text can't be read, in Mermaid's words. */
export type Failure = Readonly<{
  what: string
  /** Where the text is wrong. A failure with no place is put at the line that names the type. */
  at?: Place | undefined
  /** What kind of failure it is where it isn't one of syntax: what the text says doesn't hold together, or it makes more edges than the limit it was read with. */
  code?: "meaning" | "too-many-edges" | undefined
  /** Why it keeps the text from being read, and what to do, where the kind's own words don't say it, as for a limit, whose words are the limits'. */
  why?: string | undefined
  fix?: string | undefined
}>

/** What a grammar is given beside the text it reads. */
export type Context = Readonly<{
  /** The title the front matter gives. */
  title: string | undefined
  source: Source.Source
  /** Where an offset into the text the grammar reads is in the author's text. */
  place: (at: number) => Place
  /** The offset in the author's text, with a line end after it, of an offset into the text the grammar reads. */
  offset: (at: number) => number
}>

/** A type's grammar: the text it is given read as a model, or why it can't be. */
export type Parse<Model> = (text: string, context: Context) => Result.Result<Model, Failure>

/**
 * The style a `style` or `classDef` statement's parts give, each part split at its commas, as Mermaid's class, state
 * and use case readers split them.
 */
export const styleOf = (parts: ReadonlyArray<string>): Readonly<Record<string, string>> => Sanitize.style(parts.flatMap((part) => part.split(","))).style

/** Where an offset is in a text a grammar reads as it was written. */
export const placeIn = (text: string): ((at: number) => Place) => placing(text, text, (at) => at)

/** Why each kind of failure keeps a text from being read, and what to do about it, where the failure doesn't say. */
const KINDS = {
  syntax: { why: Reader.UNREAD, fix: "Fix the line it points at, as the message says" },
  meaning: { why: "What it says doesn't hold together", fix: "Change what the message names" }
}

// Mermaid's words may quote the text read, and Pele writes each code hidden in it back as the author wrote it.
const problemOf = (failure: Failure, source: Source.Source): Problem.Problem => {
  const code = failure.code ?? "syntax"
  const kind = code === "meaning" ? KINDS.meaning : KINDS.syntax
  return Problem.make({
    code,
    what: writtenCodes(failure.what).replace(/\s+/g, " "),
    why: failure.why ?? kind.why,
    fix: failure.fix ?? kind.fix,
    at: failure.at === undefined ? Problem.atLine(source.original, source.firstLine) : { ...Problem.atLine(source.original, failure.at.line), column: failure.at.column }
  })
}

/** The text read by the grammar of the type its first line must name, or the problem that keeps it from being read. */
export const read = <Model>(text: string, type: Name, parse: Parse<Model>): Result.Result<Model, Problem.InvalidDiagram> => {
  const source = Source.read(text)
  const found = Source.detect(text)
  if (!Option.exists(found, (each) => each.type === type)) {
    return Reader.fail(Problem.make({
      code: "wrong-type",
      what: Option.match(found, { onNone: () => "No diagram type is named on the first line", onSome: (each) => `The first line names a ${each.type} diagram, not a ${type} one` }),
      why: Reader.UNREAD,
      fix: `Start the text with the line that names a ${type} diagram`,
      at: Problem.atLine(source.original, source.firstLine)
    }))
  }
  // The grammar reads the text from its first line that isn't blank, as Mermaid's does once its front matter
  // and comments are gone, with each code hidden. What hiding them changed leads a place back to the author's.
  const skipped = source.text.lastIndexOf("\n", source.text.search(/\S/)) + 1
  const steps: Array<Array<Edit>> = []
  const parsed = encodeEntities(source.text.slice(skipped), steps) + "\n"
  const offset = (at: number): number => skipped + inputOffset(steps, at)
  const place = placing(parsed, source.original + "\n", offset)
  return Limits.guarded(() =>
    Result.mapError(parse(parsed, { title: source.title, source, place, offset }), (failure) => Problem.InvalidDiagram.make({ problems: [problemOf(failure, source)] }))
  )
}
