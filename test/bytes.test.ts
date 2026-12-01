/**
 * What `bun run bytes` says fills a bundle, read as an agent reads it: the JSON it prints for a small page in
 * test/fixtures/bytes, where `page.ts` uses `a.ts`, `a.ts` reads a table in `b.ts`, and nothing reads `unused.ts`.
 */
import { BunServices } from "@effect/platform-bun"
import { describe, expect, it } from "@effect/vitest"
import { Effect, FileSystem, Path, Schema, Stream } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import budgets from "../bench/budgets.json" with { type: "json" }
import { renamed } from "../bench/chunks.ts"

const PACKAGE = new URL("..", import.meta.url).pathname

const Sized = { entry: Schema.optionalKey(Schema.String), budget: Schema.optionalKey(Schema.Number), file: Schema.String, minified: Schema.Number, gzipped: Schema.Number }

const Sizes = Schema.Array(Schema.Struct(Sized))

const Filled = Schema.Array(Schema.Struct({
  ...Sized,
  modules: Schema.Array(Schema.Struct({ module: Schema.String, minified: Schema.Number, saved: Schema.optionalKey(Schema.Number), via: Schema.Array(Schema.String) }))
}))

const exec = (cmd: string, args: ReadonlyArray<string>, cwd: string) =>
  Effect.scoped(Effect.gen(function*() {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const handle = yield* spawner.spawn(ChildProcess.make(cmd, [...args], { cwd }))
    const [stdout, stderr, exitCode] = yield* Effect.all([
      Stream.mkString(Stream.decodeText(handle.stdout)),
      Stream.mkString(Stream.decodeText(handle.stderr)),
      handle.exitCode
    ], { concurrency: "unbounded" })
    return { stdout, stderr, status: Number(exitCode) }
  }))

/** What the command prints as JSON, run in the package's folder or in one under it. */
const printed = <A>(schema: Schema.Codec<A, unknown>, args: ReadonlyArray<string>, folder = "") =>
  Effect.gen(function*() {
    const run = yield* exec("bun", [`${PACKAGE}bench/bytes.ts`, ...args, "--json"], `${PACKAGE}${folder}`)
    expect(run.stderr, run.stdout).toBe("")
    return Schema.decodeUnknownSync(Schema.fromJsonString(schema), { onExcessProperty: "error" })(run.stdout)
  })

/** What fills the entry point or file named. */
const filled = (name: string, folder = "", ...flags: ReadonlyArray<string>) => printed(Filled, [name, ...flags], folder)

const FOLDER = "test/fixtures/bytes"

const [page] = await filled(`${FOLDER}/page.ts`).pipe(Effect.provide(BunServices.layer), Effect.runPromise)

describe("what fills a bundle", () => {
  const moduleOf = (name: string) => page?.modules.find((item) => item.module === `${FOLDER}/${name}`)

  it("lists the modules the page's bundle holds, the largest first, and leaves out one the page never reads", () => {
    expect(page?.modules.map((item) => item.module)).toEqual([`${FOLDER}/b.ts`, `${FOLDER}/a.ts`, `${FOLDER}/page.ts`])
  })

  it.effect("says the same from whatever folder it is run in", () =>
    Effect.gen(function*() {
      expect(yield* filled(`${FOLDER}/page.ts`, "test")).toEqual([page])
    }).pipe(Effect.provide(BunServices.layer)))

  it("counts the bundle minified and gzipped, the second the smaller", () => {
    expect(page?.gzipped).toBeGreaterThan(100)
    expect(page?.gzipped).toBeLessThan(page?.minified ?? 0)
  })

  it("counts each module's minified bytes, which add up to the bundle's but for the few bytes that join them", () => {
    const sum = page?.modules.reduce((total, item) => total + item.minified, 0) ?? 0
    expect(moduleOf("b.ts")?.minified).toBeGreaterThan(400)
    expect((page?.minified ?? 0) - sum).toBeGreaterThanOrEqual(0)
    expect((page?.minified ?? 0) - sum).toBeLessThan(64)
  })

  it("says by what imports a module comes in, from the page down", () => {
    expect(moduleOf("b.ts")?.via).toEqual([`${FOLDER}/page.ts`, `${FOLDER}/a.ts`, `${FOLDER}/b.ts`])
    expect(moduleOf("page.ts")?.via).toEqual([`${FOLDER}/page.ts`])
  })

  it("measures what the page stops loading without a module: the table's bytes without b, and at least as much without a, which brings b", () => {
    const table = moduleOf("b.ts")?.saved ?? 0
    expect(table).toBeGreaterThan(150)
    expect(table).toBeLessThan(page?.gzipped ?? 0)
    expect(moduleOf("a.ts")?.saved).toBeGreaterThanOrEqual(table)
  })

  it("gives the page itself no bytes to save, since nothing is left without it", () => {
    expect(moduleOf("page.ts")).toBeDefined()
    expect(moduleOf("page.ts")?.saved).toBeUndefined()
  })

  it.effect("measures the largest modules alone when asked for fewer, and still lists the rest", () =>
    Effect.gen(function*() {
      const [few] = yield* filled(`${FOLDER}/page.ts`, "", "--top", "1")
      expect(few?.modules.map((item) => [item.module, item.saved !== undefined])).toEqual([[`${FOLDER}/b.ts`, true], [`${FOLDER}/a.ts`, false], [`${FOLDER}/page.ts`, false]])
      expect(few?.modules[0]).toEqual(moduleOf("b.ts"))
    }).pipe(Effect.provide(BunServices.layer)))

  it.effect("counts what a page loads at first, without what it loads later, when asked to", () =>
    Effect.gen(function*() {
      const [[whole], [first]] = yield* Effect.zip(filled(`${FOLDER}/lazy.ts`), filled(`${FOLDER}/lazy.ts`, "", "--first"), { concurrent: true })
      const sum = (modules: ReadonlyArray<Readonly<{ minified: number }>> = []): number => modules.reduce((total, item) => total + item.minified, 0)
      const names = (modules: ReadonlyArray<Readonly<{ module: string }>> = []): ReadonlyArray<string> => modules.map((item) => item.module.replace(`${FOLDER}/`, "")).sort()
      expect(names(whole?.modules)).toEqual(["a.ts", "b.ts", "later.ts", "lazy.ts", "page.ts"])
      expect(names(first?.modules)).toEqual(["a.ts", "b.ts", "lazy.ts", "page.ts"])
      // The page's own chunk and the one it imports at once are both counted, each with the few bytes that join it to the other.
      expect(first?.minified).toBeGreaterThan(sum(first?.modules))
      expect(first?.minified).toBeLessThan(sum(first?.modules) + 800)
      expect(first?.gzipped).toBeLessThan(first?.minified ?? 0)
      expect(whole?.modules.find((item) => item.module === `${FOLDER}/later.ts`)?.via).toEqual([`${FOLDER}/lazy.ts`, `${FOLDER}/later.ts`])
      // By every import the table is two away, through the words loaded later. A first load never follows that one.
      expect(whole?.modules.find((item) => item.module === `${FOLDER}/b.ts`)?.via).toEqual([`${FOLDER}/lazy.ts`, `${FOLDER}/later.ts`, `${FOLDER}/b.ts`])
      expect(first?.modules.find((item) => item.module === `${FOLDER}/b.ts`)?.via).toEqual([`${FOLDER}/lazy.ts`, `${FOLDER}/page.ts`, `${FOLDER}/a.ts`, `${FOLDER}/b.ts`])
      expect(first?.modules.find((item) => item.module === `${FOLDER}/b.ts`)?.saved).toBeGreaterThan(150)
    }).pipe(Effect.provide(BunServices.layer)))

  it.effect("finds in the first load of a page that reads Mermaid through `lazy` its own files and no type of diagram, which each load on first use", () =>
    Effect.gen(function*() {
      const [[lazyPage], sizes] = yield* Effect.zip(
        filled("bench/fixtures/mermaid-lazy.ts", "", "--first", "--top", "0"),
        printed(Sizes, ["./mermaid, lazy", "--sizes"]),
        { concurrent: true }
      )
      const modules = lazyPage?.modules.map((item) => item.module) ?? []
      expect(modules).toContain("src/mermaid/Lazy.ts")
      expect(modules).toContain("src/mermaid/Keywords.ts")
      // Mermaid's format, which reads with whichever grammar is loaded, is no grammar and holds no type.
      expect(modules.filter((module) => /^src\/types\/|^src\/mermaid\/(?!index|Lazy|Keywords|Source|Format)/.test(module))).toEqual([])
      // budgets.json marks the page `first`, so its size there is this one and not the whole's.
      expect(sizes.map((row) => [row.file, row.gzipped])).toEqual([["bench/fixtures/mermaid-lazy.ts", lazyPage?.gzipped]])
    }).pipe(Effect.provide(BunServices.layer)))

  it.effect("counts the lazy page's first load alike in five builds: in its package's folder, from the repo's root, from another folder, again, and from a copy of its files", () =>
    // Bun makes each chunk's name with its modules' paths as the build reads them, from the folder it runs in. The
    // first load holds the names of the chunks it loads and may load later, so a name Bun gave would move its
    // gzipped bytes.
    Effect.scoped(Effect.gen(function*() {
      const [fs, path] = yield* Effect.zip(FileSystem.FileSystem, Path.Path)
      const copy = yield* Effect.acquireRelease(
        Effect.gen(function*() {
          const dir = path.join(PACKAGE, ".bytes-copy")
          yield* fs.remove(dir, { recursive: true, force: true })
          yield* fs.makeDirectory(path.join(dir, "bench", "fixtures"), { recursive: true })
          yield* fs.copy(path.join(PACKAGE, "src"), path.join(dir, "src"))
          yield* fs.copyFile(path.join(PACKAGE, "bench/fixtures/mermaid-lazy.ts"), path.join(dir, "bench/fixtures/mermaid-lazy.ts"))
          return dir
        }),
        (dir) => fs.remove(dir, { recursive: true, force: true }).pipe(Effect.ignore)
      )
      const gzipped = (folder: string, ...args: ReadonlyArray<string>) =>
        Effect.map(printed(Sizes, [...args, "--sizes"], folder), (rows) => rows[0]?.gzipped)
      const lazy = "./mermaid, lazy"
      const five = yield* Effect.all([
        gzipped("", lazy),
        gzipped("../..", lazy),
        gzipped("test", lazy),
        gzipped("", lazy),
        gzipped("", `${path.basename(copy)}/bench/fixtures/mermaid-lazy.ts`, "--first")
      ], { concurrency: "unbounded" })
      expect(new Set(five).size, five.join(", ")).toBe(1)
    })).pipe(Effect.provide(BunServices.layer)))

  it.effect("counts the lazy page's first load as many minified bytes as Bun writes, each chunk's name as long as Bun's", () =>
    Effect.scoped(Effect.gen(function*() {
      const [fs, path] = yield* Effect.zip(FileSystem.FileSystem, Path.Path)
      const out = yield* fs.makeTempDirectoryScoped({ prefix: "effect-diagram-bytes-out-" })
      // Bun's own build, from the command line, naming each chunk as its build from a script does.
      const externals = ["effect", "effect/*", "react", "react/*", "@effect/ui", "@effect/ui/*"].flatMap((name) => ["--external", name])
      const flags = ["--splitting", "--minify", "--target=browser", ...externals, "--chunk-naming", "chunk-[hash].[ext]", "--outdir", out]
      const [build, sizes] = yield* Effect.zip(
        exec("bun", ["build", "bench/fixtures/mermaid-lazy.ts", ...flags], PACKAGE),
        printed(Sizes, ["./mermaid, lazy", "--sizes"]),
        { concurrent: true }
      )
      expect(build.status, build.stderr).toBe(0)
      // What the page loads at first: its own file and the chunks it imports, not those an `import()` loads.
      const loaded = new Set(["mermaid-lazy.js"])
      let written = 0
      for (const file of loaded) {
        const text = yield* fs.readFileString(path.join(out, file))
        written += text.length
        for (const [, chunk] of text.matchAll(/(?:from|import)"\.\/(chunk-\w+\.js)"/g)) loaded.add(chunk ?? "")
      }
      expect([loaded.size > 1, sizes[0]?.minified]).toEqual([true, written])
    })).pipe(Effect.provide(BunServices.layer)))

  it.effect("finds in each kind's grammar, which `lazy` loads the first time a text is of it, its type and no Schema: the model's Schema is only where something decodes", () =>
    Effect.gen(function*() {
      const [fs, path] = yield* Effect.zip(FileSystem.FileSystem, Path.Path)
      const loaders = yield* fs.readFileString(path.join(PACKAGE, "src/mermaid/Lazy.ts"))
      const grammars = [...new Set([...loaders.matchAll(/import\("\.\/(\w+)\.ts"\)/g)].map((match) => `src/mermaid/${match[1]}.ts`))]
      expect(grammars.length).toBe(33)
      for (const grammar of yield* printed(Filled, [...grammars, "--top", "0"])) {
        const modules = grammar.modules.map((item) => item.module)
        expect(modules.filter((module) => /Schema\.ts$|PartAnnotation\.ts$/.test(module)), grammar.file).toEqual([])
        expect(modules.some((module) => /^src\/types\/[A-Z]\w*\.ts$/.test(module)), grammar.file).toBe(true)
      }
    }).pipe(Effect.provide(BunServices.layer)))

  it.effect("lists sizes alone for the ones named: each with what the listing of its modules says, and no modules", () =>
    Effect.gen(function*() {
      const [sizes, [css]] = yield* Effect.zip(
        printed(Sizes, [`${FOLDER}/page.ts`, "./board.css", "--sizes"]),
        filled("./board.css"),
        { concurrent: true }
      )
      expect(sizes).toEqual([
        { file: `${FOLDER}/page.ts`, minified: page?.minified, gzipped: page?.gzipped },
        { entry: "./board.css", budget: budgets.bytes.entries["./board.css"].budget, file: "src/internal/browser/board.css", minified: css?.minified, gzipped: css?.gzipped }
      ])
    }).pipe(Effect.provide(BunServices.layer)))

  it.effect("builds an entry point as the page that uses it, where budgets.json names one", () =>
    Effect.gen(function*() {
      const [lazy] = yield* filled("./mermaid, lazy")
      expect(lazy).toMatchObject({ entry: "./mermaid, lazy", budget: budgets.bytes.entries["./mermaid, lazy"].budget, file: "bench/fixtures/mermaid-lazy.ts" })
      // A lazy Mermaid page loads no individual grammar on first load.
      expect(lazy?.modules.map((item) => item.module).filter((module) => module === "src/mermaid/Flowchart.ts")).toEqual([])
    }).pipe(Effect.provide(BunServices.layer)))

  it.effect("reads an entry point by its name in budgets.json, with its budget", () =>
    Effect.gen(function*() {
      const [css] = yield* filled("./board.css")
      expect(css).toMatchObject({ entry: "./board.css", budget: budgets.bytes.entries["./board.css"].budget, file: "src/internal/browser/board.css" })
      expect(css?.gzipped).toBeGreaterThan(1000)
      expect(css?.modules.map((item) => [item.module, item.saved])).toEqual([["src/internal/browser/board.css", undefined]])
    }).pipe(Effect.provide(BunServices.layer)))

  it.effect("ships no Flow.ts or flowchart-own layouts when a page draws with layered alone", () =>
    Effect.gen(function*() {
      const own = ["src/internal/draw/graph/Flow.ts", "src/internal/draw/graph/Columns.ts", "src/internal/draw/graph/Pinned.ts", "src/internal/draw/graph/Along.ts"]
      const [[page], [entry]] = yield* Effect.zip(
        filled("bench/fixtures/layered-page.ts", "", "--top", "0"),
        filled("./layered", "", "--top", "0"),
        { concurrent: true }
      )
      const modules = page?.modules.map((item) => item.module) ?? []
      expect(modules).toContain("src/draw/Layered.ts")
      expect(modules).toContain("src/types/Flowchart.ts")
      expect(modules).not.toContain("src/internal/layout/Flow.ts")
      expect(modules.filter((module) => own.includes(module))).toEqual([])
      expect(entry?.modules.map((item) => item.module) ?? []).not.toContain("src/internal/layout/Flow.ts")
    }).pipe(Effect.provide(BunServices.layer)))
})

describe("the names the count gives a build's chunks", () => {
  /** A chunk as a build writes it: the name Bun gave it, its text, and the modules it holds. */
  const chunk = (name: string, text: string, ...modules: ReadonlyArray<string>) => ({ name, text, modules })
  /** The names a chunk's text holds, as a page's `import()` gives them. */
  const namesIn = (text: string | undefined) => [...(text ?? "").matchAll(/chunk-(\w+)\.js/g)].map(([, name]) => name)

  it("gives two chunks whose texts differ only in the names they hold a name each", () => {
    // Each loads the other, so with the names taken out their texts are one.
    const [a, b] = renamed([chunk("aaaaaaaa", 'import("./chunk-bbbbbbbb.js")', "/work/src/A.ts"), chunk("bbbbbbbb", 'import("./chunk-aaaaaaaa.js")', "/work/src/B.ts")], "/work/bench")
    const [toB] = namesIn(a)
    const [toA] = namesIn(b)
    expect([toB?.length, toA?.length, toA === toB]).toEqual([8, 8, false])
  })

  it("keeps a chunk's name where what it says changes, so a first load that names it is the same bytes", () => {
    const first = (later: string) =>
      renamed([chunk("aaaaaaaa", 'import("./chunk-bbbbbbbb.js")', "/work/bench/page.ts"), chunk("bbbbbbbb", later, "/work/src/Later.ts")], "/work/bench")[0]
    expect(first('export const said="one"')).toBe(first('export const said="two and more"'))
  })

  it("names a chunk alike wherever its files are, a package's by its place in node_modules", () => {
    const first = (root: string, packages: string) =>
      renamed([chunk("aaaaaaaa", 'import("./chunk-bbbbbbbb.js")', `${root}/bench/page.ts`), chunk("bbbbbbbb", "", `${root}/src/Later.ts`, `${packages}/node_modules/dep/index.js`)], `${root}/bench`)[0]
    expect(first("/work/kace/packages/effect-diagram/.bytes-copy", "/work/kace")).toBe(first("/elsewhere/effect-diagram", "/elsewhere"))
  })
})
