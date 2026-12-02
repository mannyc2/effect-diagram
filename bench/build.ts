/**
 * Builds a package's dist/: JavaScript and declarations by the Effect-patched tsc (tsconfig.build.json), then the
 * `./x.ts` imports the declarations keep rewritten to `./x.js`, as tsc does in the JavaScript (today's
 * scripts/rewrite-dts.ts).
 *
 *   bun bench/build.ts [effect-diagram | effect-diagram-ui]...     (default: every package with a build config)
 */
import * as fs from "node:fs"
import * as path from "node:path"
import { packages, ROOT } from "./lib/workspace.ts"

const asked = process.argv.slice(2)
const chosen = packages().filter((pkg) =>
  (asked.length === 0 || asked.includes(pkg.name)) && fs.existsSync(path.join(pkg.dir, "tsconfig.build.json"))
)
if (asked.length > 0 && chosen.length !== asked.length) {
  throw new Error(`no build config for: ${asked.filter((name) => !chosen.some((pkg) => pkg.name === name)).join(", ")}`)
}
const tsc = path.join(ROOT, "node_modules/.bin/tsc")
for (const pkg of chosen) {
  const dist = path.join(pkg.dir, "dist")
  fs.rmSync(dist, { recursive: true, force: true })
  const run = Bun.spawnSync([process.execPath, "--bun", tsc, "-p", path.join(pkg.dir, "tsconfig.build.json")], {
    cwd: ROOT,
    stdout: "inherit",
    stderr: "inherit"
  })
  if (run.exitCode !== 0) process.exit(run.exitCode ?? 1)
  let rewritten = 0
  for (const file of fs.readdirSync(dist, { recursive: true, encoding: "utf8" })) {
    if (!file.endsWith(".d.ts")) continue
    const full = path.join(dist, file)
    const before = fs.readFileSync(full, "utf8")
    const after = before.replace(/(["']\.\.?\/[^"']*)\.ts(["'])/g, "$1.js$2")
    if (after !== before) {
      fs.writeFileSync(full, after)
      rewritten++
    }
  }
  console.log(
    `${pkg.name}: dist built (${
      fs.readdirSync(dist, { recursive: true }).length
    } files, ${rewritten} declarations rewritten)`
  )
}
