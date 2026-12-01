/**
 * The docs name only what is there. Each `.md` file of the repository is read for the code it holds: a fenced
 * block's lines, and each span between backticks. A path there under `src/`, `scripts/`, `bench/`, `test/`,
 * `examples/`, `lint/` or `docs/` must exist, and `bun run <script>` must be a script of the package. A path under
 * `../effect-diagram…/` named a package of the repository this one was cut from, and is never there. HISTORY.md is
 * passed by, since it says what was there when it was so.
 */
import { BunFileSystem, BunPath } from "@effect/platform-bun"
import { describe, expect, it } from "@effect/vitest"
import { Effect, FileSystem, Layer, Path, Schema } from "effect"

const Platform = Layer.mergeAll(BunFileSystem.layer, BunPath.layer)
const HOME = new URL("..", import.meta.url).pathname

/**
 * A path a page's code names: under one of the package's own folders, or a sibling package's, up to an `@` after it,
 * such as a font face's weight.
 */
const PATH = /(?:^|[\s("'=])((?:src|scripts|bench|test|examples|lint|docs)\/[^\s"'`),;:*<{@]*|\.\.\/effect-diagram[\w-]*\/[^\s"'`),;:*<{@]*)/g

/** A script a page's code runs: `bun run <script>`, where no flag such as `--cwd` comes first. */
const SCRIPT = /\bbun run ([\w:-]+)/g

/** The scripts a package.json names. */
const scriptsOf = (json: string) =>
  Effect.map(
    Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Struct({ scripts: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)) })))(json),
    ({ scripts = {} }) => new Set(Object.keys(scripts))
  )

type Named = Readonly<{ line: number; path?: string; script?: string }>

/** What a page's code names, each with its line: a path as written, less a last full stop or slash, or a script. */
const namedIn = (page: string): ReadonlyArray<Named> => {
  const named: Array<Named> = []
  let fenced = false
  for (const [at, text] of page.split("\n").entries()) {
    // A fence's own line opens or closes a block, and a line inside one is code whole.
    if (text.trimStart().startsWith("```")) fenced = !fenced
    const code = fenced ? [text] : Array.from(text.matchAll(/`([^`]+)`/g), ([, span = ""]) => span)
    for (const span of code) {
      for (const [, path = ""] of span.matchAll(PATH)) named.push({ line: at + 1, path: path.replace(/[./]+$/, "") })
      for (const [, script = ""] of span.matchAll(SCRIPT)) named.push({ line: at + 1, script })
    }
  }
  return named
}

describe("the docs", () => {
  it.effect("name only paths and scripts that are there", () =>
    Effect.gen(function*() {
      const [fs, path] = yield* Effect.zip(FileSystem.FileSystem, Path.Path)
      const own = yield* Effect.flatMap(fs.readFileString(path.join(HOME, "package.json")), scriptsOf)
      const pages = (yield* fs.readDirectory(HOME, { recursive: true }))
        .filter((file) => file.endsWith(".md") && !file.includes("node_modules") && !file.startsWith(".git/") && file !== "HISTORY.md")
        .sort()
      expect(pages).toContain("docs/GUIDE.md")
      const stale: Array<string> = []
      for (const page of pages) {
        for (const { line, path: named, script = "" } of namedIn(yield* fs.readFileString(path.join(HOME, page)))) {
          const there = named === undefined ? own.has(script) : !named.startsWith("../") && (yield* fs.exists(path.join(HOME, named)))
          if (!there) stale.push(`${page}:${line} ${named ?? `bun run ${script}`}`)
        }
      }
      expect(stale).toEqual([])
    }).pipe(Effect.provide(Platform)))
})
