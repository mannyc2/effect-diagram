/**
 * The bin on Bun with its own files: it serves every built-in type (the library's registry, `effect-diagram/Types`),
 * and what it prints on stdout and stderr, and its exit code. Its host logs on stderr, and keeps the capability it
 * promises, a rasterizer (PAT-03), which `doctor` tries.
 */
import { afterAll, describe, expect, it } from "@effect/vitest"
import * as Cli from "effect-diagram/Cli"
import * as Types from "effect-diagram/Types"
import * as Cause from "effect/Cause"
import * as Command from "effect/cli/Command"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as PlatformError from "effect/PlatformError"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as TestConsole from "effect/testing/TestConsole"
import { spawnSync } from "node:child_process"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import * as Host from "../src/host.ts"

const BIN = new URL("../bin/effect-diagram.ts", import.meta.url).pathname
const bin = (...argv: ReadonlyArray<string>) => {
  const r = spawnSync("bun", ["--conditions=@effect-diagram/source", BIN, ...argv], { encoding: "utf8" })
  return { status: r.status, stdout: r.stdout, stderr: r.stderr }
}
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bin-"))
const at = (name: string, text?: string) => {
  const file = path.join(dir, name)
  if (text !== undefined) fs.writeFileSync(file, text)
  return file
}

describe("bin", () => {
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

  it("serves every built-in type, each once, and says on stderr what it can do here", () => {
    const listed = bin("types")
    const served = listed.stdout.trim().split("\n").map((line) => line.slice(0, line.indexOf(":")))
    expect(served).toEqual(Types.all.map((codec) => codec.diagram.name))
    expect(new Set(served).size).toBe(33)
    // ffmpeg is wherever PATH has it, or nowhere.
    expect(listed.stderr).toMatch(
      /^\npng {5}yes: [^\n]+\nassets {2}no: [^\n]+\nfonts {3}no: [^\n]+\nffmpeg {2}(yes|no): [^\n]+\n$/
    )
  })

  it("doctor says the types, the config and each capability, a PNG drawn, and exits 0", () => {
    const told = spawnSync("bun", ["--conditions=@effect-diagram/source", BIN, "doctor"], {
      cwd: dir,
      encoding: "utf8"
    })
    const lines = told.stdout.trimEnd().split("\n")
    expect([told.status, told.stderr, lines.map((line) => line.slice(0, 8).trim())]).toEqual([0, "", [
      "types",
      "config",
      "png",
      "assets",
      "fonts",
      "ffmpeg"
    ]])
    expect(lines.slice(0, 3)).toEqual([
      `types   33 served: ${Types.all.map((codec) => codec.diagram.name).join(", ")}`,
      "config  none: no --config, and no ./effect-diagram.config.ts",
      "png     yes: draw and diff write PNGs, and render films frames"
    ])
  }, 30_000)

  it("an answer longer than a pipe holds (64 KiB) reaches stdout whole", () => {
    const answer = bin("guide", "--type", "gantt")
    expect(answer.stdout.length).toBeGreaterThan(65_536)
    expect([answer.status, JSON.parse(answer.stdout).type, answer.stderr]).toEqual([0, "gantt", ""])
  }, 30_000)

  it("a failure is one line on stderr and exit 1, never a stack; problems are the answer on stdout", () => {
    const missing = at("missing.mmd")
    expect(bin("check", missing)).toEqual({
      status: 1,
      stdout: "",
      stderr: `effect-diagram: cannot read ${missing}: no such file or folder\n`
    })
    const bare = at("dangling.json", JSON.stringify({ nodes: [{ id: "a" }], edges: [{ from: "a", to: "zz" }] }))
    const failed = bin("check", bare, "--type", "flowchart")
    expect([failed.status, JSON.parse(failed.stdout).ok]).toEqual([1, false])
    expect(failed.stderr).toMatch(new RegExp(`^effect-diagram: ${bare}: 1 error, the first dangling-ref at [^\n]+\n$`))
    expect(bin("check")).toEqual({
      status: 1,
      stdout: "",
      stderr: "effect-diagram: Missing required argument: diagram (see effect-diagram check --help)\n"
    })
    // `--devtools` after `--` is a positional argument, not stripped as a devtools flag.
    const afterSep = bin("check", "--", "--devtools")
    expect(afterSep.status).toBe(1)
    expect(afterSep.stderr).toContain("cannot read --devtools")
    // Removed `when.state` selector field is refused by `--look`.
    const sample = at("ok.mmd", "flowchart LR\n  a --> b\n")
    const badLook = bin(
      "draw",
      sample,
      "--look",
      JSON.stringify({ rules: [{ when: { state: "focus" }, set: { fill: "danger" } }] })
    )
    expect(badLook.status).toBe(1)
    expect(badLook.stderr).toContain("state")
  }, 30_000)
})

/** What an effect prints with a fresh console: the lines on stdout, and the lines on stderr. */
const lines = <A, E, R>(self: Effect.Effect<A, E, R>) =>
  Effect.gen(function*() {
    yield* Effect.exit(self)
    return [yield* TestConsole.logLines, yield* TestConsole.errorLines] as const
  }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))

describe("host", () => {
  it.effect("logs on stderr, never on stdout, where answers and the MCP stream go", () =>
    Effect.gen(function*() {
      // Without the host, Effect's logger writes on stdout.
      const [stdout] = yield* lines(Effect.logWarning("a warning"))
      expect(stdout.join(" ")).toContain("a warning")
      const [none, stderr] = yield* lines(Effect.logWarning("a warning")).pipe(Effect.provide(Host.layer))
      expect(none).toEqual([])
      expect(stderr.join(" ")).toContain("a warning")
    }))

  it.effect("logs what runMain would report, a defect, and never a failure the command said already", () =>
    Effect.gen(function*() {
      const missing = at("gone.mmd")
      const failed = Command.runWith(Cli.command, { version: "0" })(["check", missing])
      expect(yield* lines(Effect.tapCause(failed, Host.logUnreported))).toEqual([[], [
        `effect-diagram: cannot read ${missing}: no such file or folder`
      ]])
      const [, logged] = yield* lines(Host.logUnreported(Cause.die(new Error("a bug"))))
      expect(logged.join(" ")).toContain("a bug")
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
})
