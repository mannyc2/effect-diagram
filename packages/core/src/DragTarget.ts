/**
 * A diagram as a drag's target: the one bridge from a type's catalog to `Drag`. `make` gives the target a board or a
 * drag session runs, `generate` one part's drags, `moves` every choice they reach, and `valueSpec` is what a type
 * writes a value drag of its own with.
 *
 * An entry of its own: a page that only draws (`Diagram`) loads neither `drag` nor `motion`.
 *
 * @since 4.0.0
 */
export type {
  Choice,
  DragTarget,
  Generated,
  Gesture,
  Join,
  Override,
  Placeless,
  Played,
  ValueAxis,
  ValueSpec
} from "./internal/catalog/catalogTypes.ts"
export { generate, make, moves } from "./internal/catalog/target.ts"
export type { DragTargetOptions } from "./internal/catalog/target.ts"
export { valueSpec } from "./internal/catalog/values.ts"
