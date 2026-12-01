/**
 * A board copied as an image, with the page's own cards in it, as a Command: the copy is the browser's
 * (`internal/browser/Copy.ts`), by HTML-in-Canvas, which Chrome 157 ships and no other engine has yet. A browser
 * without it, or a page with no element of the id, gives a reason in words.
 *
 *   update:  PressedCopy: ($) => $.run(Copy.CopyBoard.make({ board: "links" }).pipe(Command.map(PageMessage.CopiedBoard)))
 *            SucceededCopyBoard gives the PNG at an object URL, which the page shows or saves, then revokes
 *
 * @since 0.1.0
 */
import { Command, UiSchema } from "@effect/ui"
import { Effect, Schema } from "effect"
import { image } from "effect-diagram/browser"

export { CopyFailed, image, isSupported, MOST, pixels } from "effect-diagram/browser"

/**
 * What a copy of a board answers: the PNG at an object URL with its size, or the reason it failed, each with the
 * board's id.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const CopyMessage = UiSchema.TaggedEnum({
  /** The board as a PNG at an object URL, `width` by `height` pixels: the page shows or saves it, then revokes it. */
  SucceededCopyBoard: { board: Schema.String, url: Schema.String, width: Schema.Finite, height: Schema.Finite },
  FailedCopyBoard: { board: Schema.String, reason: Schema.String }
})
export type CopyMessage = typeof CopyMessage.Type

/**
 * Copies the board of the id as a PNG at the scale given or the screen's, where `isSupported`.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const CopyBoard = Command.make(
  "CopyBoard",
  { args: { board: Schema.String, scale: Schema.optional(Schema.Finite) } },
  ({ board, scale }) =>
    image(board, scale).pipe(
      Effect.match({
        onFailure: (error) => CopyMessage.FailedCopyBoard({ board, reason: error.message }),
        onSuccess: ({ blob, width, height }) => CopyMessage.SucceededCopyBoard({ board, url: URL.createObjectURL(blob), width, height })
      })
    )
)
