/** What the playground's island (Play.ts) and its reading (PlayRead.ts) both name: a problem as shown, and the output. */
import * as Schema from "effect/Schema"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import type { Format } from "../Example.ts"

/** A problem as the list shows it: its code, severity, path, message, line and fix in words. */
export const Shown = Schema.Struct({
  code: Schema.String,
  severity: Schema.String,
  at: Schema.String,
  message: Schema.String,
  line: Schema.optionalKey(Schema.Finite),
  fix: Schema.optionalKey(Schema.String)
})
export type Shown = typeof Shown.Type

/** What the output shows: the format the text was read in, its problems, and its drawing when it read. */
export interface Out {
  readonly format: Format
  readonly problems: ReadonlyArray<Shown>
  readonly draw?: <Msg>(h: Html.H<Msg>) => View.Content<Msg>
  /** Why nothing is drawn, when the text did not read for another reason than its own. */
  readonly nothing?: string
}
