/**
 * The chart and map examples' own facts, read from this repository into examples/data, each file with the commit it
 * read (catalog §D: own data is written by a script, never by hand). Run it from anywhere:
 *
 *   bun --conditions=@effect-diagram/source apps/docs/scripts/charts.ts
 *
 * It measures layout time with bench/measure.ts, so the figures are this machine's, which the file records.
 */
import * as Effect from "effect/Effect"
import { execSync } from "node:child_process"
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, relative } from "node:path"
import { build, OUTSIDE } from "../../../bench/lib/bytes.ts"
import { SOURCE } from "../../../bench/lib/workspace.ts"

const repo = join(import.meta.dirname, "../../..")
const lib = join(repo, "packages/effect-diagram")
const out = join(import.meta.dirname, "../examples/data")
const sh = (cmd: string): string => execSync(cmd, { cwd: repo, encoding: "utf8", maxBuffer: 1 << 28 }).trim()
const at = sh("git rev-parse --short=8 HEAD")
const write = (file: string, value: object): void => {
  writeFileSync(join(out, file), `${JSON.stringify({ at, ...value }, null, 2)}\n`)
  console.log(`examples/data/${file}`)
}
const files = (dir: string): ReadonlyArray<string> =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : []
  })
const pkg = JSON.parse(readFileSync(join(lib, "package.json"), "utf8")) as {
  readonly version: string
  readonly exports: Readonly<Record<string, null | Readonly<Record<string, string>>>>
}
const source = (entry: string): string => {
  const e = pkg.exports[entry]
  const file = e?.["@effect-diagram/source"]
  if (file === undefined) throw new Error(`package.json has no source for ${entry}`)
  return join(lib, file)
}

// Layout time: bench/measure.ts's layout measure (the layered engine on fresh graphs of 20, 50 and 200 nodes, the
// time gate's figures), against bench/budgets.json's time rows: a size passes at `ratio` times its quiet figure.
{
  const dir = mkdtempSync(join(tmpdir(), "charts-layout-"))
  try {
    const file = join(dir, "layout.json")
    sh(`bun bench/measure.ts --worktree ${repo} --probe bench/probes/rewrite.ts --out ${file} --only layout`)
    const run = JSON.parse(readFileSync(file, "utf8")) as {
      readonly machine: { readonly cpu: string; readonly os: string; readonly bun: string }
      readonly measures: {
        readonly layout: {
          readonly random: ReadonlyArray<
            { readonly nodes: number; readonly edges: number; readonly runs: number; readonly freshMedianMs: number }
          >
        }
      }
    }
    const time = (JSON.parse(sh("git show HEAD:bench/budgets.json")) as {
      readonly time: {
        readonly ratio: number
        readonly gated: ReadonlyArray<number>
        readonly quiet: Readonly<Record<string, number>>
      }
    }).time
    write("layout-ms.json", {
      command:
        "bun bench/measure.ts --worktree <repo> --probe bench/probes/rewrite.ts --only layout; bench/budgets.json time",
      machine: { cpu: run.machine.cpu, os: run.machine.os, bun: run.machine.bun },
      ratio: time.ratio,
      rows: time.gated.map((nodes) => {
        const row = run.measures.layout.random.find((r) => r.nodes === nodes)
        const quiet = time.quiet[String(nodes)]
        if (row === undefined || quiet === undefined) throw new Error(`no layout figure for ${nodes} nodes`)
        return {
          nodes,
          edges: row.edges,
          runs: row.runs,
          medianMs: Math.round(row.freshMedianMs * 1000) / 1000,
          quietMs: quiet
        }
      })
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// Each entry's bytes by module: the entry built by bench/lib/bytes.ts (minified, for a browser, Effect outside) for
// its gzipped total, and again with Bun's metafile for each module's minified bytes in that output
// (apps/docs/scripts/inside.ts does the same for the root entry).
{
  const entries = ["./Diagram", "./Mermaid", "./Svg", "./Board", "./ui"]
  const rows = []
  for (const entry of entries) {
    const file = source(entry)
    const weighed = await Effect.runPromise(build(file, { external: OUTSIDE, conditions: [SOURCE] }))
    const built = await Bun.build({
      entrypoints: [file],
      minify: true,
      target: "browser",
      external: [...OUTSIDE],
      conditions: [SOURCE],
      metafile: true
    })
    if (!built.success || built.metafile === undefined) throw new Error(built.logs.map(String).join("\n"))
    const bytes = new Map<string, number>()
    for (const output of Object.values(built.metafile.outputs)) {
      for (const [input, { bytesInOutput }] of Object.entries(output.inputs)) {
        const module = relative(join(lib, "src"), join(repo, input))
        bytes.set(module, (bytes.get(module) ?? 0) + bytesInOutput)
      }
    }
    rows.push({
      entry,
      gzipped: weighed.gzipped,
      minified: weighed.minified,
      modules: [...bytes].filter(([, b]) => b > 0).sort((a, b) => b[1] - a[1]).map(([module, minified]) => ({
        module,
        minified
      }))
    })
  }
  write("entry-bytes.json", {
    command: "bench/lib/bytes.ts build (gzipped, Effect outside) and Bun.build's metafile (bytesInOutput per module)",
    entries: rows
  })
}

// The public names each consumer uses: every runtime export of the package's modules (each entry but the root, the
// 132 type entries and internal/), and the names a file of the docs app, the package's tests or the examples imports
// by name or reads off a namespace import (`Diagram.draw`). Type-only imports are left out.
{
  const entries = Object.keys(pkg.exports).filter((k) =>
    k !== "." && k !== "./package.json" && !k.includes("*") && !k.startsWith("./types/")
  )
  const universe = new Map<string, ReadonlySet<string>>()
  for (const entry of entries) universe.set(entry, new Set(Object.keys(await import(source(entry)))))
  const name = (entry: string, n: string) => `${entry.slice(2)}.${n}`
  const used = (dirs: ReadonlyArray<string>): ReadonlyArray<string> => {
    const found = new Set<string>()
    for (const file of dirs.flatMap((d) => files(join(repo, d)))) {
      const text = readFileSync(file, "utf8")
      for (const m of text.matchAll(/import\s+\*\s+as\s+(\w+)\s+from\s+"effect-diagram\/([^"]+)"/g)) {
        const [, alias = "", path = ""] = m
        const names = universe.get(`./${path}`)
        if (names === undefined) continue
        for (const u of text.matchAll(new RegExp(`(?<![\\w.$])${alias}\\.(\\w+)`, "g"))) {
          if (names.has(u[1] ?? "")) found.add(name(`./${path}`, u[1] ?? ""))
        }
      }
      for (const m of text.matchAll(/import\s+(type\s+)?\{([^}]*)\}\s+from\s+"effect-diagram\/([^"]+)"/g)) {
        const [, typeOnly, specs = "", path = ""] = m
        const names = universe.get(`./${path}`)
        if (typeOnly !== undefined || names === undefined) continue
        for (const spec of specs.split(",").map((s) => s.trim()).filter((s) => s !== "" && !s.startsWith("type "))) {
          const n = spec.split(/\s+as\s+/)[0]?.trim() ?? ""
          if (names.has(n)) found.add(name(`./${path}`, n))
        }
      }
    }
    return [...found].sort()
  }
  write("exports-used.json", {
    command:
      "each module entry's runtime exports; import scan of apps/docs/src, packages/effect-diagram/test and apps/docs/examples",
    modules: [...universe].map(([entry, names]) => ({ entry, names: [...names].sort() })),
    used: {
      docs: used(["apps/docs/src"]),
      tests: used(["packages/effect-diagram/test"]),
      examples: used(["apps/docs/examples"])
    }
  })
}

// What each type declares through its public members: its own problem codes, its lint checks, the forms it
// re-forms to in less room, the layout engines it lays out with, its kinds of parts and the places a part names
// another (Part.Catalog's collections and refs).
{
  const { codecs, keys } = await import("../src/types.ts")
  write("types-capabilities.json", {
    command: "each type's Diagram members: codes, lint, forms, engines, catalog.collections, catalog.refs",
    types: keys.map((key) => {
      const d = codecs[key].diagram
      return {
        key,
        codes: d.codes.length,
        lint: d.lint.length,
        forms: d.forms.length,
        engines: d.engines.length,
        parts: d.catalog.collections.length,
        refs: d.catalog.refs.length
      }
    })
  })
}

// Checks that failed in the rewrite's history, as the commits that fixed them say: a sentence of a commit message
// on `rewrite` (merges left out) that says something "failed", or names a finding of r11's render audit (a contrast
// ratio, a lost word, clipped text). A failure made on purpose (a plant) is left out, a plant's baseline kept.
{
  const log = sh("git log rewrite --no-merges --date=short --format=%h%x1f%ad%x1f%s%x1f%b%x1e")
  const failures = log.split("\x1e").flatMap((record) => {
    const [commit = "", date = "", subject = "", body = ""] = record.trim().split("\x1f")
    if (commit === "") return []
    const sentences = `${subject}. ${body.replace(/\n(?!\n)/g, " ")}`.split(/(?<=[.;])\s+(?=[A-Z`(])/)
    return sentences.flatMap((sentence) => {
      if (/\bplant/i.test(sentence) && !/\bbaseline\b/.test(sentence)) return []
      const failed = /(?<!\b(?:the|not|what|a) )\bfailed\b/i.test(sentence)
      const audit = /\b(?:r11'?s?|the) audit/i.test(sentence) &&
        /(\d\.\d+:1|\d\.\d+ and|lost word|clipped)/i.test(sentence)
      return failed || audit ? [{ commit, date, subject, sentence, found: failed ? "failed" : "audit" }] : []
    })
  })
  write("ci-failures.json", {
    command:
      "git log rewrite --no-merges: sentences saying a check failed or naming an r11 audit finding, plants left out",
    failures
  })
}

// The docs character's parts: the docs app's dependencies, the character's imports and the tours it plays.
{
  const docs = JSON.parse(readFileSync(join(repo, "apps/docs/package.json"), "utf8")) as {
    readonly private?: boolean
    readonly version?: string
    readonly dependencies: Readonly<Record<string, string>>
  }
  const character = files(join(repo, "apps/docs/src/character"))
  const imports = new Set<string>()
  for (const file of character) {
    for (const m of readFileSync(file, "utf8").matchAll(/from\s+"((?:effect|effect-diagram)\/[^"]+)"/g)) {
      imports.add(m[1] ?? "")
    }
  }
  const tours = readdirSync(join(repo, "apps/docs/tours")).filter((f) => f.endsWith(".json"))
  const steps = new Map<string, number>()
  for (const file of tours) {
    const tour = JSON.parse(readFileSync(join(repo, "apps/docs/tours", file), "utf8")) as {
      readonly tours: ReadonlyArray<{ readonly steps: ReadonlyArray<{ readonly _tag: string }> }>
    }
    for (const step of tour.tours.flatMap((t) => t.steps)) steps.set(step._tag, (steps.get(step._tag) ?? 0) + 1)
  }
  write("docs-character.json", {
    command:
      "apps/docs/package.json; the effect and effect-diagram imports of apps/docs/src/character; apps/docs/tours/*.json",
    docs: { private: docs.private === true, version: docs.version ?? null, dependencies: docs.dependencies },
    library: { version: pkg.version },
    character: { modules: character.length, imports: [...imports].sort() },
    tours: { files: tours.length, steps: Object.fromEntries([...steps].sort((a, b) => b[1] - a[1])) }
  })
}
