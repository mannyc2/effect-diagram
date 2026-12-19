/**
 * A guide or a type page as one Schema document of blocks (r10's page document, R-CHAR-47), so the docs character
 * (step 14) can edit a reader's copy through checked JSON Patch: add, remove and replace under `/blocks`, the page
 * still decoding and every diagram passing the library's checks. The block union is the page's catalog of trusted
 * components: no HTML, no iframes, nothing generated as markup.
 *
 * Anchors: a block's `id` is its element's id on the page, and a drawn block's marks carry `data-mark` with their
 * mark ids. The character points at `<block id>#<part>` (r10 §5's `Anchor`); `anchors(page, drawn)` lists every one
 * a page has, and `marksOf` (draw.ts) the marks of a part: most mark ids start with their part (`nodes/read`,
 * `edges/read->check#head0`), but five types name some apart (a Cynefin's `region.complex` draws `domains/complex`).
 */
import * as Array from "effect/Array"
import * as Exit from "effect/Exit"
import * as Schema from "effect/Schema"
import { formats } from "./formats.ts"

const Id = Schema.String.check(Schema.isPattern(/^[a-z0-9-]+$/))
/** A small Markdown subset, never HTML: paragraphs, lists, `code`, emphasis and links. */
const Prose = Schema.String.check(Schema.isMaxLength(4000))

/** Diagram text the library reads: Mermaid, the line form, JSON or YAML (`type` names the type a data format needs). */
export const Source = Schema.Struct({
  format: Schema.Literals(formats),
  text: Schema.String,
  type: Schema.optionalKey(Schema.String)
})
export type Source = typeof Source.Type

export const Heading = Schema.TaggedStruct("heading", { id: Id, level: Schema.Literals([2, 3]), text: Schema.String })
export const Text = Schema.TaggedStruct("text", { id: Id, text: Prose })
export const Code = Schema.TaggedStruct("code", {
  id: Id,
  lang: Schema.String,
  code: Schema.String,
  /** The test module this code is, so it runs as a test (`guides/getting-started/draw.ts`). */
  runs: Schema.optionalKey(Schema.String)
})
export const Diagram = Schema.TaggedStruct("diagram", {
  id: Id,
  diagram: Source,
  caption: Schema.optionalKey(Schema.String),
  /** Drawn at this width only (a type page's 390 and 1440 px forms); absent, every form re-forms with its box. */
  width: Schema.optionalKey(Schema.Finite)
})
export const Example = Schema.TaggedStruct("example", {
  id: Id,
  diagram: Source,
  lang: Schema.String,
  code: Schema.String,
  runs: Schema.optionalKey(Schema.String),
  /** The gallery example this is, by id, linked to its sheet. */
  ref: Schema.optionalKey(Id)
})
export const Blank = Schema.TaggedStruct("blank", {
  id: Id,
  prompt: Schema.String,
  choices: Schema.optionalKey(Schema.Array(Schema.String))
})
export const Note = Schema.TaggedStruct("note", { id: Id, text: Prose })
/**
 * One of the catalog's examples, by id, as a guide shows it: its drawing in its own look, the drawings it adds
 * (`also`), and the code it runs. The build draws it from the example itself, so an edit may not add or change one.
 */
export const Shows = Schema.TaggedStruct("shows", {
  id: Id,
  example: Id,
  /** Its text under its drawing, where the text is what the guide is about. */
  text: Schema.optionalKey(Schema.Boolean),
  /** `false` leaves out the drawings it adds, and a number keeps that many of them, from the first. */
  also: Schema.optionalKey(Schema.Union([Schema.Boolean, Schema.Int])),
  /** `false` leaves out its code. */
  code: Schema.optionalKey(Schema.Boolean)
})

export const Block = Schema.Union([Heading, Text, Code, Diagram, Example, Blank, Note, Shows]).pipe(
  Schema.toTaggedUnion("_tag")
)
export type Block = typeof Block.Type

/** Whether a block is a heading. */
export const isHeading = /*#__PURE__*/ Block.isAnyOf(["heading"])
/** Whether a block is a diagram, drawn from its source alone. */
export const isDiagram = /*#__PURE__*/ Block.isAnyOf(["diagram"])
/** Whether a block draws a source of its own: a diagram, or an example with its code. */
export const isSourced = /*#__PURE__*/ Block.isAnyOf(["diagram", "example"])
/** Whether a block shows one of the catalog's examples, drawn from the example. */
export const isShows = /*#__PURE__*/ Block.isAnyOf(["shows"])
/** Whether a block is drawn on its page: from a source of its own, or as an example it shows. */
export const isDrawn = /*#__PURE__*/ Block.isAnyOf(["diagram", "example", "shows"])

const unique = Schema.makeFilter((blocks: ReadonlyArray<{ readonly id: string }>) => {
  const seen = new Set<string>()
  for (const b of blocks) {
    if (seen.has(b.id)) return `two blocks share the id ${b.id}`
    seen.add(b.id)
  }
  return true
})

export const Page = Schema.Struct({
  id: Id,
  title: Schema.String,
  /** One line under the title, and the page's description for search and the `.md` twin. */
  lede: Schema.String,
  blocks: Schema.Array(Block).check(unique)
})
export type Page = typeof Page.Type

const decodePage = /*#__PURE__*/ Schema.decodeExit(Page)

/** Decodes a page document, throwing with its id when a block fails. */
export const make = (input: Page): Page => {
  const decoded = decodePage(input)
  if (Exit.isSuccess(decoded)) return decoded.value
  throw new Error(`page ${String(input.id)}: ${String(decoded.cause)}`)
}

/** Every anchor a page offers the character: each block, and each part its drawings draw (`<block>#<part>`). */
export const anchors = (page: Page, parts: (block: string) => ReadonlyArray<string>): ReadonlyArray<string> =>
  Array.flatMap(page.blocks, (
    b
  ) => [
    b.id,
    ...Array.map(
      isDrawn(b) ? parts(b.id) : [],
      (p) => `${b.id}#${p}`
    )
  ])
