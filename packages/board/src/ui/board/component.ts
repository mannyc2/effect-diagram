/**
 * The live board component, finished from its definition: the Model it starts from, its update and view, and what
 * it listens to while it lives (the session's changes, told as facts, and the animation frames while a build plays).
 */
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { Subscription } from "effect/ui"
import { HtmlSubscription } from "effect/ui/html"
import { objectId } from "../memo.ts"
import { type Code, DiagramBoardDef, type Session } from "./definition.ts"
import { DiagramBoardMessage } from "./messages.ts"
import { update } from "./update.ts"
import { view } from "./view.ts"
import { labelOf, sayOf } from "./words.ts"
import { UNZOOMED } from "./zoom.ts"

/** The parts the last change named: the one selected, and the one a drag held. */
interface Named {
  readonly selected: string | undefined
  readonly held: string | undefined
}
const NONE: Named = { selected: undefined, held: undefined }

/**
 * Each change and frame of the session as a `ChangedBoard`: what `update` reads of the session, in words where words
 * need the scene. The stream remembers the parts the last change named, as the Model does, to name a part let go.
 */
const changesOf = (board: Session, walk: Code["walk"]) => {
  const v = board.viewAdapter
  return Stream.mapAccum(v.changes, () => NONE, (was: Named, _: unknown) => {
    const s = v.state.value
    const drag = s.interaction._tag === "Dragging" ? s.interaction : undefined
    const selected = drag === undefined ? s.selection[0] : undefined
    const choice = drag === undefined ? undefined : Option.getOrUndefined(drag.preview.choice)
    const { width, height } = v.onScreen()
    const changed = DiagramBoardMessage.ChangedBoard({
      selected,
      lands: choice === undefined || choice.key === "stay" ? undefined : choice.label,
      said: sayOf(s, v, selected === undefined ? was.selected : undefined),
      dropped: drag === undefined && was.held !== undefined ? labelOf(s.scene, was.held) : undefined,
      width,
      height,
      length: walk?.(s.scene).durationMs
    })
    return [{ selected, held: drag?.part }, [changed]] as const
  })
}

/**
 * The live board component, which `BoardView` writes.
 * @stability experimental
 */
export const DiagramBoard = /*#__PURE__*/ DiagramBoardDef.make({
  init: ($) => ({ seen: 0, zoom: UNZOOMED, walk: $.props.build === undefined ? undefined : 0, said: "" }),
  update,
  subscriptions: ($) => {
    const { board, build } = $.props
    return [
      Subscription.make(
        "board",
        [objectId(board), build === undefined ? 0 : objectId(build)],
        () => changesOf(board, build?.walk)
      ),
      $.model.walk !== undefined &&
      HtmlSubscription.onAnimationFrame((delta) => DiagramBoardMessage.TickedFrame({ delta }))
    ]
  },
  view
})
