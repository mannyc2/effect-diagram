/** The audit's JSON files, one space deep as r11's scripts wrote them (metrics-raw.json is large). */
import * as Schema from "effect/Schema"

/** A value as JSON, one space deep. */
export const oneSpace = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown, { space: 1 }))
