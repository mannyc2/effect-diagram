/**
 * The library's own data, read from this repository into apps/docs/examples/data, where the examples that draw it
 * read it (committed, so a test never reads the repository's moving parts). Run it again to refresh them all:
 *
 *   bun apps/docs/scripts/facts.ts
 *
 * Each file records the commit it was read at. Lines are counted as `wc -l` counts them: every line of every `.ts`
 * file.
 */
import * as BunServices from "@effect/platform-bun/BunServices"
import * as Effect from "effect/Effect"
import { execFileSync, execSync } from "node:child_process"
import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, relative } from "node:path"
import { build, OUTSIDE } from "../../../bench/lib/bytes.ts"
import { entries, SOURCE } from "../../../bench/lib/workspace.ts"

const repo = join(import.meta.dir, "../../..")
const lib = join(repo, "packages/effect-diagram")
const out = join(repo, "apps/docs/examples/data")
const sh = (cmd: string): string => execSync(cmd, { cwd: repo, encoding: "utf8" }).trim()
const at = sh("git rev-parse --short=8 HEAD")
const save = (name: string, data: object): void => {
  writeFileSync(join(out, name), `${JSON.stringify({ at, ...data }, null, 2)}\n`)
  console.log(`examples/data/${name}`)
}
const lines = (file: string): number => readFileSync(file, "utf8").split("\n").length - 1
const tsFiles = (dir: string): ReadonlyArray<string> =>
  readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts")).map((f) => join(dir, f))
const sum = (files: ReadonlyArray<string>): number => files.reduce((n, f) => n + lines(f), 0)

// The rewrite's lanes: each merge into `rewrite`, from the lane's first commit to the merge.
const merges = sh("git log --first-parent --merges --reverse --format=%H%x09%cI%x09%s rewrite").split("\n").map(
  (row) => {
    const [hash, merged, subject] = row.split("\t") as [string, string, string]
    const lane = /^Merge (?:branch '?)?(?:lane\/)?([\w.-]+)/.exec(subject)?.[1] ?? subject
    const commits = sh(`git log --format=%cI ${hash}^1..${hash}^2`).split("\n").filter((s) => s !== "")
    return {
      lane,
      subject: subject.replace(/^Merge lane\/[\w.-]+:\s*/, ""),
      first: commits[commits.length - 1] ?? merged,
      merged,
      commits: commits.length,
      hash: hash.slice(0, 8)
    }
  }
)
save("rewrite-merges.json", { command: "git log --first-parent --merges rewrite", merges })

// Lines by folder of packages/effect-diagram/src, and each type's model and drawing against its Mermaid reader.
const src = join(lib, "src")
const top = readdirSync(src).filter((f) => f.endsWith(".ts")).map((f) => join(src, f))
const areas = [
  { area: "public modules", files: top },
  ...readdirSync(src).filter((d) => statSync(join(src, d)).isDirectory()).sort().map((d) => ({
    area: d,
    files: tsFiles(join(src, d))
  }))
].map(({ area, files }) => ({ area, files: files.length, lines: sum(files) }))
const types = readdirSync(join(src, "types")).sort().map((key) => {
  const dir = join(src, "types", key)
  const files = tsFiles(dir)
  const reader = files.filter((f) => f.endsWith("/mermaid.ts"))
  return { key, files: files.length, mermaid: sum(reader), model: sum(files.filter((f) => !reader.includes(f))) }
})
save("src-lines.json", { command: "wc -l over packages/effect-diagram/src/**/*.ts", areas, types })

// The Mermaid documentation's examples of each type, as the corpus test keeps them.
const corpusDir = join(lib, "test/corpus")
const corpus = readdirSync(corpusDir).filter((f) => f.endsWith("-docs.json")).sort().map((f) => ({
  key: f.replace(/-docs\.json$/, "").replace(/^git$/, "gitgraph"),
  examples: (JSON.parse(readFileSync(join(corpusDir, f), "utf8")) as ReadonlyArray<unknown>).length
}))
save("corpus.json", { command: "the entries of packages/effect-diagram/test/corpus/*-docs.json", corpus })

// Each entry's gzipped bytes, built alone by bench/lib/bytes.ts (minified for a browser, Effect outside, gzip level 6),
// but the entries no page loads: those the yardstick's config calls outside (the bins' and the test kits').
const outside = (JSON.parse(readFileSync(join(repo, "bench/configs/rewrite.json"), "utf8")) as {
  readonly bytes: { readonly outside: Readonly<Record<string, string>> }
}).bytes.outside
const rows: Array<{ readonly entry: string; readonly measured: number }> = []
for (const entry of await Effect.runPromise(Effect.provide(entries(), BunServices.layer))) {
  if (entry.subpath in outside) continue
  const { gzipped } = await Effect.runPromise(build(entry.file, { external: OUTSIDE, conditions: [SOURCE] }))
  rows.push({ entry: entry.subpath, measured: gzipped })
}
save("bytes.json", {
  command: "bench/lib/bytes.ts build of each entry a page can load (bench/configs/rewrite.json bytes.outside left out)",
  rows
})

// The package's entry points other than the 33 types, and its peers.
const pkg = JSON.parse(readFileSync(join(lib, "package.json"), "utf8"))
const exportsList = Object.keys(pkg.exports).filter((k) => !k.startsWith("./types/") && !k.includes("*"))
const typeEntries = Object.keys(pkg.exports).filter((k) => k.startsWith("./types/")).length
save("exports.json", { command: "packages/effect-diagram/package.json exports", exports: exportsList, typeEntries })
// The command's own package adds what only it needs (the library it runs is left out).
const cli = JSON.parse(readFileSync(join(repo, "packages/effect-diagram-cli/package.json"), "utf8"))
save("peers.json", {
  command:
    "packages/effect-diagram/package.json peerDependencies, packages/effect-diagram-cli/package.json dependencies",
  version: pkg.version,
  dependencies: Object.entries((cli.dependencies ?? {}) as Record<string, string>).flatMap(([name, range]) =>
    name === pkg.name ? [] : [{ name, range }]
  ),
  peers: Object.entries(pkg.peerDependencies as Record<string, string>).map(([name, range]) => ({
    name,
    range,
    optional: pkg.peerDependenciesMeta?.[name]?.optional === true
  }))
})

// `bun run ready`'s stages, in order, as bench/ready.ts declares them.
const ready = readFileSync(join(repo, "bench/ready.ts"), "utf8")
const stages = JSON.parse(`[${/const STAGES = \[([^\]]+)\]/.exec(ready)?.[1] ?? ""}]`) as ReadonlyArray<string>
save("ready.json", { command: "the STAGES of bench/ready.ts", stages })

// The source tree, a folder deep.
const tree = readdirSync(src).sort().map((name) => {
  const full = join(src, name)
  return statSync(full).isDirectory()
    ? { name: `${name}/`, children: readdirSync(full).length }
    : { name, lines: lines(full) }
})
save("src-tree.json", { command: "ls packages/effect-diagram/src", tree })

// What the board's view imports from the library, two steps down.
const importsOf = (file: string): ReadonlyArray<string> =>
  [...readFileSync(file, "utf8").matchAll(/^import (?!type)[^"]*"(\.\.?\/[^"]+)"/gm)].map((m) =>
    relative(src, join(file, "..", m[1]!))
  )
const chain = (start: string, depth: number) => {
  const seen = new Map<string, ReadonlyArray<string>>()
  const visit = (rel: string, d: number): void => {
    if (seen.has(rel) || d > depth) return
    const next = importsOf(join(src, rel))
    seen.set(rel, next)
    for (const n of next) visit(n, d + 1)
  }
  visit(start, 0)
  return [...seen].map(([module, imports]) => ({ module, imports }))
}
save("board-imports.json", {
  command: "the value imports of packages/effect-diagram/src/ui/BoardView.ts, two steps down",
  modules: chain("ui/BoardView.ts", 1)
})

// Effect's own modules: which of effect 4.2.0's top-level modules import which.
const effectDist = join(repo, "node_modules/effect/dist")
const effectVersion = JSON.parse(readFileSync(join(repo, "node_modules/effect/package.json"), "utf8")).version
const modules = readdirSync(effectDist).filter((f) => f.endsWith(".js")).map((f) => f.replace(/\.js$/, ""))
const graph = modules.map((m) => ({
  module: m,
  imports: [
    ...new Set(
      [...readFileSync(join(effectDist, `${m}.js`), "utf8").matchAll(/from "\.\/([A-Za-z]+)\.js"/g)].map((x) => x[1]!)
    )
  ].filter((x) => modules.includes(x) && x !== m).sort()
}))
save("effect-modules.json", {
  command: "the imports between node_modules/effect/dist/*.js",
  version: effectVersion,
  graph
})

// The command line, timed: each step of drawing a first PNG, on the machine that ran this script.
const scratch = mkdtempSync(join(tmpdir(), "facts-"))
const text = join(scratch, "steps.mmd")
writeFileSync(text, "flowchart LR\n  write[Write the text] --> check[Check it] --> draw[Draw it]\n")
const bin = join(repo, "packages/effect-diagram-cli/bin/effect-diagram.ts")
const timed = (args: ReadonlyArray<string>): number => {
  const began = performance.now()
  execFileSync(process.execPath, ["--conditions=@effect-diagram/source", bin, ...args], { cwd: scratch })
  return Math.round(performance.now() - began)
}
const png = join(scratch, "steps.png")
const steps = [
  { step: "Read the help", command: "effect-diagram --help", ms: timed(["--help"]) },
  { step: "Check the text", command: "effect-diagram check steps.mmd", ms: timed(["check", text]) },
  {
    step: "Draw it as SVG",
    command: "effect-diagram draw steps.mmd --as svg",
    ms: timed(["draw", text, "--as", "svg"])
  },
  {
    step: "Draw it as a PNG",
    command: "effect-diagram draw steps.mmd --png steps.png",
    ms: timed(["draw", text, "--png", png])
  },
  {
    step: "See three widths",
    command: "effect-diagram draw steps.mmd --widths [320,640,960] --png widths.png",
    ms: timed(["draw", text, "--widths", "[320,640,960]", "--png", join(scratch, "widths.png")])
  }
]
save("cli-timings.json", {
  command: "apps/docs/scripts/facts.ts, each step run once by bun",
  machine: `${process.platform} ${process.arch}`,
  steps
})

// The PNG the bin just wrote: its signature and its IHDR chunk.
const bytes = readFileSync(png)
const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
save("png-ihdr.json", {
  command: "effect-diagram draw steps.mmd --png steps.png, then its first 33 bytes",
  bytes: bytes.length,
  signature: [...bytes.subarray(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join(" "),
  length: view.getUint32(8),
  type: bytes.subarray(12, 16).toString("latin1"),
  width: view.getUint32(16),
  height: view.getUint32(20),
  depth: bytes[24],
  colour: bytes[25],
  compression: bytes[26],
  filter: bytes[27],
  interlace: bytes[28],
  crc: view.getUint32(29).toString(16).padStart(8, "0")
})
