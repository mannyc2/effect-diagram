/**
 * The PURE-mark gate: bench/lib/pure.ts over every module of every published package's src and every example's src
 * (the bins run code by design and are not checked).
 *
 *   bun bench/gates/pure.ts
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as String from "effect/String"
import { walk } from "../lib/files.ts"
import * as Host from "../lib/host.ts"
import { findings } from "../lib/pure.ts"
import { finish, packages, ROOT } from "../lib/workspace.ts"

const isModule = (name: string): boolean => /\.(ts|tsx|mts)$/.test(name) && !String.endsWith(name, ".d.ts")

Host.main(Effect.gen(function*() {
  const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
  // The examples are not published, but a page bundles them as it bundles the library (examples/parcel).
  const examples = path.join(ROOT, "examples")
  const shown = (yield* fs.exists(examples)) ? yield* fs.readDirectory(examples) : []
  const dirs = [
    ...Array.map(yield* packages(), (pkg) => path.join(pkg.dir, "src")),
    ...Array.map(shown, (name) => path.join(examples, name, "src"))
  ]
  const found = yield* Effect.forEach(dirs, (dir) => walk(dir, isModule), { concurrency: 1 })
  const files = Array.sort(Array.flatten(found), String.Order)
  const failures = yield* Effect.forEach(files, (file) =>
    Effect.gen(function*() {
      const each = yield* findings(file, yield* fs.readFileString(file))
      return Array.map(each, (f) => `${path.relative(ROOT, file)}:${f.line}:${f.column}: ${f.what}: ${f.text}`)
    }), { concurrency: 1 })
  yield* finish("pure", Array.flatten(failures), `${files.length} modules checked`)
}))
