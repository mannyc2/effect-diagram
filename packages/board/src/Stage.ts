/**
 * The generic interactive runtime (contract C4: `packages/effect-diagram/test/contracts/stage.ts`; specs/04 §3.3,
 * specs/curation/04 §3.2): any state `S` a `Drag.Target` draws, a camera, inputs handled in order, the page's tools
 * beside it, and a player for clips; no diagram. A press holds the part under it and starts its drag; the moves
 * show the drag's previews; a release lands the drop's action through `Target.apply`; a cancel or Escape puts the state
 * back. The board shares its input, its camera options, its tools, its interaction (`Board.Input` is `Input`) and its
 * view: `BoardView.make(stage)` puts a stage on a page, reading it through its `viewAdapter` alone.
 *
 * A stage does one thing at a time, in the order it was asked: `input` and `setState` complete once handled. A press on
 * a part (the mark under the pointer, on the scene on screen) holds it and starts its drag (`Drag.start`) from that
 * scene, one at a time, in a scope forked from the stage's; its previews show on `frames`, `scene` and `interaction`
 * (`Dragging`). A part whose drag can only end where it began, and has no `vary`, is picked up by no press, and the keys
 * pass it by. The release lands the drop's action through `Target.apply` and draws it; `Cancel`, or Escape, puts the
 * state's drawing back exactly; a second pointer's events never touch the first one's drag. With nothing in hand, the
 * pointer's moves set `Hover` and `Idle`. `setState` with a drag in hand rebases the drag onto the new state,
 * regenerating.
 *
 * The keys: with a drag in hand, the arrows move it to its nearest target that way (`Session.towards`, Shift for a
 * bigger step), Space or Enter drops it and Escape cancels it; the part dropped stays the keys' own, under the key its
 * drop gave it (`Target.heldAfter`), so Space picks it up again. With nothing in hand, Tab, Shift+Tab, the arrows, Home
 * and End walk the parts they can move (as `Hover`, which then names the keys' part), Space or Enter picks the hovered
 * part up at its middle (with Shift, a line at its end `from`, and with Shift again, that end in hand, at its end `to`),
 * and Escape lets it go (`Idle`). `+`/`=`, `-` and
 * `0` step the zoom. Through the page's `A11y.Announcer`, read optionally as the stage is made, it says what the board
 * says: the part the keys walk to, a part picked up, the place its drag shows (`Preview.label`), its drop landed or put
 * back, and each zoom; given none, its view's live region says it.
 *
 * The camera: the stage is given no viewport, so its camera is read as the drag reads `StartOptions.camera`. Its
 * `(x, y)` is the scene point at the view's `(0, 0)` and its zoom is view px per scene px: a view point `p` shows the
 * scene point `(x, y) + p / zoom` (`Camera.unproject` over a 0 × 0 viewport), and a press passes the camera to
 * `Drag.start` as it is. A wheel zooms by `2 ^ (-deltaY / 500)` about its point (`wheelBehavior` "zoom", the default;
 * also a wheel with `ctrl`, Control, as a trackpad's pinch comes, under "pan"), pans by its deltas ("pan"), or does
 * nothing ("none"). With `ctrl` its zoom is `exp(-deltaY / 100)` instead, the scale Chrome sends a trackpad's pinch in,
 * so the camera follows the fingers, capped for each wheel at a plain wheel's zoom for 100 px or for its own delta, the
 * more: a mouse's notch with Control zooms as without it, by `2 ^ 0.2` for 100 px, not by e. Command with the wheel,
 * which the board's view gives as `meta` apart from `ctrl`, zooms as a plain wheel does, under "pan" too. A pinch
 * zooms by its `scale` about its point; `+`/`=` and `-` step through `zoomSteps` (`[0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4]`
 * unless given) and `0` goes back to zoom 1, about the middle of the scene's room as the view shows it at zoom 1. Every
 * zoom keeps the scene point under its anchor and stays within `minZoom` and `maxZoom` (the steps' ends, and 1, unless
 * given). A drag keeps the camera of its press, so the camera holds still while a drag is in hand.
 *
 * The page's tools run beside the stage: each is started once and stepped with every input, in order, before the
 * stage handles it. A tool that throws fails that input alone: its caller sees the defect, the stage leaves the input
 * unhandled and the tools as they were, and goes on. So does a target whose drawing throws as a release lands: the
 * drag is over, and the stage is idle on the state it had, drawn as it was. A clip (`play`) plays in a player of its
 * own on the frame clock, presets and motion preferences the stage was made in, until it settles or a press picks a
 * part up: the press ends the clips playing (their `play` completes then), and its drag starts from the scene they left
 * on screen, so no mark jumps. The drag owns the screen while it is in hand: a clip begun then shows no frame, its
 * `play` completing at once. A clip whose caller is interrupted ends too, and all end once the stage's scope closes
 * (their `play` completing).
 *
 * @since 1.0.0
 */
import type * as Effect from "effect/Effect"
import * as Predicate from "effect/Predicate"
import type * as Scope from "effect/Scope"
import * as Internal from "./internal/stage/stage.ts"
import { type Options, type Stage, TypeId } from "./internal/stage/stageTypes.ts"

export { TypeId } from "./internal/stage/stageTypes.ts"
export type {
  CameraOptions,
  Input,
  Interaction,
  Options,
  Running,
  Size,
  Stage,
  Tool,
  ViewAdapter,
  Viewed
} from "./internal/stage/stageTypes.ts"

/** Whether a value is a stage: it carries the stage's brand. Total: any value may be asked. */
export const isStage = (u: unknown): u is Stage<unknown, unknown> =>
  Predicate.hasProperty(u, TypeId) && u[TypeId] === TypeId

/**
 * A stage for `options.state`, drawn from `options.scene` (`Scene.empty(0, 0)` unless given), living as long as the
 * scope. Its error is the target's, from the first render; its `R` the target's and a scope, tracked exactly. The drag
 * solver (`Drag.VarySolver`), the motion preferences and the page's `A11y.Announcer` are read optionally, from where
 * the stage is made.
 */
export const make: <S, A = S, R = never, E = never>(
  options: Options<S, A, R, E>
) => Effect.Effect<Stage<S, A>, E, Scope.Scope | R> = Internal.make
