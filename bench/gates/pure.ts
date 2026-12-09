/**
 * The PURE-mark gate: bench/lib/pure.ts over every module of every published package's src (the bins run code by
 * design and are not checked).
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
  const found = yield* Effect.forEach(yield* packages(), (pkg) => walk(path.join(pkg.dir, "src"), isModule), {
    concurrency: 1
  })
  const files = Array.sort(Array.flatten(found), String.Order)
  const failures = yield* Effect.forEach(files, (file) =>
    Effect.gen(function*() {
      const each = yield* findings(file, yield* fs.readFileString(file))
      return Array.map(each, (f) => `${path.relative(ROOT, file)}:${f.line}:${f.column}: ${f.what}: ${f.text}`)
    }), { concurrency: 1 })
  yield* finish("pure", Array.flatten(failures), `${files.length} modules checked`)
}))
