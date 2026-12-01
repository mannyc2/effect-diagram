/**
 * `effect-diagram/score/seek`: motion chosen as dragology chooses a drag. An act's keys name the states a moment may
 * take and the goals its drawing must meet, and the drag engine, `Drag.solve` with no pointer, finds each key's state
 * from what it remembers (`Seek`). It is an entry of its own, beside the act kit's, since it carries the drag engine:
 * a page that plays an act kit's figure loads none of it. No module here reads a clock, a DOM or a browser.
 *
 * @since 0.1.0
 */
export * as Seek from "./Seek.ts"
