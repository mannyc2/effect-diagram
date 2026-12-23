/**
 * What a drawing is made of below kit/Sheet and kit/Graph:
 *
 * - Outlines of straight runs and quarter ellipses (`poly`, `lines`, `quarter`).
 * - Type and room: `fontOf` (a step of the look's type scale, as a style sets it), `wrapWhole`, `textBox`, `marginOf`,
 *   `strokeWidth`, `clamp`; and `tinter` (an author's CSS colours as the look's tints).
 * - Placing by hand: overlap tests (`meets`, `overlapArea`, `crosses`), the cheapest of candidate spots for a label
 *   (`cheapest`), lanes (`placeLane`, `packLanes1D`) and wrapping rows (`flowWrap`).
 * - What an author's layout rule names (`targetsOf`, `named`), and what dragging a part writes (`endMoved`,
 *   `valueDrag`).
 * - The words a `describe` says, one way for every type: `says` (the head, counts, names and lines), with `counted`,
 *   `listed` and `namesOf`.
 * - A drawing as a visual of its parts (`partsOf`, each leaf sized as a `Sizing` says), and a drawing given as one
 *   (`pictured`: flowchart, sequence and pie draw theirs so).
 *
 * @since 1.0.0
 */
export * from "../internal/kits/dodge.ts"
export { endMoved, valueDrag } from "../internal/kits/drag.ts"
export * from "../internal/kits/draw.ts"
export * from "../internal/kits/rules.ts"
export { partsOf, pictured, type Sizing } from "../internal/run/parts.ts"
