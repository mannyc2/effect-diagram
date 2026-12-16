/**
 * The cast file's shape (`/c/<key>.json`): what the build writes for a page with tours (pages.ts) and what the
 * character's chunk decodes before it mounts (main.ts), so a payload of another shape never reaches the page.
 */
import * as Schema from "effect/Schema"
import * as Page from "../Page.ts"
import { Edit } from "./Document.ts"
import { Tour } from "./Script.ts"

const Strings = Schema.Array(Schema.String)
const ByKey = Schema.Record(Schema.String, Strings)

/** An edit of a tour file as the build checked it, with what it puts on the page. */
export const CastEdit = Schema.Struct({
  ...Edit.fields,
  /** The markup of each block the edit adds or changes, rendered by the build as the page renders it. */
  html: Schema.Record(Schema.String, Schema.String),
  added: Strings,
  marks: ByKey,
  order: ByKey,
  anchors: Strings
})
export type CastEdit = typeof CastEdit.Type

/** The file the browser fetches for a page after idle. */
export const Cast = Schema.Struct({
  path: Schema.String,
  tours: Schema.Array(Tour),
  anchors: Strings,
  marks: ByKey,
  order: ByKey,
  offers: Schema.Struct({ diagrams: Strings, codes: Schema.Record(Schema.String, Schema.String) }),
  edits: Schema.Record(Schema.String, CastEdit),
  doc: Schema.optionalKey(Page.Page),
  checked: Strings
})
export type Cast = typeof Cast.Type
