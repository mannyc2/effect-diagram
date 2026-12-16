/**
 * The examples drawn (examples/*.ts): each with its type, its model, its forms and its drawing at each of the widths,
 * the 33 types in their order, then the examples' own types.
 */
import type * as Diagram from "effect-diagram/Diagram"
import type * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import type * as FileSystem from "effect/FileSystem"
import * as Number from "effect/Number"
import * as Order from "effect/Order"
import type * as Path from "effect/Path"
import type { PlatformError } from "effect/PlatformError"
import * as String from "effect/String"
import { at, type Drawing, forms, type Prepared, prepareExample, widths } from "../draw.ts"
import { custom, type Example, ownTypeName } from "../Example.ts"
import { type ExampleMisnamed, examples } from "../files.ts"
import { isKey, type Key, keys, names } from "../types.ts"
import { BuildError } from "./site.ts"

/** An example as the build draws it. */
export interface Built {
  readonly example: Example
  readonly key: Key | typeof custom
  readonly prepared: Prepared
  readonly forms: ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>
  readonly at: ReadonlyArray<{ readonly width: number; readonly drawn: Diagram.Drawn }>
}

/** The 33 types in their order, then the examples' own types; within a type, by level, then by title. */
const byOrder: Order.Order<Example> = Order.combine(
  Order.combine(
    Order.mapInput(Number.Order, (e: Example) => (isKey(e.types[0]) ? keys.indexOf(e.types[0]) : keys.length)),
    Order.mapInput(Number.Order, (e: Example) => e.level)
  ),
  (a, b) => String.localeCompare(a.title, b.title)
)

/**
 * The key an example is drawn with: its first type, or custom where it brings its diagram, and its own board where it
 * has drags (no board of the 33 types draws its type).
 */
const keyOf = (example: Example): Key | typeof custom | undefined => {
  const first = example.types[0]
  if (isKey(first)) return first
  const board = !example.features.includes("drag") || example.island !== undefined
  return first === custom && example.diagram !== undefined && board ? custom : undefined
}

const drawOne = Effect.fnUntraced(function*(example: Example) {
  const key = keyOf(example)
  if (key === undefined) {
    const said = `${example.types[0]} is not a type, or custom with its diagram (and its board, with drags)`
    return yield* new BuildError({ message: `example ${example.id}: ${said}` })
  }
  const prepared = prepareExample(example)
  const built: Built = {
    example,
    key,
    prepared,
    forms: forms(prepared),
    at: Array.map(widths, (width) => ({ width, drawn: at(prepared, width) }))
  }
  return built
})

/** Every example drawn, in order. One that is not of a type, or custom with its diagram, stops the build. */
export const draw: Effect.Effect<
  ReadonlyArray<Built>,
  BuildError | ExampleMisnamed | PlatformError,
  FileSystem.FileSystem | Path.Path
> = /*#__PURE__*/ Effect.flatMap(
  examples,
  (all) => Effect.forEach(Array.sort(all, byOrder), drawOne, { concurrency: 1 })
)

/** The drawing's problems at each width, as its sheet and its Markdown give them. */
export const fitOf = (b: Built) => Array.map(b.at, ({ drawn, width }) => ({ width, problems: drawn.problems }))

/** What a sheet draws of its example, which a guide that shows the example draws too: its forms. */
export const drawingOf = (b: Built): Drawing => ({ _tag: "forms", forms: b.forms })

/** A type's name, or the examples' own types'. */
export const nameOf = (key: Key | typeof custom): string => (isKey(key) ? names[key] : ownTypeName)
