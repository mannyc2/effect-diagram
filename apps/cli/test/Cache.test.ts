/**
 * `draw`'s pictures kept between runs (`../src/cache.ts`). The command runs on the host's own layers, each run on a
 * build of its own, as one process after another would be, with a sink that counts what the cache answered and what
 * was drawn (`CacheOp`, and the `draw` unit's wide event). A request answered before is answered byte for byte with
 * nothing drawn; any change to what a picture is drawn from draws it; an entry that is not what was written is drawn
 * again; and no folder named, or `--no-cache`, reads and writes nothing. The bin itself, last, does the same.
 */
import * as Cli from "@effect-diagram/cli/Cli"
import * as Observe from "@effect-diagram/doc/Observe"
import * as Assets from "@effect-diagram/render/Assets"
import * as Png from "@effect-diagram/render/Png"
import * as Text from "@effect-diagram/text/Text"
import * as BunChildProcessSpawner from "@effect/platform-bun/BunChildProcessSpawner"
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import * as BunPath from "@effect/platform-bun/BunPath"
import { describe, expect, it } from "@effect/vitest"
import * as Layout from "effect-diagram/Layout"
import * as Solver from "effect-diagram/Solver"
import * as Array from "effect/Array"
import * as Command from "effect/cli/Command"
import * as ConfigProvider from "effect/ConfigProvider"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as TestConsole from "effect/testing/TestConsole"
import * as Host from "../src/host.ts"

const platform = BunChildProcessSpawner.layer.pipe(Layer.provideMerge(Layer.merge(BunFileSystem.layer, BunPath.layer)))

const FLOW = "flowchart LR\n  a[Ask] --> b[Answer]\n  b --> c[Done]\n"

/** A cache's hit, miss or store. */
const isCacheOp = /*#__PURE__*/ Observe.Event.isAnyOf(["CacheOp"])
/** A unit of work's wide event. */
const isWide = /*#__PURE__*/ Observe.Event.isAnyOf(["WideEvent"])

/** A folder of the test's own: a diagram in it, and a place for kept pictures that is not there yet. */
const folder = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const dir = yield* fs.makeTempDirectoryScoped({ prefix: "cache-" })
  const at = (name: string) => path.join(dir, name)
  yield* fs.writeFileString(at("flow.mmd"), FLOW)
  const cache = at("kept")
  return {
    dir,
    at,
    cache,
    entries: Effect.map(
      Effect.orElseSucceed(fs.readDirectory(cache), () => []),
      Array.map((name) => `${cache}/${name}`)
    )
  }
})

/** One run of the command, under `env`, what the host gives beside its own in `given`: how it ended, what it printed, what the cache did, and the drawings made. */
const runWith = (env: Record<string, string>, given: Layer.Layer<never>, ...argv: ReadonlyArray<string>) =>
  Effect.gen(function*() {
    const ops: Array<string> = []
    let draws = 0
    const sink: Observe.Sink = {
      mask: Observe.CACHE | Observe.WIDE,
      emit: (event) => {
        if (isCacheOp(event) && event.cache === "cli/draw") ops.push(event.op)
        if (isWide(event) && event.unit === "draw") draws++
      }
    }
    const exit = yield* Command.runWith(Cli.command, { version: "0" })(argv).pipe(
      Observe.withSink(sink),
      Effect.provide(
        Layer.merge(
          Layer.provide(Host.layerWith(Option.none()), ConfigProvider.layer(ConfigProvider.fromEnv({ env }))),
          given
        )
      ),
      Effect.exit
    )
    const stdout = Array.join(Array.map(yield* TestConsole.logLines, globalThis.String), "\n")
    const stderr = Array.join(Array.map(yield* TestConsole.errorLines, globalThis.String), "\n")
    return { ended: exit._tag, ops, draws, stdout, stderr }
  }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
const runIn = (env: Record<string, string>, ...argv: ReadonlyArray<string>) => runWith(env, Layer.empty, ...argv)
const run = (...argv: ReadonlyArray<string>) => runIn({}, ...argv)

const COLD = { ended: "Success", ops: ["miss", "store"], draws: 1 }
const WARM = { ended: "Success", ops: ["hit"], draws: 0 }
const OFF = { ended: "Success", ops: [], draws: 1 }

const answer = Schema.decodeEffect(Schema.fromJsonString(Schema.Any))

describe("cache", () => {
  for (const kind of ["svg", "png"]) {
    it.effect(`a cold run keeps its ${kind}, and a warm one writes the same bytes with nothing drawn`, () =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const { at, cache, entries } = yield* folder
        const draw = (out: string) => run("draw", at("flow.mmd"), `--${kind}`, at(out), "--cache-dir", cache)
        const cold = yield* draw("cold")
        expect(cold).toMatchObject(COLD)
        const [entry = "", ...rest] = yield* entries
        expect(rest).toEqual([])
        // A name safe in any file system, whatever the request held.
        expect(entry).toMatch(/\/draw[0-9a-z]{14}$/)
        const warm = yield* draw("warm")
        expect(warm).toMatchObject(WARM)
        expect(yield* fs.readFile(at("warm"))).toEqual(yield* fs.readFile(at("cold")))
        // The answer printed is the same too, but for the file written: its problems and words are kept with it.
        const { wrote, ...said } = yield* answer(warm.stdout)
        expect(wrote).toBe(at("warm"))
        expect(yield* answer(cold.stdout)).toEqual({ ...said, wrote: at("cold") })
        expect(yield* entries).toEqual([entry])
      }).pipe(Effect.provide(platform)))
  }

  it.effect("what a picture is drawn from names its entry: its source, look, width, scheme and form", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { at, cache, entries } = yield* folder
      const draw = (...more: ReadonlyArray<string>) =>
        run("draw", at("flow.mmd"), "--as", "svg", "--cache-dir", cache, ...more)
      const options: ReadonlyArray<ReadonlyArray<string>> = [
        [],
        ["--width", "200"],
        ["--width", "201"],
        ["--widths", "200,300"],
        ["--scheme", "dark"],
        ["--look", `{"light":{"accent":"#aa0000"}}`],
        ["--look", `{"light":{"accent":"#00aa00"}}`]
      ]
      for (const more of options) expect([more, (yield* draw(...more)).ops]).toEqual([more, COLD.ops])
      for (const more of options) expect([more, yield* draw(...more)]).toMatchObject([more, WARM])
      expect((yield* entries).length).toBe(options.length)
      // The source changed, then changed back.
      yield* fs.writeFileString(at("flow.mmd"), `${FLOW}  c --> d[More]\n`)
      const changed = yield* draw()
      expect(changed).toMatchObject(COLD)
      expect((yield* answer(changed.stdout)).svg).toContain("More")
      yield* fs.writeFileString(at("flow.mmd"), FLOW)
      expect(yield* draw()).toMatchObject(WARM)
      // A PNG is another picture than the SVG, and the form asked for by default the same as by name.
      expect((yield* run("draw", at("flow.mmd"), "--cache-dir", cache)).ops).toEqual(COLD.ops)
      expect((yield* run("draw", at("flow.mmd"), "--as", "png", "--cache-dir", cache)).ops).toEqual(WARM.ops)
    }).pipe(Effect.provide(platform)))

  it.effect("the layout engine a diagram names, and the address of a picture in it, name its entry", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { at, cache, entries } = yield* folder
      const nodes = `"nodes":[{"id":"a"},{"id":"b"},{"id":"c"}],"edges":[{"from":"a","to":"b"},{"from":"a","to":"c"}]`
      const engine = (name: string) => `{${nodes},"layout":{"engine":"${name}"}}`
      const pictured = (host: string) =>
        String.replace(`{${nodes}}`, `{"id":"b"}`, `{"id":"b","image":"${host}/b.png"}`)
      const sources = [
        `{${nodes}}`,
        engine("layered"),
        engine("tree"),
        engine("grid"),
        // The bin has no ELK: drawn layered, with a warning its entry keeps.
        engine("elk"),
        pictured("https://a.example"),
        pictured("https://b.example")
      ]
      const draw = Effect.fnUntraced(function*(source: string) {
        yield* fs.writeFileString(at("model.json"), source)
        const args = [at("model.json"), "--type", "flowchart", "--as", "svg", "--cache-dir", cache]
        return yield* run("draw", ...args)
      })
      const cold = yield* Effect.forEach(sources, draw, { concurrency: 1 })
      expect(cold).toMatchObject(Array.map(sources, () => COLD))
      const warm = yield* Effect.forEach(sources, draw, { concurrency: 1 })
      expect(warm).toMatchObject(Array.map(cold, ({ stdout }) => ({ ...WARM, stdout })))
      expect((yield* entries).length).toBe(sources.length)
      const svgs = yield* Effect.forEach(cold, (c) => Effect.map(answer(c.stdout), (a) => a.svg), { concurrency: 1 })
      expect(svgs[2]).not.toBe(svgs[1])
      expect(svgs[3]).not.toBe(svgs[1])
      expect(warm[4]?.stdout).toContain("unknown-engine")
    }).pipe(Effect.provide(platform)))

  it.effect("what a host gives a drawing with nothing to name it by is neither answered from the folder nor kept", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { at, cache, entries } = yield* folder
      const draw = (given: Layer.Layer<never>, kind: string) =>
        runWith({}, given, "draw", at("flow.mmd"), "--as", kind, "--cache-dir", cache)
      const none = Layer.empty
      for (const kind of ["svg", "png"]) expect(yield* draw(none, kind)).toMatchObject(COLD)
      const kept = yield* Effect.forEach(yield* entries, (entry) => fs.readFileString(entry), { concurrency: 1 })
      const solver = Solver.Solver.of({
        capabilities: { honours: new Set(), interactive: false, incremental: false, deterministic: true },
        solve: () => Effect.die("the flowchart asks no solver")
      })
      const pictures = Assets.Assets.of({
        resolve: () => Effect.die("the flowchart has no picture"),
        probe: () => Effect.die("the flowchart has no picture")
      })
      const engine: Layout.Engine = { ...Option.getOrThrow(Array.head(Layout.builtins)), name: "mine" }
      const rasterizer = { rasterize: () => Effect.succeed(new TextEncoder().encode("mine")) }
      const given: ReadonlyArray<readonly [string, Layer.Layer<never>]> = [
        ["a solver", Layer.succeed(Solver.Solver, solver)],
        ["an engine", Layout.register([engine])],
        ["pictures", Layer.succeed(Assets.Assets, pictures)],
        ["faces", Layer.succeed(Text.Fonts, Text.Fonts.of({ ...Text.fontsBuiltin }))]
      ]
      for (const [name, layer] of given) expect([name, yield* draw(layer, "svg")]).toMatchObject([name, OFF])
      // A rasterizer with no name draws the PNGs, and no SVG.
      const nameless = Layer.succeed(Png.Rasterizer, rasterizer)
      expect(yield* draw(nameless, "png")).toMatchObject(OFF)
      expect(yield* draw(nameless, "svg")).toMatchObject(WARM)
      expect(yield* Effect.forEach(yield* entries, (entry) => fs.readFileString(entry), { concurrency: 1 })).toEqual(
        kept
      )
      for (const kind of ["svg", "png"]) expect(yield* draw(none, kind)).toMatchObject(WARM)
    }).pipe(Effect.provide(platform)))

  it.effect("--no-cache reads nothing and writes nothing, whatever names the folder", () =>
    Effect.gen(function*() {
      const { at, cache, entries } = yield* folder
      const env = { ED_CACHE_DIR: cache }
      const args = ["draw", at("flow.mmd"), "--as", "svg", "--no-cache"]
      expect(yield* runIn(env, ...args)).toMatchObject(OFF)
      expect(yield* run(...args, "--cache-dir", cache)).toMatchObject(OFF)
      expect(yield* (yield* FileSystem.FileSystem).exists(cache)).toBe(false)
      // With the folder filled, it is still not read.
      expect(yield* runIn(env, "draw", at("flow.mmd"), "--as", "svg")).toMatchObject(COLD)
      expect(yield* runIn(env, ...args)).toMatchObject(OFF)
      expect((yield* entries).length).toBe(1)
    }).pipe(Effect.provide(platform)))

  it.effect("an entry cut short, changed, emptied, or another request's is drawn again and written over", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { at, cache, entries } = yield* folder
      const draw = (...more: ReadonlyArray<string>) =>
        run("draw", at("flow.mmd"), "--svg", at("out.svg"), "--cache-dir", cache, ...more)
      yield* draw()
      const svg = yield* fs.readFileString(at("out.svg"))
      const [entry = ""] = yield* entries
      const whole = yield* fs.readFileString(entry)
      // Another request's entry, whole and sealed, under this one's name: what two keys of one digest would leave.
      yield* draw("--width", "90")
      const other = yield* fs.readFileString(
        Option.getOrThrow(Array.findFirst(yield* entries, (name) => name !== entry))
      )
      const spoiled = [
        String.slice(whole, 0, whole.length / 2),
        String.replace(whole, "Answer", "Answes"),
        "",
        "no entry",
        other
      ]
      for (const text of spoiled) {
        expect(text).not.toBe(whole)
        yield* fs.writeFileString(entry, text)
        expect(yield* draw()).toMatchObject({ ...COLD, stderr: "" })
        expect(yield* fs.readFileString(at("out.svg"))).toBe(svg)
        expect(yield* draw()).toMatchObject(WARM)
      }
      // One that cannot be read or written at all: drawn, with a warning.
      yield* fs.remove(entry)
      yield* fs.makeDirectory(entry)
      const blocked = yield* draw()
      expect(blocked).toMatchObject({ ended: "Success", ops: ["miss"], draws: 1 })
      expect(blocked.stderr).toContain("a picture was not kept in")
      expect(yield* fs.readFileString(at("out.svg"))).toBe(svg)
    }).pipe(Effect.provide(platform)))

  it.effect("with no folder named, or a blank one, nothing is written but the picture", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { at, dir } = yield* folder
      expect(yield* run("draw", at("flow.mmd"), "--svg", at("out.svg"))).toMatchObject(OFF)
      expect(yield* runIn({ ED_CACHE_DIR: "" }, "draw", at("flow.mmd"), "--svg", at("out.svg"))).toMatchObject(OFF)
      expect((yield* fs.readDirectory(dir)).sort()).toEqual(["flow.mmd", "out.svg"])
    }).pipe(Effect.provide(platform)))

  it.effect("only a picture that was drawn is kept: not words, nor a refusal", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { at, cache, entries } = yield* folder
      expect((yield* run("draw", at("flow.mmd"), "--as", "words", "--cache-dir", cache)).ops).toEqual([])
      yield* fs.writeFileString(at("bad.mmd"), "no diagram at all\n")
      expect((yield* run("draw", at("bad.mmd"), "--as", "svg", "--cache-dir", cache)).ops).toEqual(["miss"])
      expect(yield* entries).toEqual([])
    }).pipe(Effect.provide(platform)))
})

describe("bin", () => {
  it.live(
    "keeps pictures in ED_CACHE_DIR's folder from one process to the next, and none under a config that fills a slot",
    () =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
        const { at, cache, dir, entries } = yield* folder
        const bin = path.join(import.meta.dirname, "../bin/effect-diagram.ts")
        const draw = (out: string) =>
          spawner.exitCode(ChildProcess.make(
            "bun",
            ["--conditions=@effect-diagram/source", bin, "draw", "flow.mmd", "--png", out],
            { cwd: dir, env: { ED_CACHE_DIR: cache }, extendEnv: true, stdin: "ignore", stdout: "ignore" }
          ))
        expect(yield* draw("cold.png")).toBe(0)
        const [entry = "", ...rest] = yield* entries
        expect(rest).toEqual([])
        const written = (yield* fs.stat(entry)).mtime
        expect(yield* draw("warm.png")).toBe(0)
        expect(yield* fs.readFile(at("warm.png"))).toEqual(yield* fs.readFile(at("cold.png")))
        expect((yield* fs.stat(entry)).mtime).toEqual(written)
        // The config draws every PNG as its own bytes: the kept one must not answer for it, nor be replaced by it.
        yield* fs.symlink(path.join(import.meta.dirname, "../../../node_modules"), at("node_modules"))
        yield* fs.writeFileString(
          at("effect-diagram.config.ts"),
          `import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Png from "effect-diagram/Png"
export default {
  rasterizer: Layer.succeed(Png.Rasterizer, { rasterize: () => Effect.succeed(new TextEncoder().encode("mine")) })
}
`
        )
        expect(yield* draw("mine.png")).toBe(0)
        expect(yield* fs.readFileString(at("mine.png"))).toBe("mine")
        expect(yield* entries).toEqual([entry])
      }).pipe(Effect.provide(platform)),
    90_000
  )
})
