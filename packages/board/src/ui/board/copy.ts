/**
 * Copy as an image, the live board's `copy` feature: Control or Command with C puts the board's picture on the
 * clipboard as a PNG the page makes, and the live region says whether it was copied.
 */
import type * as Png from "@effect-diagram/render/Png"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Predicate from "effect/Predicate"
import { type BoardFeature, featureOf } from "./definition.ts"
import { DiagramBoardMessage } from "./messages.ts"

const reasonOf = (e: unknown): string =>
  Predicate.hasProperty(e, "reason") ? String(e.reason) : e instanceof Error ? e.message : String(e)

/**
 * Feature 65: the picture on the clipboard as a PNG. The clipboard's write starts first, inside the key's listener and
 * its user activation, with the image as a promise the PNG settles; then the page's `copy` makes the PNG.
 */
const copied = (
  png: () => Effect.Effect<Uint8Array, Png.PngError | Text.FontError>
): Effect.Effect<DiagramBoardMessage> =>
  Effect.suspend(() => {
    const clipboard = globalThis.navigator?.clipboard
    if (clipboard === undefined || typeof ClipboardItem !== "function") {
      return Effect.succeed(DiagramBoardMessage.FailedCopyPicture({ reason: "this page has no clipboard." }))
    }
    let [made, failed] = [(_: Blob) => {}, (_: unknown) => {}]
    let settled = false
    // ClipboardItem takes the image as a Promise, made here so the write can start before the PNG exists.
    // @effect-diagnostics-next-line newPromise:off
    const image = new Promise<Blob>((resolve, reject) => ([made, failed] = [resolve, reject]))
    let written: Promise<void>
    try {
      written = clipboard.write([new ClipboardItem({ "image/png": image })])
    } catch (e) {
      settled = true
      failed(e)
      return Effect.succeed(DiagramBoardMessage.FailedCopyPicture({ reason: reasonOf(e) }))
    }
    // A PNG that fails rejects the write too; the PNG's failure is the one told.
    written.catch(() => undefined)
    return png().pipe(
      Effect.flatMap((bytes) => {
        settled = true
        made(new Blob([bytes.slice()], { type: "image/png" }))
        return Effect.tryPromise({ try: () => written, catch: reasonOf })
      }),
      Effect.onExit((exit) =>
        Exit.isSuccess(exit) || settled
          ? Effect.void
          : Effect.sync(() => {
            settled = true
            failed(Cause.squash(exit.cause))
          })
      ),
      Effect.match({
        onSuccess: () => DiagramBoardMessage.SucceededCopyPicture(),
        onFailure: (e) => DiagramBoardMessage.FailedCopyPicture({ reason: reasonOf(e) })
      })
    )
  })

const isAttributeDark = (): boolean => {
  const doc = globalThis.document
  if (doc === undefined) return false
  if (doc.documentElement?.getAttribute("data-theme") === "dark") return true
  if (doc.body?.getAttribute("data-theme") === "dark") return true
  return doc.querySelector?.("[data-theme=\"dark\"] .ed-board, .ed-board[data-theme=\"dark\"]") !== null
}

/**
 * Copy as an image for `BoardView`'s `copy`: Ctrl or Cmd with C on the board puts its picture on the clipboard as the
 * PNG `png` makes, such as `Png.write` with the page's `Rasterizer` and `Text.Fonts` provided; the live region says
 * whether it was copied. A page that never copies loads no rasterizer.
 * @stability experimental
 */
export const copy = (
  png: (
    scene: Scene.Scene,
    options: { readonly scale: number; readonly scheme: "light" | "dark"; readonly look: Look.Look }
  ) => Effect.Effect<Uint8Array, Png.PngError | Text.FontError>
): BoardFeature<"Copy"> =>
  featureOf("Copy", {
    copy: (v, scheme) => {
      const dark = scheme === "dark"
        ? true
        : scheme === "attribute"
        ? isAttributeDark()
        : scheme === "auto"
        ? globalThis.matchMedia?.("(prefers-color-scheme: dark)").matches === true
        : false
      const scale = globalThis.devicePixelRatio || 2
      const look = v.drawing((_d, _m, l) => l)
      return copied(() => png(v.onScreen(), { scale, scheme: dark ? "dark" : "light", look }))
    }
  })
