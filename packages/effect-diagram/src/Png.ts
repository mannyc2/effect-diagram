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
import * as String from "effect/String"
import { safeCssValue } from "./internal/scene/svg.ts"
import type * as Look from "./Look.ts"
import type * as Scene from "./Scene.ts"
import * as Svg from "./Svg.ts"
import type * as Text from "./Text.ts"

// @effect-diagnostics-next-line schemaClassMissingBrand:off -- tagged error class discriminated by _tag
export class PngError extends /*#__PURE__*/ Schema.TaggedError<PngError>()("PngError", { reason: Schema.String }) {}

/** SVG text to PNG bytes, `scale` device pixels per CSS pixel. */
export class Rasterizer extends /*#__PURE__*/ Context.Service<Rasterizer, {
  readonly rasterize: (svg: string, options: { readonly scale: number }) => Effect.Effect<Uint8Array, PngError>
}>()("effect-diagram/Png/Rasterizer") {}

const badScale = (scale: number): PngError | undefined =>
  Number.isFinite(scale) && scale > 0
    ? undefined
    : new PngError({ reason: `scale must be a positive finite number, got ${scale}` })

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
  const scale = options?.scale ?? 2
  const invalid = badScale(scale)
  if (invalid !== undefined) return yield* invalid
  const [dark, look, own] = [options?.scheme === "dark", options?.look, scene.palette["canvas"]]
  const canvas = look === undefined
    ? (dark ? own?.dark : undefined) ?? own?.light
    : (dark ? look.dark ?? look.light : look.light).canvas
  const svg = yield* Svg.writeWithFonts(scene, { scheme: dark ? "dark" : "light" })
  // A safe CSS value holds no `$`, so it is written as it is after the opening tag (`$&`).
  const fill = canvas !== undefined && safeCssValue(canvas) ? canvas : "#fff"
  const backed = String.replace(svg, /^<svg[^>]*>/, `$&<rect width="100%" height="100%" fill="${fill}"/>`)
  return yield* (yield* Rasterizer).rasterize(backed, { scale })
})

const LONGEST = 8000
const FACE = "Geist ED"
const STYLE = /(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi

/** resvg reads no custom properties: each `var(--ed-x)` inside `<style>` becomes the palette's literal value. */
const literal = (svg: string): string => {
  const values = new Map<string, string>()
  for (const [, , css = ""] of String.matchAll(svg, STYLE)) {
    for (const [, k = "", v = ""] of String.matchAll(css, /--(ed-[\w-]+):([^;}]+)/g)) {
      if (!values.has(k)) values.set(k, v)
    }
  }
  // pattern-exception: PAT-04 — each `var()` is read inside its `<style>` only (no Effect form: String.replace takes no replacer function)
  /* oxlint-disable effecttsgo/prefer-effect-string */
  return svg.replace(
    STYLE,
    (_, open: string, css: string, close: string) =>
      `${open}${css.replace(/var\(--(ed-[\w-]+)\)/g, (all, k: string) => values.get(k) ?? all)}${close}`
  )
  /* oxlint-enable effecttsgo/prefer-effect-string */
}

/** The faces embedded inside `<style>` that resvg reads: TrueType and OpenType data URLs. */
const embedded = (svg: string): Array<Uint8Array> => {
  const out: Array<Uint8Array> = []
  for (const [, , css = ""] of String.matchAll(svg, STYLE)) {
    for (
      const [, data = ""] of String.matchAll(css, /url\("data:font\/(?:ttf|otf|sfnt);base64,([A-Za-z0-9+/=]+)"\)/g)
    ) {
      const r = Base64.decode(data)
      if (Result.isSuccess(r)) out.push(r.success)
    }
  }
  return out
}

const failed = (cause: unknown) =>
  new PngError({ reason: cause instanceof Error ? cause.message : globalThis.String(cause) })

/** resvg is an optional peer dependency: a host without it is told which package to install. */
const missing = (cause: unknown) =>
  new PngError({
    reason: `PNGs need @resvg/resvg-wasm, an optional peer dependency that did not load (${
      failed(cause).reason
    }): install it beside effect-diagram, as \`bun add @resvg/resvg-wasm\``
  })

let wasmInit: Promise<void> | undefined

/** One shared WASM initialization per process; resets on unexpected errors so retries can succeed. */
const initOnce = (init: (wasm: Uint8Array) => Promise<void>, wasm: Uint8Array): Promise<void> => {
  if (wasmInit !== undefined) return wasmInit
  wasmInit = init(wasm).catch((e: unknown) => {
    if (String.includes(failed(e).reason, "Already initialized")) return
    wasmInit = undefined
    throw e
  })
  return wasmInit
}

/**
 * resvg in WASM, with the default face: the module, its WASM and the face's three weights are read on the first PNG,
 * once per layer (caching successes only so transient errors can retry), so a command that draws none never loads them,
 * and a host without them fails only its PNGs.
 * @stability unstable
 */
export const layerWasm: Layer.Layer<Rasterizer, PngError, FileSystem.FileSystem | Path.Path> = /*#__PURE__*/ Layer
  .effect(
    Rasterizer,
    /*#__PURE__*/ Effect.gen(function*() {
      const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
      const read = (url: URL) => Effect.mapError(Effect.flatMap(path.fromFileUrl(url), fs.readFile), failed)
      const load = Effect.gen(function*() {
        const resvg = yield* Effect.tryPromise({ try: () => import("@resvg/resvg-wasm"), catch: missing })
        const where = (spec: string) => Effect.try({ try: () => new URL(import.meta.resolve(spec)), catch: missing })
        const wasm = yield* Effect.flatMap(where("@resvg/resvg-wasm/index_bg.wasm"), read)
        yield* Effect.tryPromise({ try: () => initOnce(resvg.initWasm, wasm), catch: failed })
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
      })
      const loaded = yield* Effect.cachedWithTTL(load, (exit) => (exit._tag === "Success" ? Infinity : 0))
      return Rasterizer.of({
        rasterize: (text, { scale }) => {
          const invalid = badScale(scale)
          if (invalid !== undefined) return Effect.fail(invalid)
          return Effect.flatMap(loaded, (draw) =>
            Effect.try({
              try: () => {
                const [svg, fonts] = [literal(text), embedded(text)]
                const first = draw(svg, fonts, scale)
                let fitted: typeof first | undefined
                try {
                  const longest = Math.max(first.width, first.height) * scale
                  fitted = longest <= LONGEST ? first : draw(svg, fonts, (scale * LONGEST) / longest)
                  const image = fitted.render()
                  try {
                    return image.asPng()
                  } finally {
                    image.free()
                  }
                } finally {
                  if (fitted !== undefined && fitted !== first) fitted.free()
                  first.free()
                }
              },
              catch: failed
            }))
        }
      })
    })
  )
