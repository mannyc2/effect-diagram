/**
 * The playground's readers, weighed (format-lazy-grammars): what a text loads for its first word, against every
 * reader at once. Run it after the docs build, which writes the playground's entries under apps/docs/.build:
 *
 *   bun run docs:build && bun --conditions=@effect-diagram/source apps/docs/scripts/lazy.ts
 *
 * The playground's entry is bundled alone, as build.ts bundles it (a browser target, minified, split, the production
 * condition), each chunk named for its module so a type's reader can be found. Each file is weighed gzipped at
 * level 6, as the build weighs a page for dist/pages.json, and a load counts the files it adds to those already
 * loaded: a chunk two readers share is counted with the first that needs it.
 */
import { execSync } from "node:child_process"
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { keys } from "../src/keys.ts"

const repo = join(import.meta.dirname, "../../..")
const app = join(import.meta.dirname, "..")
const at = execSync("git rev-parse --short=8 HEAD", { cwd: repo, encoding: "utf8" }).trim()
const pages = JSON.parse(readFileSync(join(app, "dist/pages.json"), "utf8")) as {
  readonly commit: string
  readonly pages: Readonly<Record<string, { readonly bytes: number }>>
}
const first = pages.pages["/play"]?.bytes
if (first === undefined) throw new Error("dist/pages.json has no /play: run bun run docs:build first")

const dir = mkdtempSync(join(tmpdir(), "docs-lazy-"))
try {
  const built = await Bun.build({
    entrypoints: [join(app, ".build/play.ts")],
    outdir: dir,
    target: "browser",
    format: "esm",
    minify: true,
    splitting: true,
    conditions: ["@effect-diagram/source", "production"],
    naming: { entry: "[name].js", chunk: "[name]-[hash].js" }
  })
  if (!built.success) throw new AggregateError(built.logs, "the playground's bundle failed")
  const files = readdirSync(dir)
  const named = (name: string): string => {
    const f = files.find((x) => x.startsWith(`${name}-`) && x.endsWith(".js"))
    if (f === undefined) throw new Error(`no chunk for ${name}`)
    return f
  }
  const imports = (file: string): ReadonlyArray<string> =>
    [...readFileSync(join(dir, file), "utf8").matchAll(/(?:from|import)\s*(\(\s*)?"\.\/([^"]+\.js)"/g)]
      .filter((m) => m[1] === undefined).map((m) => m[2]!)
  // A file and every file it imports statically: what loading it fetches.
  const closure = (file: string): ReadonlySet<string> => {
    const seen = new Set<string>()
    const visit = (f: string): void => {
      if (seen.has(f)) return
      seen.add(f)
      for (const next of imports(f)) visit(next)
    }
    visit(file)
    return seen
  }
  const gzip = (file: string): number => Bun.gzipSync(readFileSync(join(dir, file)), { level: 6 }).length
  const loaded = new Set<string>()
  // What loading these files adds to what is loaded: its gzipped bytes and its files, now loaded too.
  const load = (...entries: ReadonlyArray<string>): number => {
    const adds = [...new Set(entries.flatMap((e) => [...closure(e)]))].filter((f) => !loaded.has(f))
    for (const f of adds) loaded.add(f)
    return adds.reduce((sum, f) => sum + gzip(f), 0)
  }
  load("play.js")
  const playground = load(named("Play"))
  const reading = load(named("PlayRead"))
  const before = new Set(loaded)
  // Each type's reader alone, after the reading: what a text of that type loads first.
  const types = keys.map((type) => {
    loaded.clear()
    for (const f of before) loaded.add(f)
    return { type, gzipped: load(named(`play-${type}`)) }
  })
  loaded.clear()
  for (const f of before) loaded.add(f)
  const all = load(...keys.map((k) => named(`play-${k}`)))
  writeFileSync(
    join(app, "examples/data/playground-readers.json"),
    `${
      JSON.stringify(
        {
          at,
          site: pages.commit,
          command:
            "bun run docs:build && bun --conditions=@effect-diagram/source apps/docs/scripts/lazy.ts (gzip level 6)",
          first,
          playground,
          reading,
          all,
          types
        },
        null,
        2
      )
    }\n`
  )
  console.log("examples/data/playground-readers.json")
} finally {
  rmSync(dir, { recursive: true, force: true })
}
