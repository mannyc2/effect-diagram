/**
 * Spec 07 §2.6's rule for the library: no module under `packages/` imports `effect/observability/*`, and none reads
 * the environment through `effect/Config` or `effect/ConfigProvider`. Exporting traces and reading knobs are the
 * host's (`apps/cli`), which hands the library what it read as layers.
 *
 * The check reads each module's text for the specifiers it imports, re-exports or loads; it is shown failing on a
 * planted module first, so that it finding nothing in the packages says something.
 */
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as String from "effect/String"

/** The specifiers a module's text imports from (`from "x"`, `import "x"`, `import("x")`). */
const SPECIFIER = /(?:\bfrom|\bimport)\s*\(?\s*["']([^"']+)["']/g

/** The host's own: exporters, and the environment read as configuration. */
const isHosts = (specifier: string): boolean =>
  String.startsWith(specifier, "effect/observability/") || specifier === "effect/observability" ||
  specifier === "effect/Config" || specifier === "effect/ConfigProvider"

/** The host's modules a text imports. */
const leaks = (text: string): ReadonlyArray<string> =>
  Array.filter(Array.map(Array.fromIterable(String.matchAll(SPECIFIER)(text)), (m) => m[1] ?? ""), isHosts)

describe("the library reads no environment and exports no telemetry (specs/07 §2.6)", () => {
  it("the check names each such import of a module, however it is written, and no other", () => {
    const planted = [
      `import * as Otlp from "effect/observability/Otlp"`,
      `import type { Config } from "effect/Config"`,
      `export * from 'effect/ConfigProvider'`,
      `const tracer = await import("effect/observability/OtlpTracer")`,
      `import * as Effect from "effect/Effect"`,
      `import * as Configured from "effect/Configured"`
    ]
    expect(leaks(Array.join(planted, "\n"))).toEqual([
      "effect/observability/Otlp",
      "effect/Config",
      "effect/ConfigProvider",
      "effect/observability/OtlpTracer"
    ])
  })

  layer(Layer.merge(BunFileSystem.layer, Path.layer))((it) => {
    it.effect("no module under packages/*/src imports one", () =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const packages = path.resolve(import.meta.dirname, "../../..")
        // Each package's src alone: a package's node_modules is not the library, and is long to walk.
        const sources = Array.flatten(
          yield* Effect.forEach(yield* fs.readDirectory(packages), (name) =>
            Effect.gen(function*() {
              const src = path.join(name, "src")
              if (!(yield* fs.exists(path.join(packages, src)))) return Array.empty<string>()
              const files = yield* fs.readDirectory(path.join(packages, src), { recursive: true })
              return Array.map(Array.filter(files, (file) => /\.(ts|tsx)$/.test(file)), (file) => path.join(src, file))
            }), { concurrency: 1 })
        )
        const found = yield* Effect.forEach(sources, (file) =>
          Effect.map(
            fs.readFileString(path.join(packages, file)),
            (text) => Array.map(leaks(text), (specifier) => `${file} imports ${specifier}`)
          ), { concurrency: 16 })
        // The library's packages: sixteen and the umbrella, each with modules of its own.
        expect(sources.length).toBeGreaterThan(400)
        expect(Array.flatten(found)).toEqual([])
      }))
  })
})
