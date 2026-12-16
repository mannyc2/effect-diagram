// @vitest-environment happy-dom
/**
 * `copied`, what the copy plugin runs (feature 65), on a clipboard the test stands in for: the write starts before the
 * PNG exists, with the image as a promise the PNG settles (`Promise.withResolvers`, FINISH M6: no `new Promise` in the
 * views); a PNG that fails is the failure told; and a browser with no `Promise.withResolvers` is told so in words.
 */
import { describe, expect, it, vi } from "@effect/vitest"
import * as Png from "effect-diagram/Png"
import * as Effect from "effect/Effect"
import * as Predicate from "effect/Predicate"
import { copied } from "../../../board/src/ui/board/copy.ts"

type Data = Readonly<Record<string, Promise<Blob>>>

/** A clipboard that keeps what it is written and says, in `order`, when the write came. */
const standIn = (order: Array<string>) => {
  const items: Array<{ readonly data: Data }> = []
  vi.stubGlobal(
    "ClipboardItem",
    class {
      readonly data: Data
      constructor(data: Data) {
        this.data = data
      }
    }
  )
  vi.stubGlobal("navigator", {
    clipboard: {
      write: (xs: typeof items) => {
        order.push("write")
        items.push(...xs)
        // The write ends when its image does, as a browser's does.
        return (xs[0]?.data["image/png"] ?? Promise.reject(new Error("no image"))).then(() => undefined)
      }
    }
  })
  return items
}
const restored = Effect.sync(() => vi.unstubAllGlobals())

describe("copied: the picture on the clipboard, in words", () => {
  it.effect("starts the write before the PNG is made, and settles its image with the PNG's four bytes", () =>
    Effect.gen(function*() {
      const order: Array<string> = []
      const items = standIn(order)
      const png = () => Effect.sync(() => (order.push("png"), Uint8Array.of(137, 80, 78, 71)))
      const said = yield* copied(png)
      expect(said).toBe("Picture copied.")
      expect(order).toEqual(["write", "png"])
      const blob = yield* Effect.promise(() => items[0]?.data["image/png"] ?? Promise.reject(new Error("no image")))
      expect([items.length, blob.type, blob.size]).toEqual([1, "image/png", 4])
      expect([...new Uint8Array(yield* Effect.promise(() => blob.arrayBuffer()))]).toEqual([137, 80, 78, 71])
    }).pipe(Effect.ensuring(restored)))

  it.effect("tells the PNG's failure, and refuses the image the write waits for", () =>
    Effect.gen(function*() {
      const items = standIn([])
      const said = yield* copied(() => Effect.fail(new Png.PngError({ reason: "no rasterizer" })))
      expect(said).toBe("Couldn't copy the picture: no rasterizer")
      // The image the write was handed is refused with the PNG's own error.
      const why = yield* Effect.flip(Effect.tryPromise({
        try: () => items[0]?.data["image/png"] ?? Promise.resolve(new Blob()),
        catch: (e) => (Predicate.hasProperty(e, "reason") && Predicate.isString(e.reason) ? e.reason : "another error")
      }))
      expect(why).toBe("no rasterizer")
    }).pipe(Effect.ensuring(restored)))

  it.effect("says so where the browser has no Promise.withResolvers, and writes nothing", () =>
    Effect.gen(function*() {
      const order: Array<string> = []
      standIn(order)
      const own: unknown = Reflect.get(Promise, "withResolvers")
      Reflect.set(Promise, "withResolvers", undefined)
      const said = yield* copied(() => Effect.succeed(Uint8Array.of(1))).pipe(
        Effect.ensuring(Effect.sync(() => Reflect.set(Promise, "withResolvers", own)))
      )
      expect(said).toBe(
        "Couldn't copy the picture: this browser cannot hand the clipboard a picture that is still being made."
      )
      expect(order).toEqual([])
    }).pipe(Effect.ensuring(restored)))
})
