/**
 * The bin on Bun with its own files: it serves every built-in type (the library's registry, `effect-diagram/Types`),
 * and what it prints on stdout and stderr, and its exit code. Its host logs on stderr, and keeps the capability it
 * promises, a rasterizer (PAT-03), which `doctor` tries.
 */
import * as Cli from "@effect-diagram/cli/Cli"
import * as Observe from "@effect-diagram/doc/Observe"
import * as Types from "@effect-diagram/types/Types"
import * as BunChildProcessSpawner from "@effect/platform-bun/BunChildProcessSpawner"
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import * as BunPath from "@effect/platform-bun/BunPath"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Command from "effect/cli/Command"
import * as ConfigProvider from "effect/ConfigProvider"
import * as Console from "effect/Console"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as PlatformError from "effect/PlatformError"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as TestConsole from "effect/testing/TestConsole"
import * as Host from "../src/host.ts"

/** Bun's processes, and the files and paths they need. */
const platform = BunChildProcessSpawner.layer.pipe(Layer.provideMerge(Layer.merge(BunFileSystem.layer, BunPath.layer)))

/** What a program printed, as text. */
const text = (bytes: Stream.Stream<Uint8Array, PlatformError.PlatformError>) =>
  Stream.mkString(Stream.decodeText(bytes))

/** The bin on Bun, run to its end (in `cwd`, when given): its exit code, and what it printed on stdout and stderr. */
const binIn = (cwd: string | undefined, ...argv: ReadonlyArray<string>) =>
  Effect.gen(function*() {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const path = yield* Path.Path
    const bin = path.join(import.meta.dirname, "../bin/effect-diagram.ts")
    const child = yield* spawner.spawn(
      ChildProcess.make("bun", ["--conditions=@effect-diagram/source", bin, ...argv], { cwd, stdin: "ignore" })
    )
    const [status, stdout, stderr] = yield* Effect.all([child.exitCode, text(child.stdout), text(child.stderr)], {
      concurrency: 3
    })
    return { status, stdout, stderr }
  }).pipe(Effect.scoped)
const bin = (...argv: ReadonlyArray<string>) => binIn(undefined, ...argv)

/** A folder of the test's own, removed as its scope closes: `at` names a file in it, `put` writes one and names it. */
const folder = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const dir = yield* fs.makeTempDirectoryScoped({ prefix: "bin-" })
  const at = (name: string) => path.join(dir, name)
  return { dir, at, put: (name: string, content: string) => Effect.as(fs.writeFileString(at(name), content), at(name)) }
})

/** JSON the bin answered with, read field by field as a client reads it. */
const answer = Schema.decodeEffect(Schema.fromJsonString(Schema.Any))
const { $is: lineIs } = /*#__PURE__*/ Data.taggedEnum<Observe.BundleLine>()
/** A recording's line that holds an entry. */
const isEntry = /*#__PURE__*/ lineIs("Entry")
/** A failure reported. */
const isFailure = /*#__PURE__*/ Observe.Event.isAnyOf(["Failure"])
/** A value as the JSON a file or a flag holds. */
const toJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))

describe("bin", () => {
  it.live("serves every built-in type, each once, and says on stderr what it can do here", () =>
    Effect.gen(function*() {
      const listed = yield* bin("types")
      const served = Array.map(
        String.split(String.trim(listed.stdout), "\n"),
        (line) => Array.headNonEmpty(String.split(line, ":"))
      )
      expect(served).toEqual(Array.map(Types.all, (codec) => codec.diagram.name))
      expect(new Set(served).size).toBe(33)
      // ffmpeg is wherever PATH has it, or nowhere.
      expect(listed.stderr).toMatch(
        /^\npng {5}yes: [^\n]+\nassets {2}no: [^\n]+\nfonts {3}no: [^\n]+\nffmpeg {2}(yes|no): [^\n]+\n$/
      )
    }).pipe(Effect.provide(platform)))

  it.live(
    "doctor says the types, the config and each capability, a PNG drawn, and exits 0",
    () =>
      Effect.gen(function*() {
        const { dir } = yield* folder
        const told = yield* binIn(dir, "doctor")
        const lines = String.split(String.trimEnd(told.stdout), "\n")
        expect([told.status, told.stderr, Array.map(lines, (line) => String.trim(String.slice(line, 0, 8)))]).toEqual([
          0,
          "",
          [
            "types",
            "config",
            "png",
            "assets",
            "fonts",
            "ffmpeg"
          ]
        ])
        expect(lines.slice(0, 3)).toEqual([
          `types   33 served: ${Array.join(Array.map(Types.all, (codec) => codec.diagram.name), ", ")}`,
          "config  none: no --config, and no ./effect-diagram.config.ts",
          "png     yes: draw and diff write PNGs, and render films frames"
        ])
      }).pipe(Effect.provide(platform)),
    30_000
  )

  it.live("an answer longer than a pipe holds (64 KiB) reaches stdout whole", () =>
    Effect.gen(function*() {
      // `check` gives the diagram back, so a label of 14,000 words is an answer of 70,000 characters.
      const { put } = yield* folder
      const label = Array.join(Array.replicate("word", 14_000), " ")
      const file = yield* put("long.json", yield* toJson({ nodes: [{ id: "a", label }], edges: [] }))
      const checked = yield* bin("check", file, "--type", "flowchart")
      expect(checked.stdout.length).toBeGreaterThan(65_536)
      expect([checked.status, (yield* answer(checked.stdout)).ok, checked.stderr]).toEqual([0, true, ""])
    }).pipe(Effect.provide(platform)), 30_000)

  it.live(
    "a failure is one line on stderr and exit 1, never a stack; problems are the answer on stdout",
    () =>
      Effect.gen(function*() {
        const { at, put } = yield* folder
        const missing = at("missing.mmd")
        expect(yield* bin("check", missing)).toEqual({
          status: 1,
          stdout: "",
          stderr: `effect-diagram: cannot read ${missing}: no such file or folder\n`
        })
        const bare = yield* put(
          "dangling.json",
          yield* toJson({ nodes: [{ id: "a" }], edges: [{ from: "a", to: "zz" }] })
        )
        const failed = yield* bin("check", bare, "--type", "flowchart")
        expect([failed.status, (yield* answer(failed.stdout)).ok]).toEqual([1, false])
        expect(failed.stderr).toMatch(
          new RegExp(`^effect-diagram: ${bare}: 1 error, the first dangling-ref at [^\n]+\n$`)
        )
        expect(yield* bin("check")).toEqual({
          status: 1,
          stdout: "",
          stderr: "effect-diagram: Missing required argument: diagram (see effect-diagram check --help)\n"
        })
        // `--devtools` after `--` is a positional argument, not stripped as a devtools flag.
        const afterSep = yield* bin("check", "--", "--devtools")
        expect(afterSep.status).toBe(1)
        expect(afterSep.stderr).toContain("cannot read --devtools")
        // Removed `when.state` selector field is refused by `--look`.
        const sample = yield* put("ok.mmd", "flowchart LR\n  a --> b\n")
        const badLook = yield* bin(
          "draw",
          sample,
          "--look",
          yield* toJson({ rules: [{ when: { state: "focus" }, set: { fill: "danger" } }] })
        )
        expect(badLook.status).toBe(1)
        expect(badLook.stderr).toContain("state")
      }).pipe(Effect.provide(platform)),
    30_000
  )
})

describe("bin, observed", () => {
  it.live(
    "--observe with --flight-recorder keeps a failing run frozen at its failure, the Failure in the bundle",
    () =>
      Effect.gen(function*() {
        const { at } = yield* folder
        const missing = at("missing.mmd")
        const told = yield* bin("--observe", `--flight-recorder=${at("b.ndjson")}`, "check", missing)
        expect([told.status, told.stdout]).toEqual([1, ""])
        expect(String.split(told.stderr, "\n")[0]).toBe(
          `effect-diagram: cannot read ${missing}: no such file or folder`
        )
        expect(told.stderr).toMatch(/^observe: \d+ spans, \d+ events, frozen at a failure in .*b\.ndjson$/m)
        const lines = Array.filter(
          String.split(yield* (yield* FileSystem.FileSystem).readFileString(at("b.ndjson")), "\n"),
          (l) => l !== ""
        )
        const read = yield* Effect.forEach(lines, (line) => answer(line), { concurrency: 1 })
        expect(read[0]?.meta?.exit).toBe("Failure")
        const failures = Array.filter(read, (line) => isEntry(line) && isFailure(line.entry.event))
        expect(Array.map(failures, (line) => line.entry.event.message)).toEqual([
          `cannot read ${missing}: no such file or folder`
        ])
      }).pipe(Effect.provide(platform)),
    30_000
  )

  it.live(
    "--observe naming an unknown category fails at once, in one line, and runs nothing",
    () =>
      Effect.gen(function*() {
        const told = yield* bin("--observe=pass,bogus", "types")
        expect(told).toEqual({
          status: 1,
          stdout: "",
          stderr: `effect-diagram: --observe: unknown categories bogus: name some of ${
            Array.join([
              "pass",
              "match",
              "cache",
              "kernel",
              "solver",
              "interactive",
              "fiber",
              "wide",
              "log",
              "flight",
              "all",
              "none"
            ], ", ")
          }\n`
        })
      }).pipe(Effect.provide(platform)),
    30_000
  )

  it.live(
    "--observe with --perfetto writes the bundle and the Chrome trace both; --perfetto alone, the trace alone",
    () =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const { at, dir } = yield* folder
        const both = yield* binIn(dir, "--observe", "--perfetto=p.json", "types")
        expect(both.status).toBe(0)
        expect(both.stderr).toMatch(/^observe: \d+ spans, \d+ events in p\.json, effect-diagram\.trace\.ndjson$/m)
        expect(Array.sort(yield* fs.readDirectory(dir), Order.String)).toEqual([
          "effect-diagram.trace.ndjson",
          "p.json"
        ])
        const alone = yield* binIn(dir, "--perfetto=q.json", "types")
        expect(alone.status).toBe(0)
        expect(yield* fs.exists(at("q.json"))).toBe(true)
        expect(Array.sort(yield* fs.readDirectory(dir), Order.String)).toEqual([
          "effect-diagram.trace.ndjson",
          "p.json",
          "q.json"
        ])
      }).pipe(Effect.provide(platform)),
    30_000
  )
})

/** What an effect prints with a fresh console: the lines on stdout, and the lines on stderr, as text. */
const lines = <A, E, R>(self: Effect.Effect<A, E, R>) =>
  Effect.gen(function*() {
    yield* Effect.exit(self)
    const asText = (logged: ReadonlyArray<unknown>) => Array.map(logged, (line) => globalThis.String(line))
    return [asText(yield* TestConsole.logLines), asText(yield* TestConsole.errorLines)] as const
  }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))

describe("host", () => {
  it.effect("logs on stderr, never on stdout, where answers and the MCP stream go", () =>
    Effect.gen(function*() {
      // Without the host, Effect's logger writes on stdout.
      const [stdout] = yield* lines(Effect.logWarning("a warning"))
      expect(Array.join(stdout, " ")).toContain("a warning")
      const [none, stderr] = yield* lines(Effect.logWarning("a warning")).pipe(Effect.provide(Host.layer))
      expect(none).toEqual([])
      expect(Array.join(stderr, " ")).toContain("a warning")
    }))

  it.effect("logs what runMain would report, a defect, and never a failure the command said already", () =>
    Effect.gen(function*() {
      const { at } = yield* folder
      const missing = at("gone.mmd")
      const failed = Command.runWith(Cli.command, { version: "0" })(["check", missing])
      expect(yield* lines(Effect.tapCause(failed, Host.logUnreported))).toEqual([[], [
        `effect-diagram: cannot read ${missing}: no such file or folder`
      ]])
      const [, logged] = yield* lines(Host.logUnreported(Cause.die(new Error("a bug"))))
      expect(Array.join(logged, " ")).toContain("a bug")
      expect(yield* lines(Host.logUnreported(Cause.interrupt()))).toEqual([[], []])
    }).pipe(Effect.provide(Host.layer)))

  it.effect("keeps the capability it promises, a rasterizer; it holds no assets and no faces beyond the default", () =>
    Effect.gen(function*() {
      const noPrograms = ChildProcessSpawner.make(() =>
        Effect.fail(PlatformError.systemError({ _tag: "NotFound", module: "ChildProcess", method: "spawn" }))
      )
      const listed = yield* Cli.capabilities.pipe(
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, noPrograms)
      )
      expect(listed).toEqual([
        { id: "png", active: true },
        { id: "assets", active: false },
        { id: "fonts", active: false },
        { id: "ffmpeg", active: false }
      ])
    }).pipe(Effect.provide(Host.layer)))

  it("takes --devtools[=url] out of the arguments, before any --", () => {
    expect(Host.devtools(["--devtools=ws://box:1", "types"])).toEqual({
      args: ["types"],
      devtools: Option.some("ws://box:1")
    })
    expect(Host.devtools(["types", "--devtools"])).toEqual({ args: ["types"], devtools: Option.some(undefined) })
    expect(Host.devtools(["check", "--", "--devtools"])).toEqual({
      args: ["check", "--", "--devtools"],
      devtools: Option.none()
    })
  })

  it.effect("reads its knobs through Config, from whatever ConfigProvider it is given", () =>
    Effect.gen(function*() {
      const read = (env: Record<string, string>) => Host.knobs.parse(ConfigProvider.fromEnv({ env }))
      const unset = {
        devtools: Option.none(),
        logLevel: Option.none(),
        otlp: Option.none(),
        otlpFormat: "json",
        logFormat: Option.none(),
        runtimeMetrics: false,
        metrics: Option.none(),
        workers: Option.none(),
        ffmpeg: Option.none()
      }
      expect(yield* read({})).toEqual(unset)
      const set = yield* read({ ED_DEVTOOLS_URL: "ws://box:2", ED_LOG_LEVEL: "Debug" })
      expect(set).toEqual({ ...unset, devtools: Option.some("ws://box:2"), logLevel: Option.some("Debug") })
      // The flag wins over the environment; the environment stands in when there is no flag.
      expect(Host.devtoolsUrl(Option.some("ws://flag:1"), set)).toEqual(Option.some("ws://flag:1"))
      expect(Host.devtoolsUrl(Option.some(undefined), set)).toEqual(Option.some(undefined))
      expect(Host.devtoolsUrl(Option.none(), set)).toEqual(Option.some("ws://box:2"))
      expect(Host.devtoolsUrl(Option.none(), yield* read({}))).toEqual(Option.none())
      expect(Exit.isFailure(yield* Effect.exit(read({ ED_LOG_LEVEL: "Loud" })))).toBe(true)
    }))

  it("takes --otlp[=url] out of the arguments, and the flag wins over ED_OTLP_URL", () => {
    expect(Host.otlp(["--otlp", "draw", "a.mmd"])).toEqual({ args: ["draw", "a.mmd"], otlp: Option.some(undefined) })
    expect(Host.otlp(["types", "--otlp=http://collector:4318"])).toEqual({
      args: ["types"],
      otlp: Option.some("http://collector:4318")
    })
    expect(Host.otlp(["check", "--", "--otlp"]).otlp).toEqual(Option.none())
    expect(Host.otlp(["--otlpx"]).otlp).toEqual(Option.none())
    const knobs = (otlp: Option.Option<string>): Host.Knobs => ({
      devtools: Option.none(),
      logLevel: Option.none(),
      otlp,
      otlpFormat: "json",
      logFormat: Option.none(),
      runtimeMetrics: false,
      metrics: Option.none(),
      workers: Option.none(),
      ffmpeg: Option.none()
    })
    expect(Host.otlpUrl(Option.some(undefined), knobs(Option.none()))).toEqual(Option.some(Host.OTLP_URL))
    expect(Host.otlpUrl(Option.some("http://flag:1"), knobs(Option.some("http://env:2")))).toEqual(
      Option.some("http://flag:1")
    )
    expect(Host.otlpUrl(Option.none(), knobs(Option.some("http://env:2")))).toEqual(Option.some("http://env:2"))
    expect(Host.otlpUrl(Option.none(), knobs(Option.none()))).toEqual(Option.none())
  })

  it.effect("reads ED_OTLP_URL, ED_WORKERS and ED_FFMPEG", () =>
    Effect.gen(function*() {
      const read = (env: Record<string, string>) => Host.knobs.parse(ConfigProvider.fromEnv({ env }))
      const set = yield* read({
        ED_OTLP_URL: "http://collector:4318",
        ED_WORKERS: "3",
        ED_FFMPEG: "/opt/ffmpeg/bin/ffmpeg"
      })
      expect([set.otlp, set.workers, set.ffmpeg]).toEqual([
        Option.some("http://collector:4318"),
        Option.some(3),
        Option.some("/opt/ffmpeg/bin/ffmpeg")
      ])
      expect(Exit.isFailure(yield* Effect.exit(read({ ED_WORKERS: "many" })))).toBe(true)
    }))

  it.effect("reads spec 07 §2.6's names only: the longer names the host read before M6 set no knob", () =>
    Effect.gen(function*() {
      const read = (env: Record<string, string>) => Host.knobs.parse(ConfigProvider.fromEnv({ env }))
      const old = yield* read({
        EFFECT_DIAGRAM_DEVTOOLS: "ws://box:2",
        EFFECT_DIAGRAM_LOG_LEVEL: "Debug",
        EFFECT_DIAGRAM_OTLP: "http://collector:4318",
        EFFECT_DIAGRAM_WORKERS: "3",
        EFFECT_DIAGRAM_FFMPEG: "/opt/ffmpeg/bin/ffmpeg"
      })
      expect(old).toEqual({
        devtools: Option.none(),
        logLevel: Option.none(),
        otlp: Option.none(),
        otlpFormat: "json",
        logFormat: Option.none(),
        runtimeMetrics: false,
        metrics: Option.none(),
        workers: Option.none(),
        ffmpeg: Option.none()
      })
    }))

  it.effect("logs from the level ED_LOG_LEVEL sets, and says a malformed knob on stderr", () =>
    Effect.gen(function*() {
      const under = (env: Record<string, string>) =>
        Layer.provide(Host.layerWith(Option.none()), ConfigProvider.layer(ConfigProvider.fromEnv({ env })))
      const [, warned] = yield* lines(Effect.logWarning("a warning")).pipe(Effect.provide(under({})))
      expect(Array.join(warned, " ")).toContain("a warning")
      const [, quiet] = yield* lines(Effect.logWarning("a warning")).pipe(
        Effect.provide(under({ ED_LOG_LEVEL: "Error" }))
      )
      expect(quiet).toEqual([])
      const [, said] = yield* lines(Effect.provide(Effect.void, under({ ED_LOG_LEVEL: "Loud" })))
      expect(said.length).toBe(1)
      expect(said[0]).toMatch(/^effect-diagram: .*ED_LOG_LEVEL/)
    }))
})
