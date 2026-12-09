/**
 * The manifest, dist/pages.json: each page's files (its HTML, the stylesheet, every script it loads, followed through
 * static imports) and its bytes, those files gzipped at level 6 and summed (scripts/lazy.ts reads the playground's).
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Number from "effect/Number"
import * as Path from "effect/Path"
import type { PlatformError } from "effect/PlatformError"
import * as Record from "effect/Record"
import * as Ref from "effect/Ref"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import type { Site } from "../views.ts"
import { Pages, type Route } from "./pages.ts"
import { Folders, write } from "./site.ts"

/** A script's static import of a chunk beside it; a dynamic one (`import(`) is not followed. */
const staticImport = /(?:from|import)\s*(\(\s*)?"\.\/([^"]+\.js)"/g

/** JSON text, two spaces deep. */
const encodeIndented = /*#__PURE__*/ Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown, { space: 2 }))

/** Writes pages.json: the gzipped bytes a page averages. */
export const manifest = Effect.fn("docs/build/manifest/manifest")(function*(site: Site) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const { dist } = yield* Folders
  const routes = yield* Ref.get((yield* Pages).routes)
  // A script's imports and a file's gzipped bytes, read once however many pages load the file.
  const importsOf = new Map<string, ReadonlyArray<string>>()
  const bytesOf = new Map<string, number>()
  const imports = Effect.fnUntraced(function*(file: string) {
    const known = importsOf.get(file)
    if (known !== undefined) return known
    const text = yield* fs.readFileString(path.join(dist, "assets", file))
    const found = Array.map(
      Array.filter(Array.fromIterable(String.matchAll(text, staticImport)), (m) => m[1] === undefined),
      (m) => m[2]!
    )
    importsOf.set(file, found)
    return found
  })
  const gzipped = Effect.fnUntraced(function*(file: string) {
    const known = bytesOf.get(file)
    if (known !== undefined) return known
    const bytes = Bun.gzipSync(new Uint8Array(yield* fs.readFile(path.join(dist, file))), { level: 6 }).length
    bytesOf.set(file, bytes)
    return bytes
  })
  /** The scripts a page's entries load, followed through their static imports, in order of their names. */
  const closure = Effect.fnUntraced(function*(names: ReadonlyArray<string>) {
    const seen = new Set<string>()
    const visit: (file: string) => Effect.Effect<void, PlatformError> = Effect.fnUntraced(function*(file: string) {
      if (seen.has(file)) return
      seen.add(file)
      yield* Effect.forEach(yield* imports(file), visit, { concurrency: 1, discard: true })
    })
    yield* Effect.forEach(names, (name) => visit(`${name}.js`), { concurrency: 1, discard: true })
    return Array.sort(Array.fromIterable(seen), String.Order)
  })
  const pageOf = Effect.fnUntraced(function*(r: Route) {
    const files = [
      r.file,
      r.stylesheet ?? "assets/site.css",
      ...Array.map(yield* closure(r.entries), (f) => `assets/${f}`)
    ]
    const bytes = Number.sumAll(yield* Effect.forEach(files, gzipped, { concurrency: 1 }))
    return [r.path, { files, bytes }] as const
  })
  const pages = Record.fromEntries(yield* Effect.forEach(routes, pageOf, { concurrency: 1 }))
  yield* write("pages.json", `${yield* encodeIndented({ commit: site.commit, pages })}\n`)
  const total = Number.sumAll(Array.map(Record.values(pages), (p) => p.bytes))
  return Math.round(total / routes.length)
})
