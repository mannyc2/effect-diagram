/**
 * `effect-diagram/browser`: the browser DOM wiring a framework presenter shares — event and measurement Streams
 * (`Browser`), and copying a rendered board element to a PNG via HTML-in-Canvas (`Copy`).
 *
 * @since 0.1.0
 */
export * as Browser from "../internal/browser/Board.ts"
export * as Copy from "../internal/browser/Copy.ts"
export { CopyFailed, image, isSupported, MOST, pixels } from "../internal/browser/Copy.ts"
