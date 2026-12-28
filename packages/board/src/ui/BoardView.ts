/**
 * Effect UI views for scenes: the `effect-diagram/ui` entry. Effect 4.2 ships Effect UI inside `effect`, so the views
 * live in the one package (DECISIONS 1). A live board's view is `effect-diagram/BoardView`.
 *
 * - `DiagramView` draws a scene as keyed SVG elements, so a new frame patches only the marks that changed; server
 *   rendering ships no script for a page that only shows diagrams, responsive ones included.
 * - `Responsive` draws every form of a drawing, switched by container queries.
 * - `Figure` is a static diagram that re-forms when its box resizes, animating between forms.
 * - `PartsView` draws a drawing whose parts a reader presses, from the plain JSON `partsOf` makes of a scene: the page
 *   ships that data and this view, and none of the library.
 *
 * The views paint inline (`fill:var(--ed-accent,#3764cd)`, both schemes through `light-dark()` for `auto` and
 * `attribute`), not with classes in a `style` element: happy-dom fails to hydrate one inside an `svg` (Chrome 158
 * hydrates it). Gradients, patterns, filters and clips sit in the view's own `<defs>`, each id (`ed-fx-…`) a hash of
 * what it draws with its colours resolved, so views on one page share a definition only where they draw the same, and a
 * dark view never takes a light one's. Under `attribute`, each view brings the one rule for a dark `data-theme` beside
 * its drawing: in its own box, and `DiagramView` in a `span` that draws no box (`display:contents`).
 *
 * @stability experimental
 * @since 1.0.0
 */
export { DiagramView, Responsive } from "./drawing/forms.ts"
export { partsOf } from "./drawing/pieces.ts"
export type { PartsOptions } from "./drawing/pieces.ts"
export { Figure } from "./figure.ts"
export { PartsView } from "./partsView.ts"
export type { Parts, PartsViewOptions, Piece, Pressed, Shape } from "./partsView.ts"
