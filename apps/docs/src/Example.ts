/**
 * The example format. One file per example under `examples/`, whose default export is `Example.make({...})`: the
 * metadata (catalog §0: id, title, types, features, level, source, story) decoded through `Meta` when the file
 * loads, so a bad entry fails the import and the type check, and the text it draws. The gallery, the search index,
 * the `.md` twins and the test runner all read this one value. README.md is the authoring guide.
 */
import * as Array from "effect/Array"
import * as Exit from "effect/Exit"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { formats } from "./formats.ts"
import { isKey, keys } from "./keys.ts"

/** The feature facets, catalog §0's controlled list. */
export const features = [
  "mermaid",
  "yaml",
  "json",
  "json5",
  "toml",
  "markdown",
  "csv",
  "svg-in",
  "own-format",
  "check",
  "fix",
  "look",
  "theme",
  "contrast",
  "paint",
  "room",
  "near",
  "zoom",
  "pin",
  "steps",
  "cards",
  "drag",
  "keyboard",
  "motion",
  "morph",
  "score",
  "scroll",
  "video",
  "svg",
  "png",
  "cli",
  "mcp",
  "custom-type",
  "genui",
  "character",
  "test",
  "a11y",
  "perf",
  "effect",
  "stress"
] as const
export type Feature = (typeof features)[number]

/**
 * Where an example's data comes from, a facet a reader filters on (`from:own`): the library's own repository and
 * measurements, a published specification (an RFC, W3C, WHATWG, ECMA), a public dataset, or a system's own
 * documentation.
 */
export const froms = ["own", "spec", "data", "docs"] as const
export type From = (typeof froms)[number]

export const Source = Schema.Struct({
  from: Schema.Literals(froms),
  /** What the data is, as a reader would cite it: `RFC 9111 §4`, `bench/ready.ts`. */
  cite: Schema.String,
  url: Schema.optionalKey(Schema.String),
  /** For own data: the command that produced it, run from the repository root. */
  command: Schema.optionalKey(Schema.String),
  /** The commit or the day the data was read. */
  at: Schema.optionalKey(Schema.String),
  licence: Schema.optionalKey(Schema.String)
})
export type Source = typeof Source.Type

const Id = Schema.String.check(Schema.isPattern(/^[a-z0-9]+(-[a-z0-9]+)*$/))
/** A type of an example's own, beyond the 33 (catalog §B's custom types): it carries the type as `diagram`. */
export const custom = "custom"
/** What a custom example's sheet calls its type, and where it links: the guide to making one. */
export const ownTypeName = "A type of its own"
export const ownTypeHref = "/guides/own-type"
const TypeKey = Schema.String.check(
  Schema.makeFilter((s: string) =>
    isKey(s) || s === custom || `not one of the 33 types (${Array.join(keys, ", ")}) or custom`
  )
)

/** The metadata every example carries: the catalog's fields. */
export const Meta = Schema.Struct({
  id: Id,
  /** Sentence case; says what differs from its neighbours. */
  title: Schema.String.check(Schema.isMinLength(3)),
  types: Schema.NonEmptyArray(TypeKey),
  features: Schema.Array(Schema.Literals(features)),
  /** 1 a few lines on the default look; 2 a realistic case; 3 advanced or stress. */
  level: Schema.Literals([1, 2, 3]),
  source: Source,
  /** One line: what the reader learns or sees. */
  story: Schema.String.check(Schema.isMinLength(10))
})
export type Meta = typeof Meta.Type

/** How an example's text reads: Mermaid, or a data format of its first type. */
export { type Format, formats } from "./formats.ts"

export const Body = Schema.Struct({
  format: Schema.Literals(formats),
  /** The exact text drawn: what the sheet shows, copies and opens in the playground. */
  text: Schema.String.check(Schema.isMinLength(1)),
  /** The data files the text was written from, committed under `examples/data` (never fetched at test time). */
  data: Schema.optionalKey(
    Schema.Array(Schema.Struct({ file: Schema.String, text: Schema.String })).check(Schema.isMinLength(1))
  ),
  /** The problem codes the example means to show; reading and drawing must raise exactly these. Default none. */
  problems: Schema.optionalKey(Schema.Array(Schema.String)),
  /** A look over the standard one, as `Look.OverrideSchema` reads it (the CLI's `--look`): every drawing of it uses it. */
  look: Schema.optionalKey(Schema.Unknown),
  /**
   * The code that uses what the example is about (a morph, the CLI, an agent's session): a file under
   * `examples/code`, shown whole on the sheet and run by its concern's file in `test/code`.
   */
  code: Schema.optionalKey(Schema.Struct({ file: Schema.String, text: Schema.String })),
  /** The example's own type, when its first type is `custom`: a `Diagram.make` value that draws its JSON text. */
  diagram: Schema.optionalKey(Schema.Any),
  /**
   * More drawings under the first, each with its caption: the same text drawn by another type (a type's network
   * drawing), another text in the example's format (the model after an edit), in one scheme, or at one width. One
   * drawn `near` starts from the last scene at its width (`DrawOptions.previous`): the one drawn near before it,
   * else the example's own.
   */
  also: Schema.optionalKey(Schema.Array(Schema.Struct({
    caption: Schema.String,
    diagram: Schema.optionalKey(Schema.Any),
    text: Schema.optionalKey(Schema.String),
    scheme: Schema.optionalKey(Schema.Literals(["light", "dark"])),
    width: Schema.optionalKey(Schema.Finite),
    near: Schema.optionalKey(Schema.Boolean)
  }))),
  /**
   * An island under the drawing, by its module's name under `src/islands` (`Timing`): the module renders it from the
   * example (`render`) and hydrates it (`start`), and it starts on first use, so the sheet's first load carries none
   * of it. With `drag`, a board of the page's own in the board's place (`Guess`): the module renders and hydrates
   * the docs' board with the page's drags.
   */
  island: Schema.optionalKey(Schema.String)
})
export type Body = typeof Body.Type

export const Example = Schema.Struct({ ...Meta.fields, ...Body.fields })
export type Example = typeof Example.Type

/** How many lines of an example's data its sheet shows; the whole file is served at `/data/<file>`. */
export const dataLines = 40

/** The first `dataLines` lines of a data file, and how many lines follow them. */
export const dataHead = (text: string): { readonly head: string; readonly more: number } => {
  const lines = String.split(String.replace(text, /\n$/, ""), "\n")
  return { head: Array.join(lines.slice(0, dataLines), "\n"), more: Math.max(0, lines.length - dataLines) }
}

const encodeJson = /*#__PURE__*/ Schema.encodeResult(/*#__PURE__*/ Schema.fromJsonString(Schema.Unknown, { space: 2 }))

/** A JSON example's text: the value written as JSON, two spaces deep (`text: Example.json({ ... })`). */
export const json = (value: unknown): string => Result.getOrThrow(encodeJson(value))

const decodeExample = /*#__PURE__*/ Schema.decodeExit(Example)

/** Decodes an example when its file loads: a field that fails throws here, naming the example. */
export const make = (input: Example): Example => {
  const decoded = decodeExample(input)
  if (Exit.isSuccess(decoded)) return decoded.value
  throw new Error(`example ${globalThis.String(input.id)}: ${globalThis.String(decoded.cause)}`)
}

/** The type key of a catalog row's type name (`git` is gitgraph's), or undefined for `all`, `any` and the like. */
export const typeKey = (name: string): string | undefined => {
  const k = name === "git" ? "gitgraph" : name === "quadrantChart" ? "quadrant" : String.toLowerCase(name)
  return isKey(k) ? k : undefined
}
