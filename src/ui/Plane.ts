/**
 * A picture's marks on a plane, for a page that keeps a figure's pin itself, as the casebook does: each mark in
 * paint order, a mark a reader can press a control, and the pin's and the hover's looks. It needs no Model: the
 * page says what is pressed and under the pointer, and which message each press sends. What the plane's elements
 * are and what each sends are the core's (`Board.planeElements`), a control the board's own, and Elements.ts writes
 * them as it writes the board's, each event the core names sent as the page's message.
 *
 * @since 0.1.0
 */
import type { View } from "@effect/ui"
import { Option } from "effect"
import type { Mark } from "effect-diagram"
import { Board, type Event } from "effect-diagram/board"
import * as Elements from "./internal/Elements.ts"

type MarkType = Mark.Mark
type PictureType = Mark.Picture

/**
 * What a plane draws and sends: the picture, the mark pressed and the one under the pointer, the messages a press and
 * a hover send, and what the page puts on a mark's element.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Look<Msg> = Readonly<{
  picture: PictureType
  pressed?: string | undefined
  hover?: string | undefined
  /** The message a press on a mark the picture marks pressable sends. A picture with none is still. */
  onMark?: ((id: string) => Msg) | undefined
  /** The message for the mark a mouse comes over, or for none once it leaves; a touch sends none. */
  onHover?: ((id: string | undefined) => Msg) | undefined
  /** What the page puts on a mark's element, such as an attribute its own script reads. */
  markAttributes?: ((mark: MarkType) => Readonly<Record<string, string>>) | undefined
}>

/**
 * The picture's marks, in paint order. A mark the picture marks pressable is a control where the page sends a
 * message for it, as the board's are: a button's role, a Tab stop, its name, Enter, Space and a press, a mouse over it,
 * a line pressed by an outline 24 pixels across drawn over it with nothing painted, and a target painted with nothing
 * pressed anywhere in its box.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const plane = <Msg>(look: Look<Msg>, h: View.HelperBase<Msg, unknown>): View.ContainerBuilder<Msg> => {
  const { picture, onMark, onHover, markAttributes } = look
  // The core's plane sends a press where `onMark` gives a message for it, and a mouse where the page has `onHover`.
  const send = (event: Event): Msg | undefined =>
    event._tag === "Pressed" ? onMark?.(event.id) : event._tag === "Hovered" ? onHover?.(Option.getOrUndefined(event.id)) : undefined
  const marks = new Map(picture.marks.map((mark) => [mark.id, mark]))
  const presses = (mark: MarkType): boolean => onMark?.(mark.id) !== undefined
  return Elements.element(
    Board.planeElements({ picture, pressed: look.pressed, hover: look.hover, presses, hearsMouse: onHover !== undefined }),
    h,
    send,
    markAttributes === undefined ? undefined : (id) => {
      const mark = marks.get(id)
      return mark === undefined ? {} : markAttributes(mark)
    }
  )
}
