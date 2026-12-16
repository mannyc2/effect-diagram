/**
 * A manual check: the package against one commit of Effect's main branch, through pkg.pr.new. CI ran it as
 * L-effect-main until Effect 4.2.0 shipped, its end condition; with the pin at 4.2.0 and one package nothing runs on
 * two copies of effect, so CI no longer does. Swaps effect and @effect/vitest for that commit's builds, reports
 * whether its version is inside the package's peer range (reported, not failed), then runs the stages of `ready`
 * that depend on Effect: types, tests, laws, gone and pure.
 *
 *   bun bench/effect-main.ts [--commit <sha>] [--in-place] [--keep]
 *
 * It works in a scratch clone of this commit (shared objects, a copy-on-write node_modules), so the worktree's
 * install is untouched; --in-place swaps them in the checkout it runs in. The default is 14218bb, main's newest
 * commit with a pkg.pr.new build when the pin moved to 4.2.0 (2026-12-02); 4.2.0 itself is b16fde2, main's
 * Version Packages commit.
 */
import * as Array from "effect/Array"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { flag, hasFlag } from "./lib/cli.ts"
import * as Host from "./lib/host.ts"
import * as Proc from "./lib/proc.ts"
import { plain, ROOT } from "./lib/workspace.ts"

export const PINNED = "14218bb"
const sha = flag("--commit") ?? PINNED
const inPlace = hasFlag("--in-place")
const keep = hasFlag("--keep")

/** A step that had to pass and did not: what it was, and its output. */
class StepFailed
  extends Schema.TaggedError<StepFailed, { readonly "~effect-diagram/bench/StepFailed": unique symbol }>()(
    "StepFailed",
    {
      what: Schema.String,
      output: Schema.String
    }
  )
{
  override get message(): string {
    return `${this.what} failed:\n${this.output}`
  }
}

/** A command run in `cwd` with no colours: its exit code, and its output, stdout then stderr, plain and trimmed. */
const sh = (cmd: Array.NonEmptyReadonlyArray<string>, cwd: string) =>
  Effect.map(
    Proc.run(cmd, { cwd, env: { NO_COLOR: "1" } }),
    (ran) => ({ code: ran.code, text: String.trim(plain(`${ran.stdout}${ran.stderr}`)) })
  )

/** A command that has to pass: its output, or the step's failure. */
const must = Effect.fnUntraced(function*(cmd: Array.NonEmptyReadonlyArray<string>, cwd: string, what: string) {
  const ran = yield* sh(cmd, cwd)
  if (ran.code !== 0) return yield* new StepFailed({ what, output: ran.text })
  return ran.text
})

const Installed = Schema.fromJsonString(Schema.Struct({ version: Schema.String }))
const Peers = Schema.fromJsonString(Schema.Struct({ peerDependencies: Schema.Struct({ effect: Schema.String }) }))
const decodeInstalled = Schema.decodeEffect(Installed)
const decodePeers = Schema.decodeEffect(Peers)

// The scratch clone is the only folder this script deletes, by the exact path the temporary folder got; the folder
// it works in may be the repository itself (--in-place) and is never deleted.
const scratchClone = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const scratch = yield* Effect.acquireRelease(
    fs.makeTempDirectory({ prefix: "ed-effect-main-" }),
    (dir) => keep ? Console.log(`  kept ${dir}`) : Effect.ignore(fs.remove(dir, { recursive: true, force: true }))
  )
  const head = yield* must(["git", "rev-parse", "HEAD"], ROOT, "git rev-parse")
  yield* must(["git", "clone", "--quiet", "--shared", "--no-checkout", ROOT, scratch], ROOT, "git clone")
  yield* must(["git", "checkout", "--quiet", "--detach", head], scratch, "git checkout")
  yield* must(
    ["cp", "-c", "-R", path.join(ROOT, "node_modules"), path.join(scratch, "node_modules")],
    ROOT,
    "cloning node_modules"
  )
  return scratch
})

const url = (name: string): string => `https://pkg.pr.new/Effect-TS/effect/${name}@${sha}`

/** Swaps effect in, reports the peer range, runs the stages: the stages' exit code. */
const check = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const dir = inPlace ? ROOT : yield* scratchClone
  yield* Console.log(`effect-main: effect and @effect/vitest at Effect-TS/effect@${sha} (pkg.pr.new) in ${dir}`)
  const t0 = performance.now()
  yield* must(
    [process.execPath, "add", "--dev", `effect@${url("effect")}`, `@effect/vitest@${url("@effect/vitest")}`],
    dir,
    "bun add"
  )
  const installed = (yield* decodeInstalled(
    yield* fs.readFileString(path.join(dir, "node_modules/effect/package.json"))
  )).version
  const range = (yield* decodePeers(
    yield* fs.readFileString(path.join(dir, "packages/effect-diagram/package.json"))
  )).peerDependencies.effect
  const inside = Bun.semver.satisfies(installed, range)
  yield* Console.log(
    `  installed effect ${installed} in ${((performance.now() - t0) / 1000).toFixed(1)} s; the peer range ${range} ${
      inside ? "includes" : "does not include"
    } it${inside ? "" : " (reported, not failed)"}`
  )
  const ready = yield* sh([process.execPath, "bench/ready.ts", "--only", "types,tests,laws,gone,pure"], dir)
  const shown = Array.filter(String.split(ready.text, "\n"), (line) => !String.startsWith(line, "       ok"))
  yield* Console.log(Array.join(Array.map(shown, (line) => `  ${line}`), "\n"))
  return ready.code
})

Host.main(Effect.gen(function*() {
  const code = yield* Effect.scoped(check)
  if (code !== 0) return yield* new Host.Stop({ code })
}))
