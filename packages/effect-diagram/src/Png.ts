/**
 * PNG from a scene through a `Rasterizer` service: a WASM rasterizer in the CLI and the MCP server (so an agent can
 * look at what it drew), the browser's canvas in pages. Fonts are embedded before rasterizing: `write` writes the SVG
 * with every font inlined through `Text.Fonts`, on the look's canvas colour.
 *
 * `layerWasm` is resvg compiled to WASM (`@resvg/resvg-wasm`, an optional peer dependency: without it a PNG fails
 * with a `PngError` that names the package to install). On the first PNG, once per layer, it reads the WASM file and
 * the default face as TrueType (resvg reads no WOFF2) through `FileSystem` and `Path`, which the bins' platform layer
 * provides; a host without them fails only its PNGs. It
 * resolves the drawing's CSS custom properties, which resvg does not read, sets faces the SVG embeds as TrueType or
 * OpenType, and keeps a PNG's longer side within 8,000 px, the most a vision model takes.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import type * as Look from "./Look.ts"
import type * as Scene from "./Scene.ts"
import * as Svg from "./Svg.ts"
import type * as Text from "./Text.ts"

// @effect-diagnostics-next-line schemaClassMissingBrand:off
export class PngError extends /*#__PURE__*/ Schema.TaggedError<PngError>()("PngError", { reason: Schema.String }) {}

/** SVG text to PNG bytes, `scale` device pixels per CSS pixel. */
export class Rasterizer extends /*#__PURE__*/ Context.Service<Rasterizer, {
  readonly rasterize: (svg: string, options: { readonly scale: number }) => Effect.Effect<Uint8Array, PngError>
}>()("effect-diagram/Png/Rasterizer") {}

/** A colour that cannot leave its attribute. */
const SAFE = /^[#\w(),.% -]+$/

/** The scene as a PNG, its fonts embedded, on the look's canvas (the scene's own without a look), at `scale` (2). */
export const write: (
  scene: Scene.Scene,
  options?: {
    readonly scale?: number | undefined
    readonly scheme?: "light" | "dark" | undefined
    readonly look?: Look.Look | undefined
  }
) => Effect.Effect<Uint8Array, PngError | Text.FontError, Rasterizer | Text.Fonts> = /*#__PURE__*/ Effect.fn(
  "effect-diagram/Png/write"
)(function*(scene, options) {
  const [dark, look, own] = [options?.scheme === "dark", options?.look, scene.palette["canvas"]]
  const canvas = look === undefined
    ? (dark ? own?.dark : undefined) ?? own?.light
    : (dark ? look.dark ?? look.light : look.light).canvas
  const svg = yield* Svg.writeWithFonts(scene, { scheme: dark ? "dark" : "light" })
  const backed = svg.replace(
    /^<svg[^>]*>/,
    (open) =>
      `${open}<rect width="100%" height="100%" fill="${canvas !== undefined && SAFE.test(canvas) ? canvas : "#fff"}"/>`
  )
  return yield* (yield* Rasterizer).rasterize(backed, { scale: options?.scale ?? 2 })
})

const LONGEST = 8000
const FACE = "Geist ED"

/** resvg reads no custom properties: each `var(--ed-x)` becomes the value the drawing's palette class gives it. */
const literal = (svg: string): string => {
  const values = new Map<string, string>()
  for (const [, k = "", v = ""] of svg.matchAll(/--(ed-[\w-]+):([^;}]+)/g)) if (!values.has(k)) values.set(k, v)
  return svg.replace(/var\(--(ed-[\w-]+)\)/g, (all, k: string) => values.get(k) ?? all)
}

/** The faces the SVG embeds that resvg reads: TrueType and OpenType data URLs. */
const embedded = (svg: string): Array<Uint8Array> =>
  [...svg.matchAll(/url\("data:font\/(?:ttf|otf|sfnt);base64,([A-Za-z0-9+/=]+)"\)/g)].flatMap(([, data = ""]) => {
    const r = Base64.decode(data)
    return Result.isSuccess(r) ? [r.success] : []
  })

const failed = (cause: unknown) => new PngError({ reason: cause instanceof Error ? cause.message : String(cause) })

/** resvg is an optional peer dependency: a host without it is told which package to install. */
const missing = (cause: unknown) =>
  new PngError({
    reason: `PNGs need @resvg/resvg-wasm, an optional peer dependency that did not load (${
      failed(cause).reason
    }): install it beside effect-diagram, as \`bun add @resvg/resvg-wasm\``
  })

/**
 * resvg in WASM, with the default face: the module, its WASM and the face's three weights are read on the first PNG,
 * once per layer, so a command that draws none never loads them, and a host without them fails only its PNGs.
 * @stability unstable
 */
export const layerWasm: Layer.Layer<Rasterizer, PngError, FileSystem.FileSystem | Path.Path> = /*#__PURE__*/ Layer
  .effect(
    Rasterizer,
    /*#__PURE__*/ Effect.gen(function*() {
      const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
      const read = (url: URL) => Effect.mapError(Effect.flatMap(path.fromFileUrl(url), fs.readFile), failed)
      const loaded = yield* Effect.cached(Effect.gen(function*() {
        const resvg = yield* Effect.tryPromise({ try: () => import("@resvg/resvg-wasm"), catch: missing })
        const where = (spec: string) => Effect.try({ try: () => new URL(import.meta.resolve(spec)), catch: missing })
        const wasm = yield* Effect.flatMap(where("@resvg/resvg-wasm/index_bg.wasm"), read)
        // One WASM instance per process: a second layer finds it loaded.
        yield* Effect.tryPromise({ try: () => resvg.initWasm(wasm), catch: failed }).pipe(
          Effect.catchIf((e) => e.reason.includes("Already initialized"), () => Effect.void)
        )
        const faces = yield* Effect.forEach(
          [400, 500, 600],
          (w) => read(new URL(`../fonts/geist-${w}.ttf`, import.meta.url)),
          { concurrency: 1 }
        )
        return (svg: string, fonts: Array<Uint8Array>, value: number) =>
          new resvg.Resvg(svg, {
            fitTo: { mode: "zoom", value },
            font: {
              fontBuffers: [...fonts, ...faces],
              defaultFontFamily: FACE,
              sansSerifFamily: FACE,
              monospaceFamily: FACE
            }
          })
      }))
      return Rasterizer.of({
        rasterize: (text, { scale }) =>
          Effect.flatMap(loaded, (draw) =>
            Effect.try({
              try: () => {
                const [svg, fonts] = [literal(text), embedded(text)]
                const first = draw(svg, fonts, scale)
                const longest = Math.max(first.width, first.height) * scale
                const fitted = longest <= LONGEST ? first : draw(svg, fonts, (scale * LONGEST) / longest)
                return fitted.render().asPng()
              },
              catch: failed
            }))
      })
    })
  )
