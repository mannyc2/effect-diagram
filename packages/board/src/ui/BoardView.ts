/**
 * Effect UI views for scenes and boards: the `effect-diagram/ui` entry. Effect 4.2.0 ships Effect UI inside `effect`,
 * so the views live in the one package (DECISIONS 1).
 *
 * - `DiagramView` draws a scene as keyed SVG elements, so a new frame patches only the marks that changed; server
 *   rendering ships no script for a page that only shows diagrams, responsive ones included.
 * - `BoardView` mounts a `Board` session: pointer and key events go to `Board.input`, hit-testing is `Scene.hit`
 *   with 24 px press plates (no hit bands), a `ResizeObserver` feeds `Board.resize`, the palette is CSS custom
 *   properties.
 * - `Figure` is a static diagram that re-forms when its box resizes, animating between forms.
 *
 * The views paint inline (`fill:var(--ed-accent,#3764cd)`, both schemes through `light-dark()` for `auto` and
 * `attribute`), not with classes in a `style` element: happy-dom fails to hydrate one inside an `svg` (s1 F7; Chrome
 * 158 hydrates it). Gradients, patterns, filters and clips sit in the view's own `<defs>`, each id (`ed-fx-…`) a
 * hash of what it draws with its colours resolved, so views on one page share a definition only where they draw the
 * same, and a dark view never takes a light one's. A live session rides in the props through `Schema.declare`, never serialized, and the Model is
 * a change counter, the view's zoom and how far a build has played: hydration ships no scene. One element takes one
 * mount, so one mount on the board's box takes the pointer, the wheel, a pinch and the box's size.
 *
 * @stability experimental
 * @since 1.0.0
 */
import type * as Look from "@effect-diagram/scene/Look"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import type * as Board from "../Board.ts"
import { DiagramBoard } from "./board/component.ts"
import type { BoardFeature } from "./board/definition.ts"

export type { BoardFeature } from "./board/definition.ts"
export { DiagramView, Responsive } from "./drawing/forms.ts"

/**
 * A live board. The session rides in the view's props through `Schema.declare`, so hydration ships only a change
 * counter (under 400 B), never a scene. Server and browser each make a session from the model, so both must measure
 * with the same tables (`Text.layerBuiltin`), or their first scenes differ.
 *
 * Given no width, the server writes every form switched by container queries (as `Responsive`), and the live board
 * starts in the form for the box it measures, so nothing re-forms on load. A scene that `scrolls` keeps the text
 * floor and its box scrolls; nothing shrinks it under the floor. Only draggable marks take `touch-action: none`
 * unless `zoom` is enabled, so a swipe on the ground scrolls the page. Zoom, a build, cards and copy are features
 * a page passes by name, each made by this module's export of that name, so a page loads only those it uses.
 * @stability experimental
 */
export const BoardView = <M, Msg>(
  h: Html.H<Msg>,
  board: Board.Board<M>,
  options?: {
    readonly scheme?: Look.Scheme | undefined
    readonly label?: string | undefined
    /** Zoom and pan, off by default: `zoom`. */
    readonly zoom?: BoardFeature<"Zoom"> | undefined
    /** A build played on the board's scene: `build(...)`. */
    readonly build?: BoardFeature<"Build"> | undefined
    /** The page's cards over the parts: `cards(...)`. */
    readonly cards?: BoardFeature<"Cards"> | undefined
    /** Copy as an image: `copy(...)`. */
    readonly copy?: BoardFeature<"Copy"> | undefined
    /**
     * The board's key among its parent's boards: two boards in one view each need one, and a new key starts the board
     * over (its zoom, the part held, the live region's words). None by default.
     */
    readonly key?: string | undefined
  }
): View.Content<Msg> => {
  const { key, ...view } = options ?? {}
  return DiagramBoard(h, { key, props: { board, ...view } })
}

export { copy } from "./board/copy.ts"
export { build, cards, zoom } from "./board/features.ts"
export { Figure } from "./figure.ts"
