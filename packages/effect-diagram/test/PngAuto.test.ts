/**
 * `Png.layerAuto` on a host whose native resvg does not load: its workers where it has Web Workers, else resvg in WASM
 * on the calling fiber, and what its PNGs say where neither loads.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Png from "effect-diagram/Png"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as Result from "effect/Result"
import { vi } from "vitest"
import { files } from "./host.ts"

const absent = (pkg: string) => () => {
  throw new Error(`Cannot find package '${pkg}'`)
}
vi.mock("@resvg/resvg-js", () => {
  throw new Error("Cannot find package '@resvg/resvg-js'")
})

/** The engine taken, and whether a PNG is drawn. */
const taken = Effect.gen(function*() {
  const r = yield* Png.Rasterizer
  const png = yield* Effect.result(
    r.rasterize(`<svg xmlns="http://www.w3.org/2000/svg" width="3" height="2"/>`, { scale: 1 })
  )
  return { engine: r.engine, png }
}).pipe(Effect.provide(Layer.fresh(Png.layerAuto).pipe(Layer.provide(Layer.merge(files, Path.layer)))))

describe("Png.layerAuto without the native module", () => {
  it.effect("draws in WASM where there are no Web Workers", () =>
    Effect.gen(function*() {
      const { engine, png } = yield* taken
      expect(engine).toBe("resvg-wasm")
      expect(Result.isSuccess(png)).toBe(true)
    }))

  it.effect("draws a video's frames on workers where there are Web Workers", () =>
    Effect.gen(function*() {
      vi.stubGlobal("Worker", class {})
      yield* Effect.addFinalizer(() => Effect.sync(() => vi.unstubAllGlobals()))
      expect((yield* taken).engine).toBe("resvg-wasm-pool")
    }).pipe(Effect.scoped))

  it.effect("names the package its PNGs need where resvg in WASM does not load either", () =>
    Effect.gen(function*() {
      vi.doMock("@resvg/resvg-wasm", absent("@resvg/resvg-wasm"))
      yield* Effect.addFinalizer(() => Effect.sync(() => vi.doUnmock("@resvg/resvg-wasm")))
      const { engine, png } = yield* taken
      expect(engine).toBe("resvg-wasm")
      expect(Result.isFailure(png) ? png.failure.message : "").toMatch(
        /^PNGs need @resvg\/resvg-wasm, an optional peer dependency that did not load \(.*\): install it beside effect-diagram/
      )
    }).pipe(Effect.scoped))
})
