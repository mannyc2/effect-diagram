import { BunServices } from "@effect/platform-bun"
import { describe, expect, it } from "@effect/vitest"
import { Effect, FileSystem, Layer, ManagedRuntime, Option, Path, Result, Schema, Stream } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { RpcTest } from "effect/rpc"
import { gzipSync } from "node:zlib"
import { Format, Limits, Problem } from "effect-diagram"
import * as Commands from "effect-diagram/cli"
import { Json } from "effect-diagram/formats"
import { Diagrams, HandlersWithoutDependencies } from "effect-diagram/cli/mcp"
import { type Grammar, lazy, lazyOf } from "effect-diagram/mermaid"
import * as Types from "effect-diagram/types"
import { stale } from "../../scripts/tables.ts"
import { GRAMMARS, grammarOf, NAMES, readMermaid, renderMermaid, TYPES, typeOf } from "../reading.ts"

const PACKAGE = new URL("../..", import.meta.url).pathname

/** The kinds with a Mermaid grammar: the ones a page can draw from Mermaid. */
const DRAWN: ReadonlyArray<string> = GRAMMARS.map((grammar) => grammar.type.name).sort()

/** The kind a Mermaid text's first line names, as Mermaid's format finds it: the one kind it asks its loaders for, or none. */
const kindOf = (text: string) =>
  Effect.gen(function*() {
    const asked: Array<string> = []
    const asking = lazyOf(Object.fromEntries(DRAWN.map((kind) => [kind, () => (asked.push(kind), Promise.reject(new Error("only asked")))])))
    yield* Effect.result(Format.read({ text, format: "mermaid" }).pipe(Effect.provide(Format.Formats.layer([asking]))))
    return asked[0]
  })

/** Mermaid's docs' examples, from every file in the corpus, by the type each one's first line names. */
let corpusCache: ReadonlyMap<string, ReadonlyArray<string>> | undefined
const loadCorpus = Effect.gen(function*() {
  if (corpusCache !== undefined) return corpusCache
  const [fs, path] = yield* Effect.zip(FileSystem.FileSystem, Path.Path)
  const corpusDir = path.join(PACKAGE, "test/corpus")
  const byType = new Map<string, Array<string>>()
  const files = (yield* fs.readDirectory(corpusDir)).filter((name) => name.endsWith("-docs.json"))
  for (const file of files) {
    const texts: ReadonlyArray<string> = JSON.parse(yield* fs.readFileString(path.join(corpusDir, file)))
    for (const text of texts) {
      const kind = yield* kindOf(text)
      if (kind !== undefined) byType.set(kind, [...(byType.get(kind) ?? []), text])
    }
  }
  corpusCache = byType
  return byType
}).pipe(Effect.provide(BunServices.layer))

const examples = (name: string) => Effect.map(loadCorpus, (byType) => byType.get(name) ?? [])

/** The codes of the problems that kept a text from being drawn, or the tag of the error that did. */
const codes = (result: Result.Result<unknown, Readonly<{ _tag: string; problems?: ReadonlyArray<{ code: string }> }>>): ReadonlyArray<string> =>
  Result.isFailure(result) ? result.failure.problems?.map((problem) => problem.code) ?? [result.failure._tag] : []

/** `a0 & a1 ... --> b0 & b1 ...`: n times n edges from a short line. */
const crossed = (n: number): string => {
  const side = (prefix: string) => Array.from({ length: n }, (_, index) => `${prefix}${index}`).join(" & ")
  return `flowchart LR\n  ${side("a")} --> ${side("b")}\n`
}

describe("the limits", () => {
  it("refuse a source past the limit before reading it", () => {
    expect(codes(renderMermaid(`flowchart LR\n  a --> b\n${"%% note\n".repeat(7000)}`))).toEqual(["too-long"])
    expect(codes(renderMermaid("flowchart LR\n  a --> b\n", { limits: { source: 10 } }))).toEqual(["too-long"])
    expect(Result.isSuccess(renderMermaid("flowchart LR\n  a --> b\n"))).toBe(true)
  })

  it("refuse a flowchart whose & asks for more edges than the limit, before laying it out", () => {
    // The reader may stop at the limit as it reads, as Pele's flowchart grammar does, or leave the count to render.
    const isEdgeLimit = (result: ReturnType<typeof renderMermaid>): boolean =>
      Result.isFailure(result) && result.failure.problems.length === 1
      && (result.failure.problems[0]?.code === "too-many-edges" || /edge limit/i.test(result.failure.problems[0]?.what ?? ""))
    expect(codes(renderMermaid(crossed(3), { limits: { edges: 9 } }))).toEqual([])
    expect(isEdgeLimit(renderMermaid(crossed(4), { limits: { edges: 9 } }))).toBe(true)
    const start = performance.now()
    expect(isEdgeLimit(renderMermaid(crossed(100)))).toBe(true)
    expect(performance.now() - start).toBeLessThan(2000)
  })

  it("refuse a drawing whose SVG is past the limit", () => {
    const result = renderMermaid("flowchart LR\n  a --> b\n", { limits: { output: 200 } })
    expect(codes(result)).toEqual(["too-large"])
    expect(Result.isFailure(result) && result.failure.problems[0]?.what).toMatch(/past the limit of 200$/)
  })

  it("report a step that runs out of stack as too deep, and throw anything else", () => {
    const deep = (depth: number): number => deep(depth + 1) + 1
    expect(codes(Limits.guarded(() => Result.succeed(deep(0))))).toEqual(["too-deep"])
    expect(() => Limits.guarded(() => { throw new TypeError("not ours") })).toThrow("not ours")
  })

  it("count a model by its type's own count, or by its nodes and edges lists", () => {
    const flowchart = Types.Flowchart.type
    const sequence = Types.Sequence.type
    expect(Limits.countOf(flowchart, { nodes: [1, 2], edges: [1, 2, 3] })).toEqual({ nodes: 2, edges: 3 })
    expect(Limits.countOf(Types.Info.type, { title: "x" })).toEqual({ nodes: undefined, edges: undefined })
    const said = renderMermaid("sequenceDiagram\n  A->>B: one\n  loop every day\n    B->>C: two\n  end\n  alt yes\n    C->>A: three\n  else no\n    A->>C: four\n  end\n")
    expect(Result.isSuccess(said) && Limits.countOf(sequence, said.success.model)).toEqual({ nodes: 3, edges: 4 })
  })

  it("refuse more nodes than the limit before laying them out, and more marks before writing them", () => {
    const chain = (n: number) => `flowchart TD\n${Array.from({ length: n - 1 }, (_, i) => `  n${i} --> n${i + 1}`).join("\n")}\n`
    expect(codes(renderMermaid(chain(10), { limits: { nodes: 9 } }))).toEqual(["too-many-nodes"])
    const start = performance.now()
    expect(codes(renderMermaid(chain(2_001)))).toEqual(["too-many-nodes"])
    expect(performance.now() - start).toBeLessThan(1000)
    expect(codes(renderMermaid(chain(10), { limits: { marks: 10 } }))).toEqual(["too-many-marks"])
    expect(codes(renderMermaid("sequenceDiagram\n  A->>B: one\n  B->>C: two\n", { limits: { edges: 1 } }))).toEqual(["too-many-edges"])
  })

  it("give each limit's problem a fix that names it", () => {
    const problems = [
      renderMermaid("flowchart LR\n  a --> b\n", { limits: { source: 1 } }),
      renderMermaid("flowchart LR\n  a --> b\n", { limits: { nodes: 1 } }),
      renderMermaid("flowchart LR\n  a --> b\n  b --> a\n", { limits: { edges: 1 } }),
      renderMermaid("flowchart LR\n  a --> b\n", { limits: { marks: 1 } }),
      renderMermaid("flowchart LR\n  a --> b\n", { limits: { output: 1 } })
    ].flatMap((result) => (Result.isFailure(result) ? result.failure.problems : []))
    expect(problems.map((problem) => /`(\w+)` limit/.exec(problem.fix)?.[1])).toEqual(["source", "nodes", "edges", "marks", "output"])
  })
})

describe("render", () => {
  it("names a first line it can't read", () => {
    expect(codes(renderMermaid("hello\n"))).toEqual(["unknown-type"])
  })

  it.effect("draws a diagram of every type the library has, from Mermaid's docs", () =>
    Effect.gen(function*() {
      for (const name of DRAWN) {
        const results = (yield* examples(name)).map((text) => renderMermaid(text, { theme: "light" })).filter(Result.isSuccess)
        expect(results.length, name).toBeGreaterThan(0)
        for (const result of results) {
          expect(result.success.type.name).toBe(name)
          expect(result.success.svg).toMatch(/^<svg [^>]*role="img"/)
        }
      }
    })
  )

  it("keeps a check's warnings beside the drawing", () => {
    const result = renderMermaid("flowchart LR\n  a --> b\n")
    expect(Result.isSuccess(result) && Array.isArray(result.success.warnings)).toBe(true)
  })
})

/** A loader for each kind with a Mermaid grammar, counting into `loads` each kind it's asked to load. */
const counting = (loads: Array<string>): Readonly<Record<string, () => Promise<Grammar<any>>>> =>
  Object.fromEntries(GRAMMARS.map((grammar) => [grammar.type.name, () => (loads.push(grammar.type.name), Promise.resolve(grammar))]))

/** A text read with only the format given. */
const readWith = (format: Format.Format, text: string) => Format.read({ text }).pipe(Effect.provide(Format.Formats.layer([format])))

/** A text drawn through the core's `render` with only the format given, as a Result of the drawing or what kept it from being drawn. */
const drawWith = (format: Format.Format, text: string, options: Format.RenderOptions = {}) =>
  Effect.result(Format.render({ text, format: format.name }, options).pipe(Effect.provide(Format.Formats.layer([format]))))

const typesOf = (found: Format.Found): ReadonlyArray<string> => found.entries.map((entry) => entry.type.name)

const PIE = "pie\n  \"a\": 1\n"

describe("the loader", () => {
  it.effect("has the tables and entry points the modules ask for, written by scripts/tables.ts", () =>
    Effect.gen(function*() {
      expect(yield* stale(), "run `bun scripts/tables.ts`").toEqual([])
    }).pipe(Effect.provide(BunServices.layer)))

  it.effect("loads each kind once, the first time a text needs it, however often it's asked for", () =>
    Effect.gen(function*() {
      const loads: Array<string> = []
      const lazily = lazyOf(counting(loads))
      const [first, again] = yield* Effect.all([readWith(lazily, PIE), readWith(lazily, PIE)], { concurrency: "unbounded" })
      expect([typesOf(first), typesOf(again)]).toEqual([["pie"], ["pie"]])
      expect(typesOf(yield* readWith(lazily, "sequenceDiagram\n  A->>B: hi\n"))).toEqual(["sequence"])
      yield* readWith(lazily, PIE)
      expect(loads).toEqual(["pie", "sequence"])
      // The page's own `lazy` loads the grammar that holds the type effect-diagram/types gives, the same value.
      expect((yield* readWith(lazy, PIE)).entries[0]?.type).toBe(Types.Pie.type)
    })
  )

  it.effect("names a kind it has no loader for, and loads nothing", () =>
    Effect.gen(function*() {
      const loads: Array<string> = []
      const { pie } = counting(loads)
      const found = yield* readWith(lazyOf({ pie: pie! }), "sequenceDiagram\n  A->>B: hi\n")
      expect(found.problems.map((problem) => problem.code)).toEqual(["no-reader"])
      expect(loads).toEqual([])
    })
  )

  it.effect("fails a read with a LoadError where a grammar won't load, not a rejected Promise, and loads it again next time", () =>
    Effect.gen(function*() {
      let tries = 0
      const offline = new Error("offline")
      const flaky = lazyOf({ pie: () => (tries++ === 0 ? Promise.reject(offline) : Promise.resolve(grammarOf("pie"))) })
      const error = yield* Effect.flip(readWith(flaky, PIE))
      expect([error._tag, error.what, error.cause]).toEqual(["LoadError", "Mermaid's pie", offline])
      // It says what didn't load, as an Error does, and is a Schema's, so it goes over a wire with its cause in words.
      expect(error.message).toBe("Mermaid's pie didn't load")
      expect(error).toBeInstanceOf(Error)
      expect(Schema.encodeUnknownSync(Format.LoadError)(error)).toMatchObject({ _tag: "LoadError", what: "Mermaid's pie", cause: { message: "offline" } })
      expect(typesOf(yield* readWith(flaky, PIE))).toEqual(["pie"])
      expect(tries).toBe(2)
    })
  )

  it.effect("words a grammar that won't load as one problem, the root's `Problem.notLoaded`, where a caller answers with problems", () =>
    Effect.gen(function*() {
      const offline = lazyOf({ pie: () => Promise.reject(new Error("offline")) })
      const error = yield* Effect.flip(readWith(offline, PIE))
      expect(Problem.notLoaded(error)).toEqual({
        code: "not-loaded",
        severity: "error",
        path: "",
        what: "Mermaid's pie didn't load",
        why: "The text can't be read as a diagram until it's fixed",
        fix: "Try again, or load it before reading"
      })
      // The contract's handlers answer a text whose kind won't load with that problem, as the MCP server and the
      // command line do, since both answer through them.
      const handlers = HandlersWithoutDependencies.pipe(Layer.provide(Format.Formats.layer([offline]).pipe(Layer.provideMerge(Types.layerAll))))
      const client = RpcTest.makeClient(Diagrams, { flatten: true })
      const answer = yield* Effect.scoped(Effect.flatMap(client, (ask) => ask("check", { text: PIE }))).pipe(Effect.provide(handlers))
      expect(answer.problems).toEqual([Problem.notLoaded(error)])
    })
  )

  it.effect("draws a grammar that won't load as the LoadError it is, so the Result of the core's render holds every failure", () =>
    Effect.gen(function*() {
      const offline = lazyOf({ pie: () => Promise.reject(new Error("offline")) })
      const result = yield* drawWith(offline, PIE)
      expect(codes(result)).toEqual(["LoadError"])
      expect(Result.isFailure(result) && result.failure._tag === "LoadError" && result.failure.what).toBe("Mermaid's pie")
    })
  )

  it.effect("keeps a source past the limit from loading anything", () =>
    Effect.gen(function*() {
      const loads: Array<string> = []
      const long = `sequenceDiagram\n${" ".repeat(60_000)}`
      expect(codes(yield* drawWith(lazyOf(counting(loads)), long))).toEqual(["too-long"])
      expect(codes(yield* drawWith(lazy, long))).toEqual(["too-long"])
      expect(loads).toEqual([])
    })
  )

  it.effect("draws every example from Mermaid's docs as the eager render does, byte for byte", () =>
    Effect.gen(function*() {
      for (const name of DRAWN) {
        for (const text of yield* examples(name)) {
          const lazily = yield* drawWith(lazy, text, { theme: "light" })
          const eager = renderMermaid(text, { theme: "light" })
          expect(codes(lazily), `${name}: ${text.slice(0, 40)}`).toEqual(codes(eager))
          if (Result.isSuccess(lazily) && Result.isSuccess(eager)) expect(lazily.success.svg).toBe(eager.success.svg)
        }
      }
    })
  )
})

/** A loader for each type, counting into `loads` each type it's asked to load. */
const countingTypes = (loads: Array<string>): Parameters<typeof Types.layerLazy>[0] =>
  Object.fromEntries(TYPES.map((module) => [module.type.name, () => (loads.push(module.type.name), Promise.resolve(module))]))

/** JSON read on one runtime whose types are the ones given, as a page keeps one. */
const jsonPage = (types: Layer.Layer<Types.Types>) => ManagedRuntime.make(Format.Formats.layer([Json]).pipe(Layer.provide(types)))

/** The names of the types a lookup knows. */
const namesOf = (types: Layer.Layer<Types.Types>) => Effect.gen(function*() { return (yield* Types.Types).names }).pipe(Effect.provide(types))

/** A Mermaid text's model as JSON, written through its type's Schema. */
const asJson = (text: string): string => {
  const { type, model } = Result.getOrThrow(renderMermaid(text))
  return JSON.stringify(Schema.encodeUnknownSync(typeOf(type.name).Model)(model))
}

const PIE_JSON = asJson(PIE)
const SEQUENCE_JSON = asJson("sequenceDiagram\n  A->>B: hi\n")

describe("the types, loaded on first use", () => {
  it("loads each type once, the first time a text names it, however often it's asked for", async () => {
    const loads: Array<string> = []
    const page = jsonPage(Types.layerLazy(countingTypes(loads)))
    const readJson = (text: string, type: string) => page.runPromise(Format.read({ text, format: "json", type }))
    const [first, again] = await Promise.all([readJson(PIE_JSON, "pie"), readJson(PIE_JSON, "pie")])
    expect([typesOf(first), typesOf(again)]).toEqual([["pie"], ["pie"]])
    expect(typesOf(await readJson(SEQUENCE_JSON, "sequence"))).toEqual(["sequence"])
    await readJson(PIE_JSON, "pie")
    expect(loads).toEqual(["pie", "sequence"])
    await page.dispose()
    // The page's own `Types.layerLazyAll` loads the type effect-diagram/types gives, the same value.
    const lazily = jsonPage(Types.layerLazyAll)
    expect((await lazily.runPromise(Format.read({ text: PIE_JSON, format: "json", type: "pie" }))).entries[0]?.type).toBe(Types.Pie.type)
    await lazily.dispose()
  })

  it.effect("knows every type's name before it loads one, and loads each once to find the one a text that names none fits", () =>
    Effect.gen(function*() {
      const loads: Array<string> = []
      expect([...(yield* namesOf(Types.layerLazy(countingTypes(loads))))].sort()).toEqual([...NAMES].sort())
      expect(loads).toEqual([])
      // The page's own `Types.layerLazyAll` has a loader for every type.
      expect([...(yield* namesOf(Types.layerLazyAll))].sort()).toEqual([...NAMES].sort())
      const page = jsonPage(Types.layerLazy(countingTypes(loads)))
      expect(typesOf(yield* Effect.promise(() => page.runPromise(Format.read({ text: PIE_JSON, format: "json" }))))).toEqual(["pie"])
      expect([...loads].sort()).toEqual([...NAMES].sort())
      expect(typesOf(yield* Effect.promise(() => page.runPromise(Format.read({ text: SEQUENCE_JSON, format: "json" }))))).toEqual(["sequence"])
      expect(loads.length).toBe(NAMES.length)
      yield* Effect.promise(() => page.dispose())
    })
  )

  it.effect("looks a name no type read here has up as Option.none(), and loads nothing for it", () =>
    Effect.gen(function*() {
      const lookUp = (types: Layer.Layer<Types.Types>, name: string) =>
        Effect.gen(function*() { return yield* (yield* Types.Types).get(name) }).pipe(Effect.provide(types))
      const loads: Array<string> = []
      for (const types of [Types.layer(Types.Pie, Types.Sequence), Types.layerLazy(countingTypes(loads))]) {
        expect(yield* lookUp(types, "not-a-type")).toEqual(Option.none())
        expect(yield* lookUp(types, "toString")).toEqual(Option.none())
        expect(yield* lookUp(types, "pie")).toEqual(Option.some(Types.Pie))
      }
      expect(loads).toEqual(["pie"])
    })
  )

  it.effect("fails a read with a LoadError where a type won't load, naming the type, and loads it again next time", () =>
    Effect.gen(function*() {
      let tries = 0
      const offline = new Error("offline")
      const page = jsonPage(Types.layerLazy({ pie: () => (tries++ === 0 ? Promise.reject(offline) : Promise.resolve(typeOf("pie"))) }))
      const error = yield* Effect.promise(() => page.runPromise(Effect.flip(Format.read({ text: PIE_JSON, format: "json", type: "pie" }))))
      expect([error._tag, error.what, error.cause]).toEqual(["LoadError", "The pie type", offline])
      expect(typesOf(yield* Effect.promise(() => page.runPromise(Format.read({ text: PIE_JSON, format: "json", type: "pie" }))))).toEqual(["pie"])
      expect(tries).toBe(2)
      yield* Effect.promise(() => page.dispose())
      // A caller that answers with problems says so as the problem it is, as the command line's fix does when it looks the type up.
      const entry = { ...readMermaid(PIE).entries[0]!, name: "pets.mmd", module: false }
      const { left } = yield* Commands.mended(entry).pipe(Effect.provide(Types.layerLazy({ pie: () => Promise.reject(offline) })))
      expect(left).toEqual([Problem.notLoaded(error)])
      expect(left.map((problem) => [problem.code, problem.what])).toEqual([["not-loaded", "The pie type didn't load"]])
    })
  )
})

describe("the loaders, bundled", () => {
  /** The bundle's files a file loads before it runs: its static imports, and theirs. */
  const closure = (dir: string, file: string, seen = new Set<string>()): Effect.Effect<Set<string>, never, FileSystem.FileSystem | Path.Path> =>
    Effect.gen(function*() {
      const name = file.replace(/^\.\//, "")
      if (seen.has(name)) return seen
      seen.add(name)
      const [fs, path] = yield* Effect.zip(FileSystem.FileSystem, Path.Path)
      const text = yield* fs.readFileString(path.join(dir, name)).pipe(Effect.orDie)
      for (const match of text.matchAll(/(?:from|import)\s*"(\.\/[^"]+)"/g)) yield* closure(dir, match[1] ?? "", seen)
      return seen
    })

  /**
   * A page's file split as a bundler splits it, with each name's chunk found in its table of loaders. Each chunk is
   * none of the page's first load, and loading one loads no other. Says what the first load and each name add weigh.
   */
  const split = (file: string, names: ReadonlyArray<string>) =>
    Effect.scoped(Effect.gen(function*() {
      const [fs, path, spawner] = yield* Effect.all([FileSystem.FileSystem, Path.Path, ChildProcessSpawner.ChildProcessSpawner])
      const dir = yield* fs.makeTempDirectoryScoped({ prefix: "effect-diagram-split-" })
      // A page imports the package by its name, which resolves to its source as the tests do.
      const handle = yield* spawner.spawn(ChildProcess.make("bun", ["build", file, "--splitting", "--minify", "--target", "browser", "--conditions=@effect-diagram/source", "--outdir", dir], { cwd: PACKAGE }))
      const [stderr, exitCode] = yield* Effect.zip(Stream.mkString(Stream.decodeText(handle.stderr)), handle.exitCode, { concurrent: true })
      expect(Number(exitCode), stderr).toBe(0)
      const page = `${file.split("/").pop()?.replace(/\.ts$/, "")}.js`
      const entry = yield* fs.readFileString(path.join(dir, page))
      const base = yield* closure(dir, page)
      const chunkOf = (name: string): string | undefined =>
        new RegExp(`[{,]${name}:\\(\\)=>\\(?(?:\\w+\\("\\w+"\\),)?import\\("\\./([^"]+)"\\)`).exec(entry)?.[1]
      const chunks = new Map(names.map((name) => [name, chunkOf(name)] as const))
      const sizes: Array<string> = []
      for (const [name, chunk] of chunks) {
        expect(chunk, name).toMatch(/^\w+-\w+\.js$/)
        const loaded = yield* closure(dir, chunk ?? "", new Set(base))
        for (const [other, theirs] of chunks) {
          if (other !== name) expect(loaded.has(theirs ?? ""), `${name} loads ${other}`).toBe(false)
        }
        const ownParts = yield* Effect.forEach([...loaded].filter((each) => !base.has(each)), (each) => fs.readFileString(path.join(dir, each)))
        sizes.push(`${name} ${(gzipSync(ownParts.join("")).length / 1024).toFixed(1)}`)
      }
      for (const [name, chunk] of chunks) expect(base.has(chunk ?? ""), name).toBe(false)
      const baseParts = yield* Effect.forEach([...base], (each) => fs.readFileString(path.join(dir, each)))
      const baseBytes = gzipSync(baseParts.join("")).length
      return `base ${(baseBytes / 1024).toFixed(1)} kB gzipped; each adds (kB gzipped): ${sizes.join(", ")}`
    })).pipe(Effect.provide(BunServices.layer))

  it.effect("splits each of Mermaid's kinds into chunks of its own, so a page with one kind loads no other's", () =>
    Effect.gen(function*() {
      console.log(`Mermaid's loader: ${yield* split("bench/fixtures/mermaid-lazy.ts", DRAWN)}`)
    }), 30_000)

  it.effect("splits each type into chunks of its own, so a page that reads JSON loads no type until a text is of it", () =>
    Effect.gen(function*() {
      console.log(`A JSON page with Types.layerLazyAll: ${yield* split("bench/fixtures/data-lazy.ts", NAMES)}`)
    }), 30_000)
})
