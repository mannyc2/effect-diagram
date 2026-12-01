/**
 * A reader turns some text into a model, and back where the text can hold it: one format's way in for a caller that
 * knows what it reads. Every reader answers the same way: a model, or problems that point into the text, each with
 * its line, column and the line itself. A reader that leaves part of a text out of the model, such as a style the
 * allow-list refuses, says so in `read`, with a warning for each part.
 *
 * @since 0.1.0
 */
import { Result } from "effect"
import * as Problem from "../../model/Problem.ts"

/**
 * What a host lets a text ask for while it's read. A reader that can't tell leaves it to the checks after the read.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type DecodeOptions = Readonly<{
  /** The most edges the text may make, so a reader whose syntax multiplies them, as `a & b --> c & d` does, stops early. */
  maxEdges?: number | undefined
}>

/**
 * A text read: its model, and a warning for each part of the text the model leaves out, at its place where it has one.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Read<Model> = Readonly<{ model: Model; notes: ReadonlyArray<Problem.Problem> }>

/**
 * One format's way between a text and a model: `decode` reads the text, and `encode`, where it has one, writes it
 * back.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export interface Reader<Model> {
  /** What the text is written in: mermaid, json, yaml, toml, json5, svg. */
  readonly format: string
  readonly decode: (text: string, options?: DecodeOptions) => Result.Result<Model, Problem.InvalidDiagram>
  /**
   * The model `decode` gives, with a warning for each part of the text it left out, from a reader that can leave a
   * part out. A format answers with those warnings beside the model, so they reach whoever asked for the text.
   */
  readonly read?: ((text: string, options?: DecodeOptions) => Result.Result<Read<Model>, Problem.InvalidDiagram>) | undefined
  /** The model written back as the text, or why the text can't say it, with the part it can't say. */
  readonly encode?: ((model: Model) => Result.Result<string, Problem.InvalidDiagram>) | undefined
}

/**
 * A reader of whatever model, as a reading keeps the one that read it.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export interface Any {
  readonly format: string
  readonly decode: (text: string, options?: DecodeOptions) => Result.Result<unknown, Problem.InvalidDiagram>
  readonly read?: ((text: string, options?: DecodeOptions) => Result.Result<Read<unknown>, Problem.InvalidDiagram>) | undefined
  readonly encode?: ({ encode(model: unknown): Result.Result<string, Problem.InvalidDiagram> }["encode"]) | undefined
}

/**
 * A reader from its parts.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = <Model>(reader: Reader<Model>): Reader<Model> => reader

/**
 * A failure to read, as the one problem given.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const fail = (problem: Problem.Problem): Result.Result<never, Problem.InvalidDiagram> => Result.fail(Problem.InvalidDiagram.make({ problems: [problem] }))

/**
 * A writer that gives a text for every model, as a reader's `encode`.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const always = <Model>(write: (model: Model) => string) => (model: Model): Result.Result<string, Problem.InvalidDiagram> => Result.succeed(write(model))

/**
 * Why a model isn't written: the text has no way to say a part of it, the one `path` names. A text that left it
 * out would say another diagram, so the writer gives none.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const unwritten = (fields: Readonly<{ path?: string | undefined; what: string; fix: string }>): Problem.InvalidDiagram =>
  Problem.InvalidDiagram.make({
    problems: [Problem.make({
      code: "not-written",
      path: fields.path ?? "",
      what: fields.what,
      why: "The text has no way to say it, and a text that left it out would say another diagram",
      fix: fields.fix
    })]
  })

/**
 * Why a problem in a text matters, where there's nothing more to say of it: the text can't be read until it's fixed.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const UNREAD = "The text can't be read as a diagram until it's fixed"
