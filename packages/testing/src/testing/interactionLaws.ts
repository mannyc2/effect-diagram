/**
 * `InteractionLaws` (spec 04 §4.2): what a board, a stage and a drag promise the hand that drives them, each law over
 * cases it draws itself, reaching the board, the stage and the drag through their public APIs only, one file a suite
 * in `interaction/`:
 *
 * - `bindingHoldsLaw`: after any edit a board lands, every binding holds, the reactions landed in the edit's own
 *   commit and undo step; `keyBetweenOrderedLaw`: a key made between two others sorts between them.
 *
 * @stability unstable
 * @since 1.0.0
 */
export type { BoardMaker, Tested } from "../internal/testing/interaction.ts"
export * from "./interaction/bindings.ts"
