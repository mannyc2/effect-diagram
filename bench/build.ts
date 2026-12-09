/**
 * Builds a package's dist/: JavaScript and declarations by the Effect-patched tsc (tsconfig.build.json), then the
 * `./x.ts` imports the declarations keep rewritten to `./x.js`, as tsc does in the JavaScript (today's
 * scripts/rewrite-dts.ts).
 *
 *   bun bench/build.ts [effect-diagram]     (default: every package with a build config)
 */
import * as Array from "effect/Array"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Number from "effect/Number"
import * as Path from "effect/Path"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Host from "./lib/host.ts"
import { codeOf } from "./lib/proc.ts"
import { type Package, packages, ROOT } from "./lib/workspace.ts"

/** Packages named on the command line that have no build config. */
// @effect-diagnostics-next-line schemaClassMissingBrand:off
class NoBuildConfig extends Schema.TaggedError<NoBuildConfig>()("NoBuildConfig", { names: Schema.String }) {
  override get message(): string {
    return `no build config for: ${this.names}`
  }
}

/** One package's dist/, built by tsc (its output shown as it runs), and its declarations' imports rewritten. */
const buildOne = Effect.fnUntraced(function*(pkg: Package) {
  const [fs, path, spawner] = [
    yield* FileSystem.FileSystem,
    yield* Path.Path,
    yield* ChildProcessSpawner.ChildProcessSpawner
  ]
  const dist = path.join(pkg.dir, "dist")
  yield* fs.remove(dist, { recursive: true, force: true })
  const tsc = path.join(ROOT, "node_modules/.bin/tsc")
  const status = yield* spawner.spawn(
    ChildProcess.make(process.execPath, ["--bun", tsc, "-p", path.join(pkg.dir, "tsconfig.build.json")], {
      cwd: ROOT,
      stdin: "ignore",
      stdout: "inherit",
      stderr: "inherit"
    })
  ).pipe(Effect.flatMap((child) => child.exitStatus), Effect.scoped)
  if (codeOf(status) !== 0) return yield* new Host.Stop({ code: codeOf(status) })
  const files = yield* fs.readDirectory(dist, { recursive: true })
  const rewritten = yield* Effect.forEach(
    Array.filter(files, String.endsWith(".d.ts")),
    (file) =>
      Effect.gen(function*() {
        const full = path.join(dist, file)
        const before = yield* fs.readFileString(full)
        const after = String.replace(before, /(["']\.\.?\/[^"']*)\.ts(["'])/g, "$1.js$2")
        if (after === before) return 0
        yield* fs.writeFileString(full, after)
        return 1
      }),
    { concurrency: 1 }
  )
  const count = (yield* fs.readDirectory(dist, { recursive: true })).length
  yield* Console.log(`${pkg.name}: dist built (${count} files, ${Number.sumAll(rewritten)} declarations rewritten)`)
})

Host.main(Effect.gen(function*() {
  const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
  const asked = Array.drop(process.argv, 2)
  const chosen = yield* Effect.filter(
    yield* packages(),
    (pkg) =>
      asked.length === 0 || Array.contains(asked, pkg.name)
        ? fs.exists(path.join(pkg.dir, "tsconfig.build.json"))
        : Effect.succeed(false),
    { concurrency: 1 }
  )
  if (asked.length > 0 && chosen.length !== asked.length) {
    const missing = Array.filter(asked, (name) => !Array.some(chosen, (pkg) => pkg.name === name))
    return yield* new NoBuildConfig({ names: Array.join(missing, ", ") })
  }
  yield* Effect.forEach(chosen, buildOne, { concurrency: 1, discard: true })
}))
