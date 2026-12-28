/**
 * What the command can do here (PAT-03): each optional capability, found or not. `png` and `assets` are the agent's
 * (`Agent.capabilities`); `fonts` is faces beyond the bundled default face, which every host has; `ffmpeg` is looked
 * for on PATH and never required, as only `render --to mp4|webm|mov` runs it. `types` says them on stderr after its
 * list. `doctor` says them with the types served and the config read, and tries a rasterizer it finds on one pixel, so
 * a resvg that is not installed shows before the first PNG.
 */
import * as Agent from "@effect-diagram/agent/Agent"
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Png from "@effect-diagram/render/Png"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Command from "effect/cli/Command"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Option from "effect/Option"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as String from "effect/String"
import { type Capability, Loaded, messageOf, oneLine } from "./cliTypes.ts"

/** How long `ffmpeg -version` may take: past it, ffmpeg counts as absent. */
const PATIENCE = "2 seconds"

/** Whether `program -version` exits 0 in time: not found, another exit code or no answer is absent. */
const onPath = (program: string): Effect.Effect<boolean, never, ChildProcessSpawner.ChildProcessSpawner> =>
  ChildProcessSpawner.ChildProcessSpawner.use((spawner) =>
    spawner.exitCode(
      ChildProcess.make(program, ["-version"], { stdin: "ignore", stdout: "ignore", stderr: "ignore" })
    )
  ).pipe(
    Effect.timeoutOption(PATIENCE),
    Effect.map((code) => Option.exists(code, (c) => c === 0)),
    Effect.orElseSucceed(() => false)
  )

/**
 * The command's optional capabilities, each found or not: the agent's two (`png` and `assets`, read off the context),
 * then `fonts`, a `Text.Fonts` other than the bundled default face's, and `ffmpeg`, `ffmpeg -version` run on PATH
 * through the host's process spawner, which counts as absent unless it exits 0 within two seconds.
 */
export const capabilities: Effect.Effect<ReadonlyArray<Capability>, never, ChildProcessSpawner.ChildProcessSpawner> =
  /*#__PURE__*/ Effect.withSpan(
    /*#__PURE__*/ Effect.gen(function*() {
      const { services } = yield* Agent.capabilities
      const fonts = yield* Effect.serviceOption(Text.Fonts)
      const found: ReadonlyArray<Capability> = [
        ...services,
        { id: "fonts", active: Option.exists(fonts, (f) => f !== Text.fontsBuiltin) },
        { id: "ffmpeg", active: yield* onPath("ffmpeg") }
      ]
      return found
    }),
    "effect-diagram/Cli/capabilities"
  )

/** A capability as `doctor` found it: where a rasterizer it holds could not make a PNG, why. */
interface Checked extends Capability {
  readonly fails?: string | undefined
}

/**
 * The list, with a rasterizer it holds tried on one pixel (`Png.write`): where that fails, as when resvg, an optional
 * peer dependency, is not installed, `png` says why. A defect in the rasterizer is said too: doctor is where a broken
 * one is looked at.
 */
const tried = /*#__PURE__*/ Effect.fnUntraced(function*(list: ReadonlyArray<Capability>) {
  const rasterizer = yield* Effect.serviceOption(Png.Rasterizer)
  if (Option.isNone(rasterizer)) return list
  const pixel = Effect.provideService(Png.write(Scene.empty(1, 1), { scale: 1 }), Png.Rasterizer, rasterizer.value)
  const made = yield* Effect.exit(pixel)
  if (Exit.isSuccess(made)) return list
  if (Cause.hasInterruptsOnly(made.cause)) return yield* Effect.interrupt
  const fails = oneLine(messageOf(Cause.squash(made.cause)))
  return Array.map(list, (c): Checked => (c.id === "png" ? { ...c, fails } : c))
})

/** What each capability gives, and what its absence means, in the command's words. */
const WORDS: Readonly<Record<Capability["id"], { readonly yes: string; readonly no: string }>> = {
  png: {
    yes: "draw and diff write PNGs, and render films frames",
    no: "no rasterizer is provided, so draw and diff write no PNG and render fails; a config's rasterizer slot adds one"
  },
  assets: {
    yes: "pictures load by address",
    no: "only data URLs load, and other pictures draw as placeholders; a config's assets slot adds a store"
  },
  fonts: {
    yes: "faces beyond the default face, which text in their families is measured and embedded with",
    no: "the default face only, whose widths measure text in any family; a config's fonts slot adds faces"
  },
  ffmpeg: {
    yes: "on PATH, for render --to mp4, webm and mov",
    no: "not on PATH: render --to mp4, webm and mov need it; PNG frames and raw RGBA do not"
  }
}

/** A row of what the command says here: a name in a column of its own, then what it is. */
const row = (name: string, says: string): string => `${String.padEnd(name, 8)}${says}`

/** Each capability as a row: `yes` or `no` and what that means, or, for a rasterizer tried, `fails` and why. */
export const rows = (list: ReadonlyArray<Checked>): ReadonlyArray<string> =>
  Array.map(
    list,
    ({ id, active, fails }) =>
      row(id, fails !== undefined ? `fails: ${fails}` : active ? `yes: ${WORDS[id].yes}` : `no: ${WORDS[id].no}`)
  )

/**
 * `doctor`: the types served, the config read, and each capability, a rasterizer tried. Nothing it finds fails it; a
 * config file that does not load fails it before it runs, as it fails every subcommand.
 */
export const doctor = () =>
  Command.make(
    "doctor",
    {},
    Effect.fn("effect-diagram/Cli/doctor")(function*() {
      const served = Array.map(yield* Diagram.Types, (t) => Diagram.typeOf(t).name)
      const { file, slots } = yield* Loaded
      const config = Option.match(file, {
        onNone: () => "none: no --config, and no ./effect-diagram.config.ts",
        onSome: (f) => (slots.length === 0 ? `${f}, which fills no slot` : `${f}: ${Array.join(slots, ", ")}`)
      })
      yield* Console.log(Array.join([
        row("types", served.length === 0 ? "none served" : `${served.length} served: ${Array.join(served, ", ")}`),
        row("config", config),
        ...rows(yield* tried(yield* capabilities))
      ], "\n"))
    })
  ).pipe(
    Command.withDescription(
      "Says what the command can do here: the types it serves, the config file it read, and each optional " +
        "capability (PNG, pictures by address, faces beyond the default, ffmpeg), found or not."
    )
  )
