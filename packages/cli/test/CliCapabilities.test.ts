/**
 * What the command can do here (PAT-03). `Cli.capabilities` lists each optional capability, found or not: a
 * rasterizer, pictures by address, faces beyond the default face, and ffmpeg on PATH, which a fake spawner stands for
 * here (found, missing, failing or silent). `types` says the list on stderr after its own; `doctor` says it with the
 * types served and the config read, tries a rasterizer on one pixel, and exits 0.
 */
import * as Cli from "@effect-diagram/cli/Cli"
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Assets from "@effect-diagram/render/Assets"
import * as Png from "@effect-diagram/render/Png"
import * as Text from "@effect-diagram/text/Text"
import { mermaid as quadrant } from "@effect-diagram/types/types/quadrant/mermaid"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Sink from "effect/Sink"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as TestClock from "effect/testing/TestClock"
import { environment, folder, modules, nothingOnPath, run } from "./cliHost.ts"
import { host, noPng } from "./host.ts"

/** What a fake spawner was asked to run. */
interface Asked {
  readonly command: string
  readonly args: ReadonlyArray<string>
}

/** A program on PATH whose run ends as `exited` says, recording what it was asked to run. */
const program = (exited: Effect.Effect<number>, asked: Array<Asked> = []) =>
  ChildProcessSpawner.make((command) =>
    Effect.sync(() => {
      if (ChildProcess.isStandardCommand(command)) {
        asked.push({ command: command.command, args: Array.map(command.args, globalThis.String) })
      }
      const exitCode = Effect.map(exited, ChildProcessSpawner.ExitCode)
      return ChildProcessSpawner.makeHandle({
        pid: ChildProcessSpawner.ProcessId(1),
        exitCode,
        exitStatus: Effect.map(exitCode, (code) => ({ _tag: "Exited", code }) as const),
        isRunning: Effect.succeed(false),
        kill: () => Effect.void,
        stdin: Sink.drain,
        stdout: Stream.empty,
        stderr: Stream.empty,
        all: Stream.empty,
        getInputFd: () => Sink.drain,
        getOutputFd: () => Stream.empty,
        unref: Effect.succeed(Effect.void)
      })
    })
  )

/** ffmpeg on PATH, exiting 0. */
const ffmpeg = program(Effect.succeed(0))
const withSpawner = (spawner: typeof ChildProcessSpawner.ChildProcessSpawner.Service) =>
  Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner)

/** The list as `[id, active]` pairs. */
const pairs = (list: ReadonlyArray<Cli.Capability>) => Array.map(list, (c) => [c.id, c.active] as const)

/** A host's own faces: the default face's tables, as a service of their own. */
const ownFonts = Text.Fonts.of({ table: Text.fontsBuiltin.table, inline: Text.fontsBuiltin.inline })

/** What `types` and `doctor` say of each capability, in the command's words. */
const SAYS = {
  png: {
    yes: "png     yes: draw and diff write PNGs, and render films frames",
    no:
      "png     no: no rasterizer is provided, so draw and diff write no PNG and render fails; a config's rasterizer slot adds one"
  },
  assets:
    "assets  no: only data URLs load, and other pictures draw as placeholders; a config's assets slot adds a store",
  fonts: "fonts   no: the default face only, whose widths measure text in any family; a config's fonts slot adds faces",
  ffmpeg: {
    yes: "ffmpeg  yes: on PATH, for render --to mp4, webm and mov",
    no: "ffmpeg  no: not on PATH: render --to mp4, webm and mov need it; PNG frames and raw RGBA do not"
  }
}

describe("Cli.capabilities", () => {
  it.effect("the agent's two, faces beyond the default face, and ffmpeg run on PATH, each found or not", () =>
    Effect.gen(function*() {
      const asked: Array<Asked> = []
      const found = yield* Cli.capabilities.pipe(withSpawner(program(Effect.succeed(0), asked)))
      expect(pairs(found)).toEqual([["png", true], ["assets", false], ["fonts", false], ["ffmpeg", true]])
      expect(asked).toEqual([{ command: "ffmpeg", args: ["-version"] }])
      // ffmpeg missing, or exiting with another code, is absent.
      for (const spawner of [nothingOnPath, program(Effect.succeed(1))]) {
        expect(pairs(yield* Cli.capabilities.pipe(withSpawner(spawner)))).toEqual([
          ["png", true],
          ["assets", false],
          ["fonts", false],
          ["ffmpeg", false]
        ])
      }
    }).pipe(Effect.provide(host)))

  it.effect("a host without a rasterizer, with a store of pictures and faces of its own", () =>
    Effect.gen(function*() {
      const listed = yield* Cli.capabilities.pipe(withSpawner(ffmpeg))
      expect(pairs(listed)).toEqual([["png", false], ["assets", true], ["fonts", true], ["ffmpeg", true]])
    }).pipe(
      Effect.provideService(Text.Fonts, ownFonts),
      Effect.provide(Layer.merge(noPng, Assets.layerMemory({})))
    ))

  it.effect("an ffmpeg that does not answer within two seconds is absent", () =>
    Effect.gen(function*() {
      const listing = yield* Effect.forkChild(Cli.capabilities.pipe(withSpawner(program(Effect.never))))
      yield* TestClock.adjust("2 seconds")
      expect(pairs(yield* Fiber.join(listing)).at(-1)).toEqual(["ffmpeg", false])
    }).pipe(Effect.provide(host)))
})

const imports = modules()

layer(Layer.merge(host, environment(imports.importer)))("Cli types and doctor", (it) => {
  it.effect("types: the list alone on stdout, then what the command can do here on stderr", () =>
    Effect.gen(function*() {
      const listed = yield* run("types").pipe(withSpawner(ffmpeg))
      expect(listed.exit._tag).toBe("Success")
      expect(Array.map(String.split(listed.printed, "\n"), (line) => Array.headNonEmpty(String.split(line, ":"))))
        .toEqual(["flowchart", "pie"])
      expect(listed.said).toEqual([Array.join(["", SAYS.png.yes, SAYS.assets, SAYS.fonts, SAYS.ffmpeg.yes], "\n")])
    }))

  it.effect("doctor: the types served, the config read, and each capability; it exits 0", () =>
    Effect.gen(function*() {
      const told = yield* run("doctor").pipe(withSpawner(ffmpeg))
      expect([told.exit._tag, told.said]).toEqual(["Success", []])
      expect(String.split(told.printed, "\n")).toEqual([
        "types   2 served: flowchart, pie",
        "config  none: no --config, and no ./effect-diagram.config.ts",
        SAYS.png.yes,
        SAYS.assets,
        SAYS.fonts,
        SAYS.ffmpeg.yes
      ])
      // A config file: its name and the slots it fills, and what they serve.
      const { at } = yield* folder("cli-capabilities-")
      const file = yield* imports.add(
        at("quadrant.ts"),
        () => Promise.resolve({ default: { types: Diagram.register([quadrant]) } satisfies Cli.Config })
      )
      const configured = yield* run("--config", file, "doctor")
      expect(String.split(configured.printed, "\n").slice(0, 2)).toEqual([
        "types   3 served: flowchart, pie, quadrantChart",
        `config  ${file}: types`
      ])
    }))

  it.effect("doctor tries a rasterizer on one pixel: one that fails says why, and doctor still exits 0", () =>
    Effect.gen(function*() {
      const tried: Array<number> = []
      const failing = Png.Rasterizer.of({
        rasterize: (_svg, options) =>
          Effect.suspend(() => {
            tried.push(options.scale)
            return Effect.fail(new Png.PngError({ reason: "PNGs need @resvg/resvg-wasm: bun add @resvg/resvg-wasm" }))
          })
      })
      const told = yield* run("doctor").pipe(Effect.provideService(Png.Rasterizer, failing))
      expect([told.exit._tag, tried]).toEqual(["Success", [1]])
      expect(String.split(told.printed, "\n").slice(2)).toEqual([
        "png     fails: PNGs need @resvg/resvg-wasm: bun add @resvg/resvg-wasm",
        SAYS.assets,
        SAYS.fonts,
        SAYS.ffmpeg.no
      ])
      // types lists without trying.
      const listed = yield* run("types").pipe(Effect.provideService(Png.Rasterizer, failing))
      expect([listed.said, tried]).toEqual([[
        Array.join(["", SAYS.png.yes, SAYS.assets, SAYS.fonts, SAYS.ffmpeg.no], "\n")
      ], [
        1
      ]])
      // A rasterizer that dies is said the same way: doctor is where a broken one is looked at.
      const dying = Png.Rasterizer.of({ rasterize: () => Effect.die(new Error("resvg panicked")) })
      const died = yield* run("doctor").pipe(Effect.provideService(Png.Rasterizer, dying))
      expect([died.exit._tag, String.split(died.printed, "\n")[2]]).toEqual([
        "Success",
        "png     fails: resvg panicked"
      ])
    }))
})

layer(Layer.merge(noPng, environment(imports.importer)))("Cli without a rasterizer", (it) => {
  it.effect("doctor says there is none, and how to add one; it exits 0", () =>
    Effect.gen(function*() {
      const told = yield* run("doctor")
      expect([told.exit._tag, String.split(told.printed, "\n").slice(2)]).toEqual([
        "Success",
        [SAYS.png.no, SAYS.assets, SAYS.fonts, SAYS.ffmpeg.no]
      ])
    }))
})
