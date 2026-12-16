/**
 * Builds a package's dist/: JavaScript and declarations by the Effect-patched tsc (tsconfig.build.json), then the
 * `./x.ts` imports the declarations keep rewritten to `./x.js`, as tsc does in the JavaScript (today's
 * scripts/rewrite-dts.ts).
 *
 *   bun bench/build.ts [name...]     (default: every package with a build config)
 *
 * A name is a package's, or its folder's. Packages build in dependency order, since each compiles against the
 * declarations of those it imports, and a named package's dependencies in the workspace that have no dist/ yet build
 * first. The packages of one level of that order, which import only packages of the levels before it, build at once.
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
import { dependenciesOf, type Package, packages, ROOT } from "./lib/workspace.ts"

/** Packages named on the command line that have no build config. */
class NoBuildConfig
  extends Schema.TaggedError<NoBuildConfig, { readonly "~effect-diagram/bench/NoBuildConfig": unique symbol }>()(
    "NoBuildConfig",
    { names: Schema.String }
  )
{
  override get message(): string {
    return `no build config for: ${this.names}`
  }
}

/** One package's dist/, built by tsc (its output shown as it runs), and its declarations' imports rewritten. */
const buildOne = Effect.fnUntraced(function*(pkg: Package) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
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

/** How many packages of a level build at once: each tsc builds on several threads of its own. */
const BUILDS_AT_ONCE = 4

/**
 * The packages in levels: a package's level is one past the highest level of the packages among them it depends on, so
 * a level's packages depend only on the levels before it and build side by side.
 */
const levelsOf = (pkgs: ReadonlyArray<Package>): ReadonlyArray<ReadonlyArray<Package>> => {
  const level = new Map<string, number>()
  const of = (pkg: Package): number => {
    const known = level.get(pkg.name)
    if (known !== undefined) return known
    const own = Array.reduce(dependenciesOf(pkg, pkgs), 0, (most, dep) => Math.max(most, of(dep) + 1))
    level.set(pkg.name, own)
    return own
  }
  const depth = Array.map(pkgs, of)
  return Array.makeBy(
    Array.reduce(depth, 0, (most, d) => Math.max(most, d + 1)),
    (at) => Array.filter(pkgs, (_, i) => depth[i] === at)
  )
}

/** Whether a package is the one a command-line name means: its own name, or its folder's. */
const isNamed = (pkg: Package, name: string): boolean =>
  pkg.name === name || String.endsWith(pkg.dir, `/packages/${name}`)

Host.main(Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const asked = Array.drop(process.argv, 2)
  // In dependency order: a package compiles against the declarations of the packages it imports.
  const all = yield* packages()
  const buildable = yield* Effect.filter(all, (pkg) => fs.exists(path.join(pkg.dir, "tsconfig.build.json")), {
    concurrency: 1
  })
  const chosen = Array.filter(buildable, (pkg) => asked.length === 0 || Array.some(asked, (name) => isNamed(pkg, name)))
  if (asked.length > 0 && chosen.length !== asked.length) {
    const missing = Array.filter(asked, (name) => !Array.some(chosen, (pkg) => isNamed(pkg, name)))
    return yield* new NoBuildConfig({ names: Array.join(missing, ", ") })
  }
  // A named package's dependencies in the workspace, all the way down, that have no dist/ yet build before it.
  const below = (pkg: Package): ReadonlyArray<Package> =>
    Array.flatMap(dependenciesOf(pkg, buildable), (dep) => Array.append(below(dep), dep))
  const unbuilt = yield* Effect.filter(
    Array.flatMap(chosen, below),
    (pkg) => Effect.map(fs.exists(path.join(pkg.dir, "dist")), (built) => !built),
    { concurrency: 1 }
  )
  const wanted = Array.filter(buildable, (pkg) => Array.some([...unbuilt, ...chosen], (p) => p.name === pkg.name))
  for (const level of levelsOf(wanted)) {
    yield* Effect.forEach(level, buildOne, { concurrency: BUILDS_AT_ONCE, discard: true })
  }
}))
