/**
 * `--watch` (spec 07 §2.4). `Watch.loop` runs a command on a build of its layers kept in a `LayerRef`, read afresh
 * by each run, and releases the build before as it makes the next. The bin, watching in a folder of the test's own,
 * draws again when a module its config imports changes, on the rasterizer the config builds anew, once the old one is
 * released, and again when the diagram file changes: the config's rasterizer says on stderr when it is built and
 * released, and draws every PNG as its version's bytes, which the config imports.
 */
import * as BunChildProcessSpawner from "@effect/platform-bun/BunChildProcessSpawner"
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import * as BunPath from "@effect/platform-bun/BunPath"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import type * as PlatformError from "effect/PlatformError"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Queue from "effect/Queue"
import * as Ref from "effect/Ref"
import * as Schedule from "effect/Schedule"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as Host from "../src/host.ts"
import * as Watch from "../src/watch.ts"

/** Which build of its layer a run reads: the n-th. */
class Build extends Context.Service<Build, number>()("test/Build") {}

describe("Watch.loop", () => {
  it.effect("runs on each build in turn, the build before released as the next is made, the last as it stops", () =>
    Effect.gen(function*() {
      const said = yield* Ref.make<ReadonlyArray<string>>([])
      const say = (line: string) => Ref.update(said, Array.append(line))
      const builds = yield* Ref.make(0)
      const layer = Layer.effect(
        Build,
        Effect.acquireRelease(
          Effect.tap(Ref.updateAndGet(builds, Number.increment), (n) => say(`built ${n}`)),
          (n) => say(`released ${n}`)
        )
      )
      const changes = yield* Queue.unbounded<void>()
      const ran = yield* Queue.unbounded<void>()
      const run = Effect.gen(function*() {
        yield* say(`ran on ${yield* Build}`)
        yield* Queue.offer(ran, undefined)
      })
      const loop = yield* Effect.forkChild(Watch.loop(run, layer, Stream.fromQueue(changes), () => Effect.void))
      const change = Effect.andThen(Queue.offer(changes, undefined), Queue.take(ran))
      yield* change
      // The run has ended, and let go of its build, which stands until the next change.
      yield* Effect.repeat(Effect.yieldNow, { times: 100 })
      expect(yield* Ref.get(said)).toEqual(["built 1", "ran on 1"])
      yield* change
      yield* Fiber.interrupt(loop)
      expect(yield* Ref.get(said)).toEqual([
        "built 1",
        "ran on 1",
        "released 1",
        "built 2",
        "ran on 2",
        "released 2"
      ])
    }))
})

/** Bun's processes, and the files and paths they need. */
const platform = BunChildProcessSpawner.layer.pipe(Layer.provideMerge(Layer.merge(BunFileSystem.layer, BunPath.layer)))

/** What a stream of bytes has said, read as it comes: `now`, so far, and `whole`, once it has ended. */
const reading = (bytes: Stream.Stream<Uint8Array, PlatformError.PlatformError>) =>
  Effect.gen(function*() {
    const text = yield* Ref.make("")
    const reader = yield* Effect.forkScoped(
      Stream.runForEach(Stream.decodeText(bytes), (chunk) => Ref.update(text, (all) => all + chunk))
    )
    return { now: Ref.get(text), whole: Effect.andThen(Fiber.join(reader), Ref.get(text)) }
  })

/** The bin on Bun, in `cwd`, killed as the scope closes: what it says on stdout and stderr, and how to stop it. */
const binIn = (cwd: string, ...argv: ReadonlyArray<string>) =>
  Effect.gen(function*() {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const path = yield* Path.Path
    const bin = path.join(import.meta.dirname, "../bin/effect-diagram.ts")
    const child = yield* spawner.spawn(
      ChildProcess.make("bun", ["--conditions=@effect-diagram/source", bin, ...argv], { cwd, stdin: "ignore" })
    )
    const stdout = yield* reading(child.stdout)
    const stderr = yield* reading(child.stderr)
    return { stdout, stderr, stop: child.kill({ forceKillAfter: Duration.seconds(5) }) }
  })

/** `read` every 50 ms until what it gives passes `done`, for 30 s at most. */
const until = <A, E, R>(read: Effect.Effect<A, E, R>, done: (a: A) => boolean) =>
  read.pipe(
    Effect.repeat({ until: done, schedule: Schedule.spaced(Duration.millis(50)) }),
    Effect.timeout(Duration.seconds(30))
  )

/**
 * A config whose rasterizer says on stderr when it is built and released, and draws every PNG as the bytes of the
 * version `./version.ts` gives.
 */
const CONFIG = `import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Png from "effect-diagram/Png"
import { version } from "./version.ts"

const say = (line: string) => Effect.sync(() => process.stderr.write(line + "\\n"))
const drawn = Png.Rasterizer.of({ rasterize: () => Effect.succeed(new TextEncoder().encode(version)) })

export default {
  rasterizer: Layer.effect(
    Png.Rasterizer,
    Effect.acquireRelease(Effect.as(say("built " + version), drawn), () => say("released " + version))
  )
}
`
const versionOf = (version: string) => `export const version = "${version}"\n`

describe("--watch", () => {
  it.live(
    "draws again when a module the config imports changes, then the diagram, each build released before the next",
    () =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const dir = yield* fs.makeTempDirectoryScoped({ prefix: "watch-" })
        const at = (name: string) => path.join(dir, name)
        // The config imports effect and effect-diagram as a project's own would: from its folder's node_modules.
        yield* fs.symlink(path.join(import.meta.dirname, "../../../node_modules"), at("node_modules"))
        yield* fs.writeFileString(at("flow.mmd"), "flowchart LR\n  a --> b\n")
        yield* fs.writeFileString(at("version.ts"), versionOf("v1"))
        yield* fs.writeFileString(at("effect-diagram.config.ts"), CONFIG)
        const bin = yield* binIn(dir, "draw", "flow.mmd", "--png", "out.png", "--watch")
        // What it has drawn, how many answers it has printed, and what it has said on stderr.
        const seen = Effect.all([
          Effect.orElseSucceed(fs.readFileString(at("out.png")), () => ""),
          Effect.map(bin.stdout.now, (out) => String.split(out, `"wrote"`).length - 1),
          bin.stderr.now
        ], { concurrency: 1 })
        // The first run's build is kept once the run ends: built, and not released.
        expect(
          yield* until(seen, ([png, answers, said]) => png === "v1" && answers >= 1 && String.includes("v1\n")(said))
        ).toEqual(["v1", 1, "built v1\n"])
        // The module the config imports changes, the config file not: it is read again, and the config built anew.
        yield* fs.writeFileString(at("version.ts"), versionOf("v2"))
        expect(
          yield* until(seen, ([png, answers, said]) => png === "v2" && answers >= 2 && String.includes("v2\n")(said))
        ).toEqual(["v2", 2, "built v1\nreleased v1\nbuilt v2\n"])
        // The diagram changes: drawn a third time, on a build of the same version.
        yield* fs.writeFileString(at("flow.mmd"), "flowchart LR\n  a --> c\n")
        expect(yield* until(seen, ([, answers]) => answers >= 3)).toEqual([
          "v2",
          3,
          "built v1\nreleased v1\nbuilt v2\nreleased v2\nbuilt v2\n"
        ])
        // Stopped, it releases the build it kept.
        yield* bin.stop
        expect(yield* bin.stderr.whole).toBe("built v1\nreleased v1\nbuilt v2\nreleased v2\nbuilt v2\nreleased v2\n")
      }).pipe(Effect.scoped, Effect.provide(platform)),
    90_000
  )

  it.live(
    "draws several diagrams again when one changes, the others answered from --cache-dir",
    () =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const dir = yield* fs.makeTempDirectoryScoped({ prefix: "watch-" })
        const at = (name: string) => path.join(dir, name)
        yield* fs.writeFileString(at("a.mmd"), "flowchart LR\n  a --> b\n")
        yield* fs.writeFileString(at("b.mmd"), "flowchart LR\n  c --> d\n")
        const bin = yield* binIn(dir, "draw", "a.mmd", "b.mmd", "--cache-dir", "kept", "--watch")
        const answers = Effect.map(bin.stdout.now, (out) => String.split(out, `"wrote"`).length - 1)
        const entries = Effect.map(fs.readDirectory(at("kept")), (names) => names.length)
        yield* until(answers, (n) => n >= 2)
        expect(yield* entries).toBe(2)
        const before = yield* fs.readFile(at("a.png"))
        // The second diagram changes: one picture more is kept, so the first, answered again, was not drawn.
        yield* fs.writeFileString(at("b.mmd"), "flowchart LR\n  c --> d --> e\n")
        yield* until(answers, (n) => n >= 4)
        expect(yield* entries).toBe(3)
        expect(yield* fs.readFile(at("a.png"))).toEqual(before)
        yield* bin.stop
        expect(yield* bin.stderr.whole).toBe("")
      }).pipe(Effect.scoped, Effect.provide(platform)),
    90_000
  )
})

describe("host", () => {
  it("takes --watch out of the arguments, before any --, and finds the config file to watch", () => {
    expect(Host.watch(["draw", "a.mmd", "--watch"])).toEqual({ args: ["draw", "a.mmd"], watch: true })
    expect(Host.watch(["check", "--", "--watch"])).toEqual({ args: ["check", "--", "--watch"], watch: false })
    // mcp is never run again mid-session: its flag is taken, and it runs once.
    expect(Host.watch(["mcp", "--watch"])).toEqual({ args: ["mcp"], watch: false })
    expect(Host.watch(["--config", "brand.ts", "mcp", "--watch"])).toEqual({
      args: ["--config", "brand.ts", "mcp"],
      watch: false
    })
    // The files it reads: the positional words after the subcommand, including positional inputs after `--`, never a flag's value or stdin.
    expect(Host.inputs(["draw", "a.mmd", "--png", "out.png", "--config=brand.ts", "b.mmd", "--", "c.mmd"])).toEqual([
      "a.mmd",
      "b.mmd",
      "c.mmd"
    ])
    // `--watch=false` disables watch, repeated `--watch` flags are all stripped (last wins), and positional inputs after `--` are watched.
    expect(Host.watch(["draw", "a.mmd", "--watch=false"])).toEqual({ args: ["draw", "a.mmd"], watch: false })
    expect(Host.watch(["draw", "a.mmd", "--watch=0"])).toEqual({ args: ["draw", "a.mmd"], watch: false })
    expect(Host.watch(["draw", "a.mmd", "--watch=true"])).toEqual({ args: ["draw", "a.mmd"], watch: true })
    expect(Host.watch(["draw", "--watch", "a.mmd", "--watch"])).toEqual({ args: ["draw", "a.mmd"], watch: true })
    expect(Host.watch(["draw", "--watch", "a.mmd", "--watch=false"])).toEqual({ args: ["draw", "a.mmd"], watch: false })
    expect(Host.watch(["draw", "--watch=false", "a.mmd", "--watch"])).toEqual({ args: ["draw", "a.mmd"], watch: true })
    const afterDash = Host.watch(["check", "--watch", "--", "a.mmd"])
    expect(afterDash).toEqual({ args: ["check", "--", "a.mmd"], watch: true })
    expect(Host.inputs(afterDash.args)).toEqual(["a.mmd"])
    expect(Host.inputs(["check", "--", "-weird.mmd"])).toEqual(["-weird.mmd"])
    expect(Host.inputs(["--config", "brand.ts", "render", "film.ts", "--to", "mp4"])).toEqual(["film.ts"])
    expect(Host.inputs(["check", "-"])).toEqual([])
    // A boolean flag takes no value, so the file after it is still read, and watched.
    expect(Host.inputs(["check", "--fix", "a.mmd"])).toEqual(["a.mmd"])
    expect(Host.inputs(["edit", "--write", "a.mmd", "--ops", "ops.json", "b.mmd"])).toEqual(["a.mmd", "b.mmd"])
    expect(Host.watch(["check", "--fix", "a.mmd", "--watch"])).toEqual({
      args: ["check", "--fix", "a.mmd"],
      watch: true
    })
    expect(Host.inputs(Host.watch(["check", "--fix", "a.mmd", "--watch"]).args)).toEqual(["a.mmd"])
    // The root's flags, before the subcommand, are its own: --config takes a file, --help none.
    expect(Host.inputs(["--help", "check", "a.mmd"])).toEqual(["a.mmd"])
    expect(Host.configFile(["draw", "a.mmd", "--config", "brand.ts"])).toEqual(Option.some("brand.ts"))
    expect(Host.configFile(["--config=brand.ts", "draw", "a.mmd"])).toEqual(Option.some("brand.ts"))
    expect(Host.configFile(["draw", "a.mmd"])).toEqual(Option.none())
    // After a --, or with no file before one, --config names none.
    expect(Host.configFile(["check", "--", "--config", "brand.ts"])).toEqual(Option.none())
    expect(Host.configFile(["check", "--config", "--", "brand.ts"])).toEqual(Option.none())
    expect(Host.configFile(["check", "a.mmd", "--config"])).toEqual(Option.none())
  })
})
