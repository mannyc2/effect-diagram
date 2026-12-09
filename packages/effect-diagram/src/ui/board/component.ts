/**
 * The live board component, finished from its definition: the Model it starts from, its update and view, and what
 * it listens to while it lives (the session's changes, and the animation frames while a build plays).
 */
import * as Stream from "effect/Stream"
import { Subscription } from "effect/ui"
import { HtmlSubscription } from "effect/ui/html"
import { viewOf } from "../../internal/board/board.ts"
import { objectId } from "../memo.ts"
import { DiagramBoardDef } from "./definition.ts"
import { LiveMessage } from "./messages.ts"
import { update } from "./update.ts"
import { view } from "./view.ts"
import { UNZOOMED } from "./zoom.ts"

/**
 * The live board component, which `BoardView` writes.
 * @stability experimental
 */
export const DiagramBoard = /*#__PURE__*/ DiagramBoardDef.make({
  init: ($) => ({ seen: 0, zoom: UNZOOMED, walk: $.props.build === undefined ? undefined : 0, said: "" }),
  update,
  subscriptions: ($) => {
    const changes = viewOf($.props.board)?.changes ?? Stream.empty
    return [
      Subscription.make("board", objectId($.props.board), () => Stream.map(changes, () => LiveMessage.Changed())),
      $.model.walk !== undefined && HtmlSubscription.onAnimationFrame((delta) => LiveMessage.Ticked({ delta }))
    ]
  },
  view
})
