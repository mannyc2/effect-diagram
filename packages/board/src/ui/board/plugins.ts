/**
 * The board's view's plugins (`BoardView.plugins`), each in its own module and each generic in the board's model, so
 * a page loads only those it uses.
 */
export { build, type BuildOptions } from "./plugins/build.ts"
export { type Card, cards } from "./plugins/cards.ts"
export { copy } from "./plugins/copy.ts"
export { minimap } from "./plugins/minimap.ts"
export { snapGuides } from "./plugins/snapGuides.ts"
export { zoomHud } from "./plugins/zoomHud.ts"
