/**
 * The contract's handlers: each request answered from its text, read once through `Format.read` with the
 * formats its caller provides, within its limits, and drawn once, with what `Answers.ts` gives, by the drawer of the
 * context the layer is built in, so a font provided around it is the one every answer measures with. A caller
 * provides the formats, its default for a text none of them recognizes and the types they read with: the MCP server
 * provides every format and type, with Mermaid as its default.
 */
import { Effect, Option, Result, Schema } from "effect"
import { Diff, Drawer, Format, type Mark, Part, Picture as PictureNs, Problem, Svg, type Type } from "effect-diagram"
import { Drag } from "effect-diagram/drag"
import * as Types from "effect-diagram/types"
import * as Answers from "./Answers.ts"
import { Diagrams, type Source } from "../../rpc/Diagrams.ts"

type Picture = Mark.Picture
const { listed } = PictureNs

/**
 * The diagram a source names, its text's one or the one `index` picks, and what its text's reading found: what kept
 * any of it from being read, and what its reader left out of that diagram, not of the text's others.
 */
const read = (source: Source): Effect.Effect<Readonly<{ entry?: Format.Entry; problems: ReadonlyArray<Problem.Problem> }>, never, Format.Formats> =>
  Format.read(source).pipe(
    Effect.catchTag("LoadError", (error) => Effect.succeed<Format.Found>({ entries: [], problems: [Problem.notLoaded(error)] })),
    Effect.map((found) =>
      Result.match(Format.entryAt(found, source.index ?? 0), {
        onSuccess: (entry) => ({ entry, problems: [...Problem.errors(found.problems), ...(entry.notes ?? [])] }),
        onFailure: (problems) => ({ problems })
      })
    )
  )

type Drawn = Readonly<{ type?: string; problems: ReadonlyArray<Problem.Problem>; picture?: Picture }>

/**
 * The diagram a source names, drawn as `Answers.drawn` draws it: its type, every problem found, and its picture,
 * where none of them is an error.
 */
const drawn = (drawer: Drawer.Drawer, source: Source & Readonly<{ room?: Type.Room | undefined; step?: number | undefined; pin?: string | undefined }>): Effect.Effect<Drawn, never, Format.Formats> =>
  Effect.map(read(source), ({ entry, problems }): Drawn => {
    if (entry === undefined) return { problems }
    const found = Answers.drawn(drawer, entry, source)
    const answer = { type: entry.type.name, problems: [...problems, ...found.problems] }
    return found.picture === undefined ? answer : { ...answer, picture: found.picture }
  })

/** A picture as an SVG document on the page's background, light unless another theme is asked, with its size. */
const svgOf = (picture: Picture, theme: Svg.Options["theme"]) => ({
  svg: Svg.render(picture, { theme: theme ?? "light", background: "bg", padding: 8 }),
  width: picture.width,
  height: picture.height
})

/** The problem where no type read here has the name asked for. */
const unknownType = (type: string, names: ReadonlyArray<string>): Problem.Problem => Problem.make({
  code: "unknown-type",
  what: `No type of diagram called "${type}" is drawn here`,
  why: "A type's Schema is what its models are written against",
  fix: Option.match(Problem.closest(type, names), { onNone: () => "Name one of the types types lists", onSome: (near) => `Name "${near}"` })
})

/** The type a name names, from the types the caller provides: none where no type has the name, or the problem where it didn't load. */

const jsonSchemaOf = (model: Schema.Top) => Schema.toJsonSchemaDocument(model, { onExcessProperty: "error", includeAnnotationKey: (key) => Part.ANNOTATIONS.has(key) })
export const moduleOf = /* @__PURE__ */ Effect.fnUntraced(function*(name: string): Effect.fn.Return<Result.Result<Option.Option<Type.AnyModule>, Problem.Problem>, never, Types.Types> {
  const lookup = yield* Types.Types
  return yield* Effect.result(Effect.mapError(lookup.get(name), (error) => Problem.notLoaded(error)))
})

const NOTHING_EITHER = "Nothing is wrong with either diagram."

export const make = Effect.map(Drawer.make, (drawer) => Diagrams.of({
  types: () =>
    Effect.zipWith(Format.Formats, Types.Types, (installed, lookup) => ({
      types: lookup.names,
      formats: installed.formats.map((format) => format.name)
    })),

  check: (payload) =>
    Effect.map(read(payload), ({ entry, problems }) => {
      if (entry === undefined) return { problems, report: Answers.report([["text", problems]]) }
      const all = [...problems, ...Answers.problemsOf(drawer, entry, payload.room)]
      return { type: entry.type.name, problems: all, report: Answers.report([["text", all]]) }
    }),

  draw: (payload) => Effect.map(drawn(drawer, payload), ({ picture, ...answer }) => (picture === undefined ? answer : { ...answer, ...svgOf(picture, payload.theme) })),

  look: (payload) =>
    Effect.map(drawn(drawer, payload), ({ picture, ...answer }) => ({
      ...answer,
      ...(picture === undefined ? {} : svgOf(picture, payload.theme)),
      report: Answers.report([["text", answer.problems]])
    })),

  marks: (payload) =>
    Effect.map(drawn(drawer, payload), ({ picture, ...answer }) =>
      picture === undefined ? answer : { ...answer, ...(picture.title === undefined ? {} : { title: picture.title }), width: picture.width, height: picture.height, marks: listed(picture) }
    ),

  sheet: (payload) =>
    Effect.map(read(payload), ({ entry, problems }) => {
      if (entry === undefined) return { problems, report: Answers.report([["text", problems]]) }
      const found = Answers.checked(drawer, entry)
      const answer = { type: entry.type.name, problems: [...problems, ...found.problems] }
      const report = Answers.report([["text", answer.problems]])
      return found.picture === undefined ? { ...answer, report } : { ...answer, ...svgOf(Answers.sheetOf(drawer, entry, payload.rooms ?? [], payload.forms), payload.theme), report }
    }),

  diff: ({ before, after, theme, ...source }) =>
    Effect.zipWith(
      drawn(drawer, { ...source, text: before }),
      drawn(drawer, { ...source, text: after }),
      (was, is) => {
        const answer = {
          ...(is.type === undefined ? {} : { type: is.type }),
          before: was.problems,
          after: is.problems,
          report: Answers.report([["before", was.problems], ["after", is.problems]], NOTHING_EITHER)
        }
        if (was.picture === undefined || is.picture === undefined) return answer
        const plan = Diff.plan(was.picture, is.picture)
        return { ...answer, words: Diff.words(plan), changes: Diff.changes(plan), ...svgOf(Diff.picture(plan), theme) }
      },
      { concurrent: true }
    ),

  choices: Effect.fnUntraced(function*(payload) {
    const { entry, problems } = yield* read(payload)
    if (entry === undefined) return { problems }
    const found = Answers.checked(drawer, entry, payload.room)
    const answer = { type: entry.type.name, problems: [...problems, ...found.problems] }
    if (found.picture === undefined) return answer
    const module = Result.flatMap(yield* moduleOf(entry.type.name), (each) => Result.fromOption(each, () => Answers.noType(entry.type.name)))
    if (Result.isFailure(module)) return { ...answer, problems: [...answer.problems, module.failure] }
    const chosen = Answers.choicesOf(drawer, module.success, entry, found.picture, payload.part, payload.room)
    if (Result.isFailure(chosen)) return { ...answer, problems: [...answer.problems, chosen.failure] }
    const listing = chosen.success
    const shown = {
      ...answer,
      choices: listing.choices.map((choice, index) => ({ number: index + 1, label: choice.label, changes: choice.changes })),
      ...(listing.slides.length === 0 ? {} : { slides: listing.slides.map(({ path, least, most }) => ({ path: Problem.pathOf(path), ...(least === undefined ? {} : { least }), ...(most === undefined ? {} : { most }) })) }),
      left: listing.left,
      svg: Svg.render(Drag.sheet(listing.picture, listing.choices), { theme: payload.theme ?? "light", background: "bg", padding: 8 })
    }
    if (payload.pick === undefined) return shown
    const picked = listing.choices[payload.pick - 1]
    if (picked === undefined) return { ...shown, problems: [...shown.problems, Answers.noChoice(payload.part, listing.choices.length, payload.pick)] }
    return Result.match(Answers.textOf(entry, picked.state), {
      onFailure: (why) => ({ ...shown, problems: [...shown.problems, ...why] }),
      onSuccess: (text) => ({ ...shown, text })
    })
  }),

  describe: (payload) =>
    Effect.map(read(payload), ({ entry, problems }) => (entry === undefined ? { problems } : { type: entry.type.name, markdown: entry.type.describe(entry.model), problems })),

  fix: Effect.fnUntraced(function*(payload) {
    const { entry, problems } = yield* read(payload)
    if (entry === undefined) return { made: 0, left: problems }
    // What the reading found is left too, whatever else is: no change reaches a part a reader left out, and the text
    // written back leaves it out.
    const module = yield* moduleOf(entry.type.name)
    if (Result.isFailure(module)) return { type: entry.type.name, made: 0, left: [...problems, module.failure] }
    const done = Answers.fixed(drawer, module.success, entry)
    const left = [...problems, ...done.left]
    return Result.match(Answers.textOf(entry, done.model), {
      onFailure: (why) => ({ type: entry.type.name, made: done.made, left: [...left, ...why] }),
      onSuccess: (text) => ({ type: entry.type.name, text, made: done.made, left })
    })
  }),

  schema: Effect.fnUntraced(function*({ type }) {
    const { names } = yield* Types.Types
    return Result.match(yield* moduleOf(type), {
      onFailure: (problem) => ({ problems: [problem] }),
      onSuccess: Option.match({ onNone: () => ({ problems: [unknownType(type, names)] }), onSome: (module) => ({ schema: jsonSchemaOf(module.Model), problems: [] }) })
    })
  })
}))

export const layer = Diagrams.toLayer(make)
