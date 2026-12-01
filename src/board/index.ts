/**
 * `effect-diagram/board`: the board, a diagram on a page and what a reader does to it, as data, with no DOM, no clock
 * and no framework: its Model, the events that reach it, `update`, which gives the next Model and what it asks of
 * whatever shows it, `shown`, the picture on screen, the kinds a page allows, and the elements a framework writes. An
 * Effect UI page loads `effect-diagram/ui`'s Board, this one as a component.
 */
export * from "../draw/Board.ts"
export * as Board from "../draw/Board.ts"
