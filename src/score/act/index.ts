/**
 * `effect-diagram/score/act`: the kit a character is made from, for a figure that acts on a page or a diagram: time as
 * a remap, with freezes, snaps and beats planned back from a touch (`Time`); the touches themselves as data, checked
 * against the picture drawn at their time (`Contact`); one picture put in another with both maps, a part's anchor, the
 * floor under a point and layers stacked each through its view (`Put`); a page's layout as a picture (`Page`); an act
 * as data, its touches, how what it touches moves and the accents each style draws (`Act`); the engine a body's moves
 * are built by over its rig (`Engine`); the verbs as a contract any body keeps, three of them any body acts through
 * its rig alone (`Verbs`). A figure acting live, as a page's events come, plays its acts on a scene's act track
 * (`effect-diagram/score/scene`'s `ActTrack`). Motion chosen as dragology
 * chooses a drag is `effect-diagram/score/seek`, an entry of its own, since it carries the drag engine. No module here
 * reads a clock, a DOM or a browser.
 *
 * @since 0.1.0
 */
export * as Act from "./Act.ts"
export * as Contact from "./Contact.ts"
export * as Engine from "./Engine.ts"
export * as Page from "./Page.ts"
export * as Put from "./Put.ts"
export * as Time from "./Time.ts"
export * as Verbs from "./Verbs.ts"
