/**
 * What a type's drawing is made of, as the built-in types draw theirs (a `drawable`'s `drawing`, which returns a
 * scene):
 *
 * - Marks: `text`, `rect`, `path`, `circle`, `image`, `arrowHead`, `halo`; outlines of straight runs and quarter
 *   ellipses (`poly`, `lines`, `quarter`, `outline`) and SVG path data in a unit box (`unitPath`); marks that move and
 *   fade as one (`group`).
 * - Type and room: `fontOf` (a step of the look's type scale, as a style sets it), `wrapWhole`, `textBox`, `marginOf`,
 *   `strokeWidth`, `clamp`.
 * - One draw's marks as it paints them: a `board` (its layers `under`, `marks` and `over`, drawn in that order by
 *   `layered`; the boxes labels keep clear of; what painting found, `sayOn`).
 * - The scene: `heading` (the title) and `frameScene` (marks framed inside the margin, the title above), and `tinter`
 *   (an author's CSS colours as the look's tints).
 * - Placing by hand: overlap tests (`meets`, `hits`, `overlapArea`, `crosses`), the cheapest of candidate spots for a
 *   label (`cheapest`), lanes (`placeLane`, `packLanes1D`) and wrapping rows (`flowWrap`).
 * - The author's layout rules, for a type that places its parts itself: what a rule's targets name (`targetsOf`,
 *   `named`), `Nudge` after placement (`nudge`), or every rule reported unhonoured (`honorsNone`).
 * - The words a `describe` says, one way for every type: `says` (the head, counts, names and lines), with `counted`,
 *   `listed` and `namesOf`.
 * - A drawing as a visual of its parts (`partsOf`, each leaf sized as a `Sizing` says), and a drawing given as one
 *   (`pictured`: flowchart, sequence and pie draw theirs so).
 *
 * The family kits build on it: node-and-edge drawings through a layout engine, drawings on tracks, and charts.
 *
 * @since 1.0.0
 */
export * from "../internal/kits/describe.ts"
export * from "../internal/kits/dodge.ts"
export * from "../internal/kits/draw.ts"
export * from "../internal/kits/targets.ts"
export * from "../internal/kits/unhonored.ts"
export { partsOf, pictured, type Sizing } from "../internal/run/parts.ts"
