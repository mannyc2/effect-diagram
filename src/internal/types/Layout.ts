/**
 * The layout options a type's draw reads today, which each type's module gives as its `Layout`: the words' size where
 * its draw reads one, and none where it reads no option a look sets. The options a type's model holds, such as the
 * way a flowchart places its nodes, stay in its model, but for a chart's, which its look's layout may set in place of
 * the model's, as a pie's ring is (PieSchema.ts). One module, so the two Schemas are built once for every type.
 *
 * @since 0.1.0
 */
import { Schema } from "effect"
import { SIZE } from "./Ranges.ts"

/**
 * The layout options of a type whose draw reads the words' size: that size, in pixels.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Sized = Schema.Struct({
  size: Schema.optional(
    Schema.Finite.check(Schema.isBetween(SIZE)).annotate({ description: `The words' size, in pixels, from ${SIZE.minimum} up to ${SIZE.maximum}. Each type has its own default` })
  )
}).annotate({ title: "Layout", description: "The type's layout options: the words' size" })

/**
 * The type of the layout options of a type whose draw reads the words' size.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Sized = typeof Sized.Type

/**
 * The layout options of a type whose draw reads none a look sets: none, so any key fails to decode. A record whose
 * every value is `Never`, since Effect takes an empty Struct for any value but null, and so does its JSON Schema.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const None = Schema.Record(Schema.String, Schema.Never.annotate({ message: "The type has no layout options yet, so a look's layout names none" })).annotate({
  title: "Layout",
  description: "The type's layout options: none yet"
})

/**
 * The type of the layout options of a type whose draw reads none.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type None = typeof None.Type
