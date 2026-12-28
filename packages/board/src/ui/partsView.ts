/**
 * `PartsView`: a drawing whose parts a reader presses, from plain data (`partsOf`), so a page ships none of the library
 * for it. A part is a button to a screen reader and to the keys; while one is pinned, what it isn't tied to is faint.
 * The page holds which one is.
 */
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"

/** An SVG element as data, its colours and what it names written into its attributes. */
export interface Shape {
  readonly tag: string
  readonly attrs: Readonly<Record<string, string>>
  readonly children?: ReadonlyArray<Shape | string> | undefined
}

/** What is painted in one go of a part, or of none. A `clear` one draws nothing: it takes a press beside its part. */
export interface Piece {
  readonly part?: string | undefined
  readonly clear?: boolean | undefined
  readonly shapes: ReadonlyArray<Shape>
}

/** A part a reader may press. */
export interface Pressed {
  readonly name: string
  /** The parts that stay lit while it is pinned. */
  readonly tied: ReadonlyArray<string>
  /** Where the part links to: its press takes the link's place, so the page says it. */
  readonly link?: string | undefined
}

/** A drawing as plain JSON, what `partsOf` makes: its pieces in the order they are painted, and the parts to press. */
export interface Parts {
  /** The `svg`'s own attributes: its size, its face and its name. */
  readonly attrs: Readonly<Record<string, string>>
  /** The rule for a dark `data-theme`, under the `attribute` scheme. */
  readonly css?: string | undefined
  readonly description: string
  readonly defs: ReadonlyArray<Shape>
  readonly pieces: ReadonlyArray<Piece>
  readonly pressed: Readonly<Record<string, Pressed>>
}

/** What a page does with a drawing's parts. */
export interface PartsViewOptions<Msg> {
  /** The part pinned, none by default: what it isn't tied to is faint. One this drawing can't press pins nothing. */
  readonly pinned?: string | undefined
  /**
   * A part was pressed, by a click, a tap, Enter or Space; or, while one is pinned, none was (`undefined`): a press
   * in the drawing beside its parts, or Escape in it. A press elsewhere on the page is the page's own to hear.
   */
  readonly onPress: (part: string | undefined) => Msg
  /** A mouse came over a part, or left it (`undefined`). A finger says nothing: it presses. */
  readonly onPoint?: ((part: string | undefined) => Msg) | undefined
}

const FADED = "0.2"

/** Chrome rings what a mouse has pressed in an `svg`, as it does nowhere else: the ring is for the keys. */
const RING = ".ed-root:focus,.ed-root [role=button]:focus:not(:focus-visible){outline:none}"

const shapesOf = <Msg>(
  h: Html.H<Msg>,
  shapes: ReadonlyArray<Shape | string>
): ReadonlyArray<View.Content<Msg> | string> =>
  Array.map(
    shapes,
    (s) => typeof s === "string" ? s : h.el(s.tag).attrs(s.attrs).children(shapesOf(h, s.children ?? []))
  )

/**
 * A drawing whose parts a reader presses. Each piece is a `<g data-part>`, with `data-state` `pinned` or `faded` for a
 * page's own CSS. Each part is a stop of Tab, in the order they are painted: for a drawing of hundreds, name only some
 * (`partsOf`'s `press`), or take a board, whose arrows walk them. A key pressed on a part goes no farther up the page's
 * view, as Effect UI gives an event to one element: hear the page's own keys on the document, and leave an Escape that
 * is `defaultPrevented`, which let a part go.
 *
 * ```ts
 * // On the server or in the build:
 * const drawing = partsOf(scene, { tied: GraphView.tied(Flowchart)(model) })
 * // On the page, in a view, over the page's own state:
 * PartsView(h, drawing, { pinned: model.pinned, onPress: (part) => Message.Pressed({ part }) })
 * ```
 *
 * @stability experimental
 */
export const PartsView = <Msg>(h: Html.H<Msg>, parts: Parts, options: PartsViewOptions<Msg>): View.Content<Msg> => {
  const { onPoint, onPress, pinned } = options
  const lit = Option.map(
    Option.flatMap(Option.fromUndefinedOr(pinned), (part) => Record.get(parts.pressed, part)),
    ({ tied }) => new Set([pinned, ...tied])
  )
  const isFaded = (part: string | undefined) => part !== undefined && Option.exists(lit, (all) => !all.has(part))
  // The first piece of a part is its button; the others take a press for it, and a reader hears of one part once.
  const buttons = new Set<string>()
  const pieces = Array.map(parts.pieces, ({ clear, part, shapes }) => {
    const faded = isFaded(part)
    const piece = h.g.children(shapesOf(h, shapes)).attrs(
      clear === true ? { "aria-hidden": "true" } : {
        "data-part": part,
        "data-state": faded ? "faded" : Option.isSome(lit) && part === pinned ? "pinned" : undefined,
        opacity: faded ? FADED : undefined
      }
    )
    const pressed = part === undefined ? Option.none() : Record.get(parts.pressed, part)
    if (part === undefined || Option.isNone(pressed)) return piece.attrs({ "pointer-events": "none" })
    const taking = piece.attrs({ "pointer-events": "all", style: "cursor:pointer" }).on("click", () => onPress(part))
    const taken = onPoint === undefined ? taking : taking
      .on("pointerenter", ({ pointerType }) => pointerType === "mouse" ? onPoint(part) : undefined)
      .on("pointerleave", ({ pointerType }) => pointerType === "mouse" ? onPoint(undefined) : undefined)
    if (clear === true) return taken
    if (buttons.has(part)) return taken.attrs({ "aria-hidden": "true" })
    buttons.add(part)
    return taken.attrs({
      role: "button",
      tabindex: "0",
      "aria-label": pressed.value.name,
      "aria-pressed": part === pinned ? "true" : "false"
    }).on(
      "keydown",
      ({ key }) =>
        key === "Enter" || key === " "
          ? onPress(part)
          : key === "Escape" && pinned !== undefined
          ? onPress(undefined)
          : undefined,
      { preventDefault: true }
    )
  })
  // A press beside a part's shapes focuses the drawing, no stop of Tab, so the Escape after it is heard too.
  const svg = h.svg.attrs({ ...parts.attrs, tabindex: "-1" }).children(
    parts.description !== "" && h.el("desc").children(parts.description),
    parts.defs.length > 0 && h.el("defs").children(shapesOf(h, parts.defs)),
    pieces
  )
  // The rules stand beside the drawing in a box that draws none: a `<style>` in an `svg` fails to hydrate in happy-dom.
  return h.span.attrs({ style: "display:contents" }).children(
    h.el("style").children(RING + (parts.css ?? "")),
    pinned === undefined ? svg : svg
      .on("click", () => onPress(undefined))
      .on("keydown", ({ key }) => key === "Escape" ? onPress(undefined) : undefined, { preventDefault: true })
  )
}
