/**
 * `effect-diagram/ui`: the library's presenter for Effect UI (`@effect/ui`): the board, the core's Board as a
 * component a page draws with its type, its state and what a reader may do, whose events are what the core tells the
 * page; the still, a board a reader does nothing to, for a page that only shows diagrams; a board copied as a PNG; a
 * mark as Effect UI's view; and the plane, a picture's marks for a page that keeps a figure's pin itself. It holds no
 * rule of its own: what each does is the core's, and this entry writes Effect UI's view, sends the core's events as
 * messages and carries out what the core asks. Each name of its own is unstable, by
 * Effect's rule for an API that exposes another package, here Effect UI's: it changes as Effect UI does, which is
 * 0.0.0 and pinned here to one snapshot (the root package.json's catalog).
 *
 * @stability unstable
 */
export * as Board from "./Board.ts"
export * as Copy from "./Copy.ts"
export * as Marks from "./Marks.ts"
export * as Plane from "./Plane.ts"
export * as Still from "./Still.ts"
