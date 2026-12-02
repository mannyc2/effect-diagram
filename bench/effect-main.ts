/**
 * L-effect-main: the package against Effect's main branch, pinned to one commit through pkg.pr.new, from the first
 * day. Swaps effect and @effect/vitest for that commit's builds, reports whether its version is inside the package's
 * peer range (reported, not failed: the range widens when the release lands), then runs the stages of `ready` that
 * depend on Effect: types, tests, laws, gone, pure and bytes.
 *
 *   bun bench/effect-main.ts [--sha <commit>] [--in-place] [--keep]
 *
 * Locally it works in a scratch clone of this commit (shared objects, a copy-on-write node_modules), so the
 * worktree's install is untouched; CI passes --in-place on its own checkout. The pin is s1's commit (b65551a), the
 * only one the spikes ran on; Effect UI's views (step 12) need 9e39a91 or later.
 */
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { plain, ROOT } from "./lib/workspace.ts"

export const PINNED = "b65551a"
const argv = process.argv.slice(2)
const shaAt = argv.indexOf("--sha")
const sha = shaAt >= 0 ? argv[shaAt + 1]! : PINNED
const inPlace = argv.includes("--in-place")
const keep = argv.includes("--keep")
const sh = (cmd: ReadonlyArray<string>, cwd: string) => {
  const out = Bun.spawnSync([...cmd], { cwd, stdout: "pipe", stderr: "pipe", env: { ...process.env, NO_COLOR: "1" } })
  return { code: out.exitCode ?? 1, text: plain(`${out.stdout.toString()}${out.stderr.toString()}`).trim() }
}
const must = (r: { code: number; text: string }, what: string): string => {
  if (r.code !== 0) throw new Error(`${what} failed:\n${r.text}`)
  return r.text
}

let dir = ROOT
if (!inPlace) {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ed-effect-main-"))
  const head = must(sh(["git", "rev-parse", "HEAD"], ROOT), "git rev-parse")
  must(sh(["git", "clone", "--quiet", "--shared", "--no-checkout", ROOT, dir], ROOT), "git clone")
  must(sh(["git", "checkout", "--quiet", "--detach", head], dir), "git checkout")
  must(
    sh(["cp", "-c", "-R", path.join(ROOT, "node_modules"), path.join(dir, "node_modules")], ROOT),
    "cloning node_modules"
  )
}
const url = (name: string): string => `https://pkg.pr.new/Effect-TS/effect/${name}@${sha}`
console.log(`effect-main: effect and @effect/vitest at Effect-TS/effect@${sha} (pkg.pr.new) in ${dir}`)
const t0 = performance.now()
must(
  sh([process.execPath, "add", "--dev", `effect@${url("effect")}`, `@effect/vitest@${url("@effect/vitest")}`], dir),
  "bun add"
)
const installed = JSON.parse(fs.readFileSync(path.join(dir, "node_modules/effect/package.json"), "utf8"))
  .version as string
const range = JSON.parse(fs.readFileSync(path.join(dir, "packages/effect-diagram/package.json"), "utf8"))
  .peerDependencies.effect as string
const inside = Bun.semver.satisfies(installed, range)
console.log(
  `  installed effect ${installed} in ${((performance.now() - t0) / 1000).toFixed(1)} s; the peer range ${range} ${
    inside ? "includes" : "does not include"
  } it${inside ? "" : " (reported, not failed)"}`
)
const ready = sh([process.execPath, "bench/ready.ts", "--only", "types,tests,laws,gone,pure,bytes"], dir)
console.log(
  ready.text.split("\n").filter((line) => !line.startsWith("       ok")).map((line) => `  ${line}`).join("\n")
)
if (!inPlace) {
  if (keep) console.log(`  kept ${dir}`)
  else fs.rmSync(dir, { recursive: true, force: true })
}
process.exit(ready.code)
