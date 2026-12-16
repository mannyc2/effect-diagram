/**
 * Copy as an image, what `plugins.copy` runs: the board's picture on the clipboard as a PNG the page makes, in the
 * scheme the board is drawn in, and the words the live region says of it.
 */
// `Promise.withResolvers` is ES2024 (Chrome 119, Firefox 121, Safari 17.4): `copied` says so where it is missing.
/// <reference lib="es2024.promise" />
import type * as Png from "@effect-diagram/render/Png"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Text from "@effect-diagram/text/Text"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Predicate from "effect/Predicate"

const reasonOf = (e: unknown): string =>
  Predicate.hasProperty(e, "reason") ? String(e.reason) : e instanceof Error ? e.message : String(e)

const COPIED = "Picture copied."
const TOO_OLD = "this browser cannot hand the clipboard a picture that is still being made."
const failed = (reason: string) => `Couldn't copy the picture: ${reason}`

/**
 * Feature 65: the picture on the clipboard as a PNG, in words. The clipboard's write starts first, inside the key's
 * listener and its user activation, with the image as a promise the PNG settles; then the page's `png` makes the PNG.
 */
export const copied = (png: () => Effect.Effect<Uint8Array, Png.PngError | Text.FontError>): Effect.Effect<string> =>
  Effect.suspend(() => {
    const clipboard = globalThis.navigator?.clipboard
    if (clipboard === undefined || typeof ClipboardItem !== "function") {
      return Effect.succeed(failed("this page has no clipboard."))
    }
    if (typeof Promise.withResolvers !== "function") return Effect.succeed(failed(TOO_OLD))
    let settled = false
    // ClipboardItem takes the image as a promise, settled from outside: the write starts before the PNG exists.
    const image = Promise.withResolvers<Blob>()
    let written: Promise<void>
    try {
      written = clipboard.write([new ClipboardItem({ "image/png": image.promise })])
    } catch (e) {
      settled = true
      image.reject(e)
      return Effect.succeed(failed(reasonOf(e)))
    }
    // A PNG that fails rejects the write too; the PNG's failure is the one told.
    written.catch(() => undefined)
    return png().pipe(
      Effect.flatMap((bytes) => {
        settled = true
        image.resolve(new Blob([bytes.slice()], { type: "image/png" }))
        return Effect.tryPromise({ try: () => written, catch: reasonOf })
      }),
      Effect.onExit((exit) =>
        Exit.isSuccess(exit) || settled
          ? Effect.void
          : Effect.sync(() => {
            settled = true
            image.reject(Cause.squash(exit.cause))
          })
      ),
      Effect.match({ onSuccess: () => COPIED, onFailure: (e) => failed(reasonOf(e)) })
    )
  })

const isAttributeDark = (): boolean => {
  const doc = globalThis.document
  if (doc === undefined) return false
  if (doc.documentElement?.getAttribute("data-theme") === "dark") return true
  if (doc.body?.getAttribute("data-theme") === "dark") return true
  return doc.querySelector?.("[data-theme=\"dark\"] .ed-board, .ed-board[data-theme=\"dark\"]") !== null
}

/** Whether the board is drawn dark: its scheme, as the page says it at the moment of the copy. */
export const isDark = (scheme: Look.Scheme | undefined): boolean =>
  scheme === "dark"
    ? true
    : scheme === "attribute"
    ? isAttributeDark()
    : scheme === "auto"
    ? globalThis.matchMedia?.("(prefers-color-scheme: dark)").matches === true
    : false
