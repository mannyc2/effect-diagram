/**
 * `effect-diagram/score/scene`: a scene, several things on one stage each a track, a fold over its own cues, all
 * anchored on one script's words and on each other, resolved into one plan with its problems and read at any time
 * with no clock (`Scene`, `Track`); and the tracks the library ships: a diagram's model, today's score unchanged
 * (`ModelTrack`), a figure's acts on the one engine (`ActTrack`), a camera that cuts, follows and frames a figure's
 * acts (`CameraTrack`), and a page's contacts, the inputs a take is filmed from (`PageTrack`). It is an entry of its
 * own, since its act track carries the drag engine. No module here reads a clock, a DOM or a browser.
 *
 * @since 0.1.0
 */
export * as ActTrack from "./ActTrack.ts"
export * as CameraTrack from "./CameraTrack.ts"
export * as ModelTrack from "./ModelTrack.ts"
export * as PageTrack from "./PageTrack.ts"
export * as Scene from "./Scene.ts"
export * as Track from "./Track.ts"
