/**
 * The docs app uses the library as any app does (step 14's gate): every `effect-diagram` import names an entry of
 * the package's `exports`, nothing reaches into `internal/` or by a relative path into packages/, and the
 * character's own files never name the `@effect-diagram/source` condition (only the build's command line does).
 * Effect and Effect UI are allowed. No model SDK is imported and no model provider's API is named anywhere in the
 * app: the character offers tours, never a model.
 */
import * as BunServices from "@effect/platform-bun/BunServices"
import { describe, expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import type { PlatformError } from "effect/PlatformError"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { fileURLToPath } from "node:url"
import { appDir } from "../src/files.ts"
import { load } from "./load.ts"

/** A package.json's entries, as `exports` writes them. */
const Exports = Schema.fromJsonString(Schema.Struct({ exports: Schema.Record(Schema.String, Schema.Unknown) }))
/** A package.json's dependencies, by name. */
const Dependencies = Schema.fromJsonString(Schema.Struct({
  dependencies: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
  devDependencies: Schema.optional(Schema.Record(Schema.String, Schema.Unknown))
}))

const skip = new Set(["dist", "node_modules", ".build", "exp"])
const filesUnder = (
  dir: string,
  ext: RegExp
): Effect.Effect<ReadonlyArray<string>, PlatformError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const names = Array.filter(yield* fs.readDirectory(dir), (name) => !skip.has(name))
    const found = yield* Effect.forEach(names, (name) =>
      Effect.gen(function*() {
        const full = path.join(dir, name)
        const { type } = yield* fs.stat(full)
        return type === "Directory" ? yield* filesUnder(full, ext) : ext.test(name) ? [full] : []
      }), { concurrency: 1 })
    return Array.flatten(found)
  })

const decodeExports = Schema.decodeEffect(Exports)

const { exportsOf, pkgDir, root, sources } = await load(Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = path.join(appDir, "../..")
  const pkgDir = path.join(root, "packages/effect-diagram")
  const pkg = yield* decodeExports(yield* fs.readFileString(path.join(pkgDir, "package.json")))
  return { exportsOf: pkg.exports, pkgDir, root, sources: yield* filesUnder(appDir, /\.tsx?$/) }
}))
const exactEntries = new Set<string>()
const patternEntries: Array<readonly [string, string, string]> = []
for (const [k, v] of Record.toEntries(exportsOf)) {
  const full = k === "." ? "effect-diagram" : `effect-diagram/${String.slice(k, 2)}`
  const star = String.indexOf(full, "*")
  if (Option.isNone(star)) {
    exactEntries.add(full)
  } else {
    const src = typeof v === "object" && v !== null && "@effect-diagram/source" in v
      ? globalThis.String((v as Record.ReadonlyRecord<string, unknown>)["@effect-diagram/source"])
      : undefined
    if (src !== undefined) {
      patternEntries.push([String.slice(full, 0, star.value), String.slice(full, star.value + 1), src])
    }
  }
}
const isExported = Effect.fnUntraced(function*(spec: string) {
  if (exactEntries.has(spec)) return true
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  for (const [pre, suf, src] of patternEntries) {
    if (String.startsWith(spec, pre) && String.endsWith(spec, suf) && spec.length > pre.length + suf.length) {
      const mid = String.slice(spec, pre.length, suf.length === 0 ? undefined : -suf.length)
      if (!String.includes(mid, "/") && (yield* fs.exists(path.join(pkgDir, String.replace(src, "*", mid))))) {
        return true
      }
    }
  }
  return false
})

/** The specifiers a module imports. One the build writes from a template (`effect-diagram/types/${key}`) is left out. */
const specifiers = (text: string): ReadonlyArray<string> =>
  Array.filter(
    Array.map([...String.matchAll(text, /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/g)], (m) => m[1]!),
    (s) => !String.includes(s, "${")
  )

/** Model SDKs and AI modules: none belongs in the docs app. */
const MODEL_SDK =
  /^(@anthropic-ai\/|openai$|@openai\/|@google\/(generative-ai|genai)|@ai-sdk\/|ai$|langchain|@langchain\/|@effect\/ai|@mistralai\/|cohere-ai|ollama|groq-sdk|effect\/(unstable\/)?ai\b)/
/** Model providers' API hosts. */
const PROVIDER =
  /api\.anthropic\.com|api\.openai\.com|generativelanguage\.googleapis\.com|aiplatform\.googleapis\.com|api\.mistral\.ai|api\.cohere\.(ai|com)|api\.groq\.com|openrouter\.ai|bedrock-runtime/

const decodeDependencies = Schema.decodeEffect(Dependencies)

describe("the docs app's imports", () => {
  layer(BunServices.layer)((it) => {
    it.effect("name only the package's exports, never internal/ or a path into packages/", () =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const bad: Array<string> = []
        for (const file of sources) {
          const rel = path.relative(root, file)
          for (const spec of specifiers(yield* fs.readFileString(file))) {
            if (String.startsWith(spec, "effect-diagram") && !(yield* isExported(spec))) {
              bad.push(`${rel}: ${spec} is not an export of effect-diagram`)
            }
            if (/(^|\/)internal(\/|$)/.test(spec) && !String.startsWith(spec, "effect/")) {
              bad.push(`${rel}: ${spec} reaches into internal/`)
            }
            if (
              String.startsWith(spec, ".") &&
              String.startsWith(path.relative(root, path.join(file, "..", spec)), "packages/")
            ) {
              bad.push(`${rel}: ${spec} is a path into packages/`)
            }
          }
        }
        expect(bad).toEqual([])
      }))

    it.effect("keep the source condition out of the character's files", () =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const character = Array.filter(sources, (f) => String.includes(f, `${path.join("src", "character")}/`))
        expect(character.length).toBeGreaterThan(5)
        const naming: Array<string> = []
        for (const f of character) {
          if (String.includes(yield* fs.readFileString(f), "@effect-diagram/source")) {
            naming.push(path.relative(root, f))
          }
        }
        expect(naming).toEqual([])
      }))

    it.effect("import no model SDK and name no model provider", () =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const bad: Array<string> = []
        for (const file of sources) {
          for (const spec of specifiers(yield* fs.readFileString(file))) {
            if (MODEL_SDK.test(spec)) bad.push(`${path.relative(root, file)}: ${spec}`)
          }
        }
        for (const file of yield* filesUnder(appDir, /\.(tsx?|json|html|md|css)$/)) {
          if (file !== fileURLToPath(import.meta.url) && PROVIDER.test(yield* fs.readFileString(file))) {
            bad.push(`${path.relative(root, file)} names a model provider's API`)
          }
        }
        const deps = yield* decodeDependencies(
          yield* fs.readFileString(path.join(appDir, "package.json"))
        )
        for (const name of Record.keys({ ...deps.dependencies, ...deps.devDependencies })) {
          if (MODEL_SDK.test(name)) bad.push(`package.json: ${name}`)
        }
        expect(bad).toEqual([])
      }))
  })
})
