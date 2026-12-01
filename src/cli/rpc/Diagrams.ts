/**
 * The contract: every question the library answers about a diagram's text, as one `RpcGroup`. The MCP server and
 * the command line are its projections: each request is a tool and a command by its tag, the tool titled and
 * described by its annotations and the command listed by its title, and each takes its payload's fields, decoded by
 * the Schemas here. `Handlers.ts` answers each request from a text, read once with the formats its caller provides,
 * through `Format.read`, within its limits, with what `Answers.ts` gives, and the command line answers each
 * diagram of its files with the same functions and reads them with the same formats.
 *
 * A text's length is capped by `Limits`, as every read is, and not here: a text past it is a `too-long` problem.
 */
import { Context, Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { type Format, type Picture, Problem as ProblemNs } from "effect-diagram"
import { Json, Json5, Markdown, Toml, Yaml } from "effect-diagram/formats"
import { all as Mermaid } from "effect-diagram/mermaid"
import type * as Types from "effect-diagram/types"

const Problem = ProblemNs.Problem
type ListedMark = Picture.Listed

/** A rectangle in drawing pixels: its top-left corner and size. */
export const Box = Schema.Struct({ x: Schema.Finite, y: Schema.Finite, width: Schema.Finite, height: Schema.Finite })

/**
 * The formats the command line and the MCP server read, in the order a text that names none tries them, the data
 * formats reading with the `Types` the two provide, every type. The names `format` takes, and the extensions a
 * folder is read for, are read from here.
 */
export const FORMATS: ReadonlyArray<Format.Format<Types.Types>> = [Markdown, Mermaid, Json, Json5, Yaml, Toml]

/** The formats' names: what a request's `format` takes. */
export const NAMES: ReadonlyArray<string> = FORMATS.map((format) => format.name)

/**
 * What a request does and answers, as a tool's description.
 *
 * @stability unstable
 * @category services
 * @since 0.1.0
 */
export const Summary = Context.Reference<string>("effect-diagram/rpc/Summary", { defaultValue: () => "" })

/**
 * A request's name in a few words: its tool's title, and what the command line lists its command by.
 *
 * @stability unstable
 * @category services
 * @since 0.1.0
 */
export const Title = Context.Reference<string>("effect-diagram/rpc/Title", { defaultValue: () => "" })

/**
 * Whether a request's answer is a drawing to look at, which the MCP server gives as an image beside its words.
 *
 * @stability unstable
 * @category services
 * @since 0.1.0
 */
export const Image = Context.Reference<boolean>("effect-diagram/rpc/Image", { defaultValue: () => false })

// ---------------------------------------------------------------- what a request takes

export const FormatName = Schema.Literals(NAMES).annotate({
  description: "What the text is written in. Left out, a text with a ```mermaid block is Markdown, one that opens with a brace is JSON, and anything else is Mermaid"
})

const Text = Schema.String.annotate({ description: "The diagram's text: Mermaid, Markdown with ```mermaid blocks, or a model as JSON, JSON5, YAML or TOML" })

export const TypeName = Schema.String.check(Schema.isMaxLength(64)).annotate({
  description: "The type of diagram a JSON, JSON5, YAML or TOML text holds, such as flowchart or sequence. Left out, the one type whose Schema the text fits"
})

const Index = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)).annotate({ description: "Which diagram in a Markdown text, counting from 0. The first when left out" })

/** A width to draw at, in pixels. */
export const Room = Schema.Finite.check(Schema.isGreaterThanOrEqualTo(120), Schema.isLessThanOrEqualTo(4000)).annotate({
  description: "The room the drawing has across, in pixels, such as 390 for a phone. A type that can draw narrower does"
})

/** The room a drawing has: a width, or a width and a height. */
export const Area = Schema.Union([Room, Schema.Struct({ width: Room, height: Room })]).annotate({
  description: "The room the drawing has, in pixels: a width, such as 390 for a phone, or a width and a height, such as { width: 1920, height: 1080 } for a slide. A type that can draw narrower does, and a flowchart takes a drawing that fits both where one does"
})

/** An SVG's colours, as `Svg.render` takes them. */
export const Theme = Schema.Literals(["light", "dark", "auto", "none"]).annotate({
  description: "light or dark write their colours into the SVG; auto follows the reader's system, and none leaves them to the page's stylesheet. light when left out"
})

const ImageTheme = Schema.Literals(["light", "dark"]).annotate({ description: "The drawing's colours. light when left out" })

/** A step of a diagram, counted from 1. Which steps it has is its type's to say, so a step it lacks is a problem, not a refusal. */
export const Step = Schema.Int.annotate({ description: "The step to show, counted from 1, with the rest faded as a reader's board fades it. A type that names no steps has none" })

/** A mark to pin, by its id. */
export const Pin = Schema.String.check(Schema.isMaxLength(512)).annotate({
  description: "A mark to show pinned, by its id as marks lists them, such as node:queue, with what has no tie to it faded"
})

/** A part a drag can move, by its mark's id. */
export const Part = Schema.String.check(Schema.isMaxLength(512)).annotate({
  description: "The part, by its mark's id as marks lists them: a flowchart's node as node:queue, a line as edge:site>usps, a pie's slice as slice:Dogs"
})

/** A choice, by its number. Which numbers there are is the part's to say, so one it lacks is a problem, not a refusal. */
export const Pick = Schema.Int.annotate({ description: "The choice to make, by its number" })

/** Widths to draw a contact sheet at. */
export const Rooms = Schema.Array(Room).check(Schema.isMaxLength(6)).annotate({ description: "Widths to draw it at, in pixels, a row of the sheet each, such as [390, 768]. Its own width when left out" })

/** Whether a contact sheet draws a diagram's forms by room in place of its steps. */
export const Forms = Schema.Boolean.annotate({
  description: "true to draw it in each of its type's forms by room in place of its steps, a cell each, named with the widths it's the first to hold in; a type with none gives one cell. Its steps when left out"
})

/** No payload: an object with no keys, since a tool's arguments are an object. */
const Nothing = Schema.Record(Schema.String, Schema.Never)

/** A text and what is known of it. */
const source = {
  text: Text,
  format: Schema.optionalKey(FormatName),
  type: Schema.optionalKey(TypeName),
  index: Schema.optionalKey(Index)
}

export type Source = Readonly<{ text: string; format?: string | undefined; type?: string | undefined; index?: number | undefined }>

// ---------------------------------------------------------------- what a request answers

const Problems = Schema.Array(Problem)

const typed = { type: Schema.optionalKey(Schema.String.annotate({ description: "The type of diagram the text was read as" })) }

const sized = { width: Schema.optionalKey(Schema.Finite), height: Schema.optionalKey(Schema.Finite) }

const Svg = Schema.String.annotate({ description: "The SVG document" })

const Report = Schema.String.annotate({ description: "The problems as the command line prints them, each with its line and a caret under its column, or that nothing is wrong" })

/** A mark as `marks` gives it and `draw` writes it to a .json, with no image to look at. */
export const Listed: Schema.Codec<ListedMark> = Schema.Struct({
  id: Schema.String,
  role: Schema.String,
  box: Box.annotate({ description: "The box the mark takes on the page, in pixels from the drawing's top left" }),
  words: Schema.optionalKey(Schema.String.annotate({ description: "The words the mark draws" })),
  opacity: Schema.optionalKey(Schema.Finite.annotate({ description: "How much of the mark shows, where that's less than all, as a step or a pin fades it" }))
})

const Pictured = Schema.Struct({ ...typed, svg: Schema.optionalKey(Svg), ...sized, problems: Problems, report: Report })

const Changes = Schema.Struct({
  came: Schema.Array(Schema.String),
  went: Schema.Array(Schema.String),
  moved: Schema.Array(Schema.Struct({ id: Schema.String, right: Schema.Finite, down: Schema.Finite })),
  changed: Schema.Array(Schema.String)
})

// ---------------------------------------------------------------- the requests

/** A request's title and summary, for the tool that projects it, and whether it answers with a drawing to look at. */
const about = (title: string, summary: string, image = false): Context.Context<never> =>
  Context.make(Title, title).pipe(Context.add(Summary, summary), Context.add(Image, image))

const NEEDS_PNG = "Needs the optional @resvg/resvg-js package"

/**
 * The contract, as one `RpcGroup`: each request the library answers about a diagram's text, with its payload, its
 * answer, and the title and summary its tool and its command show.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export const Diagrams = RpcGroup.make(
  Rpc.make("types", { payload: Nothing, success: Schema.Struct({ types: Schema.Array(Schema.String), formats: Schema.Array(Schema.String) }) }).annotateMerge(about("List the types of diagram", "Every type of diagram drawn here, and every format a text can be written in.")),
  Rpc.make("check", { payload: { ...source, room: Schema.optionalKey(Area) }, success: Schema.Struct({ ...typed, problems: Problems, report: Report }) }).annotateMerge(about("Check a diagram", "Everything wrong with a diagram: what keeps its text from being read, what its model says wrong, and what its drawing shows, such as words that overlap or a press target too small. Each problem has a fix, and `change` where the fix is one obvious edit: a JSON Patch operation, an add, remove or replace at a JSON pointer into the diagram's model.")),
  Rpc.make("draw", {
    payload: { ...source, room: Schema.optionalKey(Area), theme: Schema.optionalKey(Theme), step: Schema.optionalKey(Step), pin: Schema.optionalKey(Pin) },
    success: Schema.Struct({ ...typed, svg: Schema.optionalKey(Svg), ...sized, problems: Problems })
  }).annotateMerge(about("Draw a diagram", "A diagram drawn as an SVG document, with Geist's widths for its words, at a step or with a mark pinned where one is given, and the problems found. A diagram with an error isn't drawn: check it and fix it first.")),
  Rpc.make("look", {
    payload: { ...source, room: Schema.optionalKey(Area), theme: Schema.optionalKey(ImageTheme), step: Schema.optionalKey(Step), pin: Schema.optionalKey(Pin) },
    success: Pictured
  }).annotateMerge(about("Look at a diagram", `A diagram drawn as a PNG image, to see what it looks like, at a step or with a mark pinned where one is given, with the problems found as text. A diagram with an error isn't drawn: check it and fix it first. ${NEEDS_PNG}; draw gives the same drawing as SVG text without it.`, true)),
  Rpc.make("marks", {
    payload: { ...source, room: Schema.optionalKey(Area), step: Schema.optionalKey(Step), pin: Schema.optionalKey(Pin) },
    success: Schema.Struct({ ...typed, title: Schema.optionalKey(Schema.String), ...sized, marks: Schema.optionalKey(Schema.Array(Listed)), problems: Problems })
  }).annotateMerge(about("List a diagram's marks", "A diagram's marks as data, in the order they're drawn: each one's id, role, box and words, and how much of it shows at a step or with a mark pinned, to say where a part is and what it says with no image to look at, such as whether one box is left of another. A diagram with an error isn't drawn: check it and fix it first.")),
  Rpc.make("sheet", {
    payload: {
      ...source,
      rooms: Schema.optionalKey(Rooms),
      forms: Schema.optionalKey(Forms),
      theme: Schema.optionalKey(ImageTheme)
    },
    success: Pictured
  }).annotateMerge(about("Look at a diagram at several widths", `A contact sheet of a diagram as one PNG image: a row at each width given, and in each the whole drawing and each of its steps, lit as a reader's board lights it, or with forms, each form its type draws it in by room. To see at once how it reads on a phone and on a desktop. A diagram with an error isn't drawn. ${NEEDS_PNG}.`, true)),
  Rpc.make("diff", {
    payload: {
      before: Text.annotate({ description: "The diagram as it was, written as the after text is" }),
      after: Text.annotate({ description: "The diagram as it is now: Mermaid, Markdown with ```mermaid blocks, or a model as JSON, JSON5, YAML or TOML" }),
      format: Schema.optionalKey(FormatName),
      type: Schema.optionalKey(TypeName),
      index: Schema.optionalKey(Index),
      room: Schema.optionalKey(Area),
      theme: Schema.optionalKey(ImageTheme)
    },
    success: Schema.Struct({
      ...typed,
      words: Schema.optionalKey(Schema.String.annotate({ description: "What changed, a line for each kind, as Diff.words says it" })),
      changes: Schema.optionalKey(Changes),
      svg: Schema.optionalKey(Svg),
      ...sized,
      before: Problems.annotate({ description: "What is wrong with the text before" }),
      after: Problems.annotate({ description: "What is wrong with the text after" }),
      report: Report
    })
  }).annotateMerge(about("See what an edit changed", `What changed from one text of a diagram to the next: what came, what went, what moved and how far, and what changed in place, a line for each, then both drawn as one PNG image, where each part that moved was faded under the new drawing, what came in green and what went as a red outline. To see that an edit moved only what it meant. Neither is drawn while either has an error. ${NEEDS_PNG} for the image; the words come without it.`, true)),
  Rpc.make("choices", {
    payload: { ...source, part: Part, pick: Schema.optionalKey(Pick), room: Schema.optionalKey(Area), theme: Schema.optionalKey(Theme) },
    success: Schema.Struct({
      ...typed,
      choices: Schema.optionalKey(Schema.Array(Schema.Struct({ number: Schema.Int, label: Schema.String, changes: Schema.String.annotate({ description: "What the choice moves from the diagram as it is, as diff says it" }) }))),
      slides: Schema.optionalKey(
        Schema.Array(Schema.Struct({ path: Schema.String, least: Schema.optionalKey(Schema.Finite), most: Schema.optionalKey(Schema.Finite) })).annotate({
          description: "The numbers the part's drag slides, as a quadrant point's x and y, more states than a list holds: each by its path in the model, with the least and most it goes to. Write the number wanted in the text"
        })
      ),
      left: Schema.optionalKey(Schema.Int.annotate({ description: "How many more states the part can take were not drawn, past the first 24 choices or 96 states" })),
      svg: Schema.optionalKey(Svg.annotate({ description: "The diagram as it is and each choice, numbered, as one SVG document" })),
      text: Schema.optionalKey(Schema.String.annotate({ description: "The picked choice's diagram, written in the source's format" })),
      problems: Problems
    })
  }).annotateMerge(about("List the states a part can take", "The states a part of a diagram of any type can take, to edit by picking one in place of rewriting the text: what one drag of it can leave, such as a flowchart node's other places among the nodes in its lane, its other lanes, bands and groups, each other node a line's end can reach, a pie slice's other places, or a kanban card in another column. Each passes the checks and draws otherwise; each comes numbered with what it moves, and all are drawn as one SVG sheet with the diagram as it is first. Give pick to get that choice's text in the source's own format, ready to use.")),
  Rpc.make("describe", { payload: source, success: Schema.Struct({ ...typed, markdown: Schema.optionalKey(Schema.String), problems: Problems }) }).annotateMerge(about("Describe a diagram in words", "A diagram said in words, as Markdown, as a screen reader reads it: to read back what a diagram says, or to put beside it.")),
  Rpc.make("fix", {
    payload: source,
    success: Schema.Struct({
      ...typed,
      text: Schema.optionalKey(Schema.String.annotate({ description: "The diagram with the changes made" })),
      made: Schema.Int.annotate({ description: "How many changes were made" }),
      left: Problems.annotate({ description: "The problems no change could fix, each still with its fix in words" })
    })
  }).annotateMerge(about("Fix a diagram's problems", "A diagram with each problem's change made, checked again until nothing more changes, written back in its own format, or as JSON where its reader can't write it. Returns the text; it changes no file.")),
  Rpc.make("schema", {
    payload: { type: TypeName.annotate({ description: "The type of diagram, such as flowchart or sequence" }) },
    success: Schema.Struct({ schema: Schema.optionalKey(Schema.Unknown.annotate({ description: "The JSON Schema document" })), problems: Problems })
  }).annotateMerge(about("Give a type's JSON Schema", "A type's model as a JSON Schema document, to write a diagram as JSON, JSON5, YAML or TOML against."))
)

/** The requests' tags. */
export type Tag = typeof Diagrams extends RpcGroup.RpcGroup<infer R> ? R["_tag"] : never

/** A request's title, by its tag. */
export const titleOf = (tag: Tag): string => {
  const rpc = Diagrams.requests.get(tag)
  return rpc === undefined ? "" : Context.get(rpc.annotations, Title)
}
