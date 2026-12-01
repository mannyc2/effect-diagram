/**
 * tsc rewrites `./x.ts` imports to `./x.js` in emitted JavaScript but not in
 * declaration files. Do the same for the `.d.ts` files in dist.
 */
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Console, Effect, FileSystem, Path } from "effect"

const main = Effect.gen(function*() {
  const [fs, path] = yield* Effect.zip(FileSystem.FileSystem, Path.Path)
  const dist = path.join(import.meta.dirname, "..", "dist")
  const entries = (yield* fs.readDirectory(dist, { recursive: true })).filter((entry) => entry.endsWith(".d.ts"))
  const results = yield* Effect.forEach(
    entries,
    Effect.fnUntraced(function*(entry) {
      const file = path.join(dist, entry)
      const before = yield* fs.readFileString(file)
      const after = before.replace(/(["']\.\.?\/[^"']*)\.ts(["'])/g, "$1.js$2")
      if (after === before) return false
      yield* fs.writeFileString(file, after)
      return true
    }),
    { concurrency: "unbounded" }
  )
  const changed = results.filter((each) => each).length
  yield* Console.log(`rewrote imports in ${changed} declaration files`)
})

main.pipe(Effect.provide(BunServices.layer), BunRuntime.runMain)
