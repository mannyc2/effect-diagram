/**
 * A manual check: the package against one commit of Effect's main branch, through pkg.pr.new. CI ran it as
 * L-effect-main until Effect 4.2.0 shipped, its end condition; with the pin at 4.2.0 and one package nothing runs on
 * two copies of effect, so CI no longer does. Swaps effect and @effect/vitest for that commit's builds, reports
 * whether its version is inside the package's peer range (reported, not failed), then runs the stages of `ready`
 * that depend on Effect: types, tests, laws, gone, pure and bytes.
 *
 *   bun bench/effect-main.ts [--commit <sha>] [--in-place] [--keep]
 *
 * It works in a scratch clone of this commit (shared objects, a copy-on-write node_modules), so the worktree's
 * install is untouched; --in-place swaps them in the checkout it runs in. The default is 14218bb, main's newest
 * commit with a pkg.pr.new build when the pin moved to 4.2.0 (2026-12-02); 4.2.0 itself is b16fde2, main's
 * Version Packages commit.
 */
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { plain, ROOT } from "./lib/workspace.ts"

export const PINNED = "14218bb"
const argv = process.argv.slice(2)
const shaAt = argv.indexOf("--commit")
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

// The scratch clone is the only folder this script deletes, by the exact path mkdtemp returned; `dir` may be the
// repository itself (--in-place) and is never deleted.
const scratch = inPlace ? undefined : fs.mkdtempSync(path.join(os.tmpdir(), "ed-effect-main-"))
const dir = scratch ?? ROOT
if (scratch !== undefined) {
  const head = must(sh(["git", "rev-parse", "HEAD"], ROOT), "git rev-parse")
  must(sh(["git", "clone", "--quiet", "--shared", "--no-checkout", ROOT, scratch], ROOT), "git clone")
  must(sh(["git", "checkout", "--quiet", "--detach", head], scratch), "git checkout")
  must(
    sh(["cp", "-c", "-R", path.join(ROOT, "node_modules"), path.join(scratch, "node_modules")], ROOT),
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
if (scratch !== undefined) {
  if (keep) console.log(`  kept ${scratch}`)
  else fs.rmSync(scratch, { recursive: true, force: true })
}
process.exit(ready.code)
