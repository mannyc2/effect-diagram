/**
 * `InteractionLaws` (spec 04 §4.2): what a board, a stage and a drag promise the hand that drives them, each law over
 * cases it draws itself, reaching the board, the stage and the drag through their public APIs only, one file a suite
 * in `interaction/`:
 *
 * - `dragPolymorphicLaw`: an app's own drag target, over a state of its own with no diagram, passes every feel law,
 *   and one that measures text is refused by the law's type.
 * - `oneDragOneUndoLaw`: a drag a hand completes, by a pointer or the keys, lands one change, one undo step that undo
 *   puts back and redo puts again, as `board.update` and `board.modify` do; `escapeNoHistoryLaw`: a drag escaped or
 *   cancelled lands nothing, and a press so ended before its drag begins leaves the selection as it was. In both the
 *   board drags exactly when `ToolState.pointer` is in `dragging`.
 * - `bindingHoldsLaw`: after any edit a board lands, every binding holds, the reactions landed in the edit's own
 *   commit and undo step; `keyBetweenOrderedLaw`: a key made between two others sorts between them.
 * - `acceptEffectServicesLaw`: an `accept` that needs a service and waits refuses a change cleanly, holding no lock
 *   while it waits, and a hand's drop it holds shows in hand till it answers; `unifiedCameraLaw`: a zoom keeps the
 *   scene point under its anchor and moves as its options say, pinned marks stay put on screen, and a stage's camera
 *   and a board's agree.
 * - `announceRateLaw`: an announcer says at most one thing a key every 250 ms, the latest of a burst said when its
 *   window ends; `keyboardDragLaw`: a part carried by the keys, a line by its body or either end, goes where a pointer
 *   could carry it and lands what a pointer's drop there lands; `offeredMovesApplyLaw`: every move `DragTarget.moves`
 *   offers, the keyboard's and an agent's, is one the model takes.
 * - `viewAdapterProxyLaw`: a board's view behaves the same over its adapter, a proxy that forwards the adapter's
 *   members, and a spread copy: it shows the same and gives the board the same inputs;
 *   `stagePlayToInteractHandoffLaw`: a press during a stage's film starts its drag from the scene on screen, no mark
 *   jumping, and ends the film's play; `boardScopeZeroLeakLaw`: a board's scope closed mid-drag, mid-commit, with its
 *   persistence running and an announcement pending leaves no fiber it started.
 *
 * @stability unstable
 * @since 1.0.0
 */
export type { BoardMaker, Tested } from "../internal/testing/interaction.ts"
export * from "./interaction/accept.ts"
export * from "./interaction/bindings.ts"
export * from "./interaction/camera.ts"
export * from "./interaction/history.ts"
export * from "./interaction/keyboard.ts"
export * from "./interaction/lifecycle.ts"
export * from "./interaction/polymorphic.ts"
export * from "./interaction/viewAdapterProxy.ts"
