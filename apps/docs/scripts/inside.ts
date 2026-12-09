/**
 * What the package's root entry holds, module by module, into apps/docs/examples/data/inside-root.json: the root
 * entry built by bench/lib/bytes.ts (minified, for a browser, Effect outside), and each source module's bytes in that
 * output as Bun's metafile counts them. Run it from anywhere:
 *
 *   bun apps/docs/scripts/inside.ts
 */
import * as Effect from "effect/Effect"
import { execSync } from "node:child_process"
import { writeFileSync } from "node:fs"
import { join, relative, resolve } from "node:path"
import { build, OUTSIDE } from "../../../bench/lib/bytes.ts"
import { SOURCE } from "../../../bench/lib/workspace.ts"

const repo = join(import.meta.dir, "../../..")
const src = join(repo, "packages/effect-diagram/src")
const entry = join(src, "index.ts")
const at = execSync("git rev-parse --short=8 HEAD", { cwd: repo, encoding: "utf8" }).trim()
const weighed = await Effect.runPromise(build(entry, { external: OUTSIDE, conditions: [SOURCE] }))
const out = await Bun.build({
  entrypoints: [entry],
  minify: true,
  target: "browser",
  external: [...OUTSIDE],
  conditions: [SOURCE],
  metafile: true
})
if (!out.success || out.metafile === undefined) throw new Error(out.logs.map(String).join("\n"))
const bytes = new Map<string, number>()
for (const output of Object.values(out.metafile.outputs)) {
  for (const [input, { bytesInOutput }] of Object.entries(output.inputs)) {
    const file = relative(src, resolve(repo, input))
    if (file.startsWith("..")) throw new Error(`a module outside the package's src: ${input}`)
    bytes.set(file, (bytes.get(file) ?? 0) + bytesInOutput)
  }
}
const modules = [...bytes].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).map(([file, n]) => ({ file, bytes: n }))
writeFileSync(
  join(repo, "apps/docs/examples/data/inside-root.json"),
  `${
    JSON.stringify(
      {
        at,
        command: "bun apps/docs/scripts/inside.ts",
        entry: ".",
        gzipped: weighed.gzipped,
        minified: weighed.minified,
        modules
      },
      null,
      2
    )
  }\n`
)
console.log(`examples/data/inside-root.json: ${modules.length} modules, ${weighed.gzipped} B gzipped`)
