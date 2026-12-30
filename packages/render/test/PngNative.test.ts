/**
 * `Png.layerNative`: resvg's native module, which reads faces from files only. Over a file system of the tests' own
 * that notes the folders made for them: one for each set of faces, kept for the next drawing, gone with the layer. And
 * which engine `Png.layerAuto` takes where the native module loads.
 */
import * as Assets from "@effect-diagram/render/Assets"
import * as Png from "@effect-diagram/render/Png"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { broken, packageFiles } from "./packageFiles.ts"

const SVG =
  `<svg xmlns="http://www.w3.org/2000/svg" width="3" height="2"><rect width="1" height="2" fill="#c86432"/></svg>`

/** Folders as the platform makes them, none of them real: what each holds, and those taken away. */
const folders = (writeFails = false) => {
  const made: Array<
    {
      readonly dir: string
      readonly prefix: string | undefined
      readonly files: Map<string, Uint8Array>
      gone: boolean
    }
  > = []
  const { layer, read } = packageFiles({
    makeTempDirectoryScoped: (options) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          const folder = { dir: `/tmp/${made.length}`, prefix: options?.prefix, files: new Map(), gone: false }
          made.push(folder)
          return folder
        }),
        (folder) => Effect.sync(() => (folder.gone = true))
      ).pipe(Effect.map((folder) => folder.dir)),
    writeFile: (file, bytes) =>
      writeFails
        ? Effect.fail(broken("writeFile", file))
        : Effect.sync(() => {
          for (const f of made) {
            if (String.startsWith(file, `${f.dir}/`)) f.files.set(String.slice(file, f.dir.length + 1), bytes)
          }
        })
  })
  return { made, read, layer: Png.layerNative.pipe(Layer.provide(layer)) }
}

const face = (...bytes: ReadonlyArray<number>) => new Uint8Array(bytes)

const draw = (fonts?: ReadonlyArray<Uint8Array>) =>
  Effect.flatMap(Png.Rasterizer, (r) => r.rasterize(SVG, { scale: 2, fonts }))

describe("resvg as a native module", () => {
  it.effect("draws a PNG and a session's frames, and makes no folder where it is given no faces", () => {
    const { layer, made, read } = folders()
    return Effect.scoped(Effect.gen(function*() {
      const r = yield* Png.Rasterizer
      expect(r.engine).toBe("resvg-native")
      expect(Option.getOrNull(Assets.sizeOf(yield* draw()))).toEqual({ width: 6, height: 4 })
      if (r.session === undefined) return yield* Effect.die("it opens no sessions")
      const session = yield* r.session({ scale: 1, format: "rgba" })
      const frame = yield* session.render(SVG)
      expect([session.concurrency, frame.width, frame.height]).toEqual([1, 3, 2])
      expect([...frame.data.subarray(0, 8)]).toEqual([200, 100, 50, 255, 0, 0, 0, 0])
      expect(made).toEqual([])
      // The default face is named to it by its files, not read.
      expect(read).toEqual([])
    })).pipe(Effect.provide(layer))
  })

  it.effect("keeps a set of faces as files, one folder a set, until the layer ends", () =>
    Effect.gen(function*() {
      const { layer, made } = folders()
      yield* Effect.scoped(Effect.gen(function*() {
        const r = yield* Png.Rasterizer
        yield* draw([face(1, 2, 3), face(4)])
        // The same bytes in other arrays are the same set, for a session too.
        yield* draw([face(1, 2, 3), face(4)])
        if (r.session !== undefined) yield* r.session({ scale: 1, format: "png", fonts: [face(1, 2, 3), face(4)] })
        expect(made).toHaveLength(1)
        // As long, but not the same; the same, but in another order.
        yield* draw([face(1, 2, 9), face(4)])
        yield* draw([face(4), face(1, 2, 3)])
        expect(Array.map(made, (f) => [f.prefix, [...f.files]])).toEqual([
          ["effect-diagram-fonts-", [["face-0.ttf", face(1, 2, 3)], ["face-1.ttf", face(4)]]],
          ["effect-diagram-fonts-", [["face-0.ttf", face(1, 2, 9)], ["face-1.ttf", face(4)]]],
          ["effect-diagram-fonts-", [["face-0.ttf", face(4)], ["face-1.ttf", face(1, 2, 3)]]]
        ])
        expect(Array.map(made, (f) => f.gone)).toEqual([false, false, false])
      })).pipe(Effect.provide(layer))
      expect(Array.map(made, (f) => f.gone)).toEqual([true, true, true])
    }))

  it.effect("keeps the last 16 sets: one more takes the oldest's folder away", () => {
    const { layer, made } = folders()
    return Effect.gen(function*() {
      const gone = () => Array.flatMap(made, (f, i) => (f.gone ? [i] : []))
      yield* Effect.forEach(Array.range(0, 15), (n) => draw([face(n)]), { concurrency: 1 })
      expect([made.length, gone()]).toEqual([16, []])
      yield* draw([face(16)])
      expect([made.length, gone()]).toEqual([17, [0]])
    }).pipe(Effect.provide(layer))
  })

  it.effect("says why a face could not be written", () =>
    Effect.gen(function*() {
      const why = yield* Effect.flip(draw([face(1)]))
      expect(why).toBeInstanceOf(Png.PngError)
      expect(why.message).toContain("face-0.ttf")
    }).pipe(Effect.provide(folders(true).layer)))
})

it.effect("the engine a host is given is the native one where it loads", () =>
  Effect.gen(function*() {
    expect((yield* Png.Rasterizer).engine).toBe("resvg-native")
  }).pipe(Effect.provide(Png.layerAuto.pipe(Layer.provide(packageFiles().layer)))))
