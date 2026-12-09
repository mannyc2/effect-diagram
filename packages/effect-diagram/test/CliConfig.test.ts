/**
 * Cli's config file: a record of slots, each one layer, built in turn with the host's services and the slots before
 * it, and checked against what the slot promises. A registry slot never takes a name the host serves unless the
 * config's `override` names it. The import is the host's (`Cli.ConfigImport`): here a fake that serves each file's
 * module by its URL, as Bun would import it.
 */
import { expect, layer } from "@effect/vitest"
import type * as Cli from "effect-diagram/Cli"
import * as Diagram from "effect-diagram/Diagram"
import * as Layout from "effect-diagram/Layout"
import * as Png from "effect-diagram/Png"
import { mermaid as quadrant } from "effect-diagram/types/quadrant/mermaid"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { environment, modules, run } from "./cliHost.ts"
import { host } from "./host.ts"
import * as Toy from "./toy.ts"

// The real path: the default config is found from the folder the command runs in, which a chdir names by it.
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cli-config-")))
const imports = modules()

/** A config file: on disk, for `--config` to find, and its module, for the import. */
const config = (name: string, mod: () => Promise<unknown>) => {
  const file = path.join(dir, name)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  return imports.add(file, mod)
}
const exporting = (value: unknown) => () => Promise.resolve({ default: value })

/** The names of the types `types` lists. */
const names = (printed: string) => printed.split("\n").map((line) => line.slice(0, line.indexOf(":")))

/** What a slot that fails to build fails with. */
// @effect-diagnostics-next-line schemaClassMissingBrand:off -- tagged error class discriminated by _tag
class Offline extends Schema.TaggedError<Offline>()("Offline", { message: Schema.String }) {}

/** An engine never run: only its name matters here. */
const engine = (name: string): Layout.EffectEngine => ({ name, honors: [], effect: () => Effect.die("never run") })

layer(Layer.merge(host, environment(imports.importer)))("Cli config", (it) => {
  it.effect("a types slot serves its types with the host's; with no --config, ./effect-diagram.config.ts is read", () =>
    Effect.gen(function*() {
      const file = config("quadrant.ts", exporting({ types: Diagram.register([quadrant]) } satisfies Cli.Config))
      expect(names((yield* run("types")).printed)).toEqual(["flowchart", "pie"])
      const served = yield* run("--config", file, "types")
      // On stderr, only what the command can do here.
      expect([served.exit._tag, names(served.printed), served.said]).toEqual([
        "Success",
        ["flowchart", "pie", "quadrantChart"],
        [expect.stringMatching(/^\npng {5}yes: /)]
      ])
      // The shared flag goes after the subcommand too.
      expect(names((yield* run("types", "--config", file)).printed)).toEqual(["flowchart", "pie", "quadrantChart"])
      const home = path.join(dir, "home")
      config("home/effect-diagram.config.ts", exporting({ types: Diagram.register([quadrant]) }))
      const cwd = process.cwd()
      process.chdir(home)
      try {
        expect(names((yield* run("types")).printed)).toEqual(["flowchart", "pie", "quadrantChart"])
      } finally {
        process.chdir(cwd)
      }
    }))

  it.effect("each slot is built with the slots before it, and what it builds shadows the host's", () =>
    Effect.gen(function*() {
      const none = Png.Rasterizer.of({ rasterize: () => Effect.fail(new Png.PngError({ reason: "the config's" })) })
      // The types slot comes after the rasterizer slot: it sees the config's rasterizer, not the host's.
      const types = Layer.unwrap(Effect.gen(function*() {
        return (yield* Png.Rasterizer) === none ? Diagram.register([quadrant]) : Layer.empty
      }))
      const file = config("ordered.ts", exporting({ rasterizer: Layer.succeed(Png.Rasterizer, none), types }))
      expect(names((yield* run("--config", file, "types")).printed)).toEqual(["flowchart", "pie", "quadrantChart"])
      const flow = path.join(dir, "flow.txt")
      fs.writeFileSync(flow, "flowchart\na\nb\na -> b\n")
      const drawn = yield* run("--config", file, "draw", flow, "--png", path.join(dir, "flow.png"))
      expect(drawn.exit._tag).toBe("Failure")
      expect(JSON.parse(drawn.printed).problems).toEqual([expect.objectContaining({ message: "no PNG: the config's" })])
    }))

  it.effect("a slot that holds nothing breaks its promise: a registry slot as much as a service slot", () =>
    Effect.gen(function*() {
      // A registry reads as its default when nothing stored it: the check tells them apart.
      const types = config("empty-types.ts", exporting({ types: Layer.empty }))
      expect((yield* run("--config", types, "types")).said).toEqual([
        `effect-diagram: ${types}: the types slot provides no effect-diagram/Diagram/Types`
      ])
      const rasterizer = config("empty-rasterizer.ts", exporting({ rasterizer: Layer.empty }))
      const failed = yield* run("--config", rasterizer, "types")
      expect([failed.exit._tag, failed.printed, failed.said]).toEqual(["Failure", "", [
        `effect-diagram: ${rasterizer}: the rasterizer slot provides no effect-diagram/Png/Rasterizer`
      ]])
    }))

  it.effect("a module that throws did not load; a default export that is no record of layers is no config", () =>
    Effect.gen(function*() {
      const throws = config("throws.ts", () => Promise.reject(new Error("Unexpected token")))
      expect((yield* run("--config", throws, "types")).said).toEqual([
        `effect-diagram: ${throws}: cannot import it: Unexpected token`
      ])
      const said = (value: unknown) =>
        Effect.map(run("--config", config("not.ts", exporting(value)), "types"), (r) => r.said)
      const file = path.join(dir, "not.ts")
      expect(yield* said(3)).toEqual([
        `effect-diagram: ${file}: not a config: its default export is no record of slots (fonts, assets, rasterizer, engines, types)`
      ])
      expect(yield* said(Diagram.register([quadrant]))).toEqual([
        `effect-diagram: ${file}: not a config: its default export is one Layer; export a record of slots (fonts, assets, rasterizer, engines, types), each one layer`
      ])
      expect(yield* said({ looks: Layer.empty })).toEqual([
        `effect-diagram: ${file}: not a config: looks: no such slot; the slots are fonts, assets, rasterizer, engines, types, and override`
      ])
      // Schema's message, on one line.
      expect(yield* said({ types: [quadrant] })).toEqual([
        `effect-diagram: ${file}: not a config: Expected a Layer; at ["types"]`
      ])
    }))

  it.effect("a slot that fails to build says so, naming the slot; a defect in it too", () =>
    Effect.gen(function*() {
      const fails = config(
        "fails.ts",
        exporting({ types: Layer.effectDiscard(Effect.fail(new Offline({ message: "the registry is offline" }))) })
      )
      expect((yield* run("--config", fails, "types")).said).toEqual([
        `effect-diagram: ${fails}: the types slot failed: the registry is offline`
      ])
      const dies = config("dies.ts", exporting({ assets: Layer.effectDiscard(Effect.die(new Error("a bug"))) }))
      expect((yield* run("--config", dies, "types")).said).toEqual([
        `effect-diagram: ${dies}: the assets slot failed: a bug`
      ])
    }))

  it.effect("a registry slot takes no name the host serves, unless override names it", () =>
    Effect.gen(function*() {
      const mine = Diagram.make(Toy.Model, { ...Toy.options, name: "flowchart" })
      const clash = config("clash.ts", exporting({ types: Diagram.register([mine]) }))
      const refused = yield* run("--config", clash, "types")
      expect([refused.exit._tag, refused.said]).toEqual(["Failure", [
        `effect-diagram: ${clash}: the types slot registers flowchart, which the host already serves; to replace it, add override: { types: ["flowchart"] }`
      ]])
      // The very same type served again is no clash.
      const again = config("again.ts", exporting({ types: Diagram.register([quadrant]) }))
      expect((yield* run("--config", again, "types")).exit._tag).toBe("Success")
      for (const override of [{ types: ["flowchart"] }, { types: true }, true] as const) {
        const file = config(
          "override.ts",
          exporting({ types: Diagram.register([mine]), override } satisfies Cli.Config)
        )
        // The host's flowchart gives way to the config's.
        const served = yield* run("--config", file, "types")
        expect([served.exit._tag, names(served.printed)]).toEqual(["Success", ["pie", "flowchart"]])
        expect(served.printed).toContain(`flowchart: ${Toy.options.guide.use}`)
      }
      // An engine of a name a served type ships, or the host offers, clashes the same way.
      const engines = config("engines.ts", exporting({ engines: Layout.register([engine("layered"), engine("mine")]) }))
      expect((yield* run("--config", engines, "types")).said).toEqual([
        `effect-diagram: ${engines}: the engines slot registers layered, which the host already serves; to replace it, add override: { engines: ["layered"] }`
      ])
      const own = config("own-engine.ts", exporting({ engines: Layout.register([engine("mine")]) }))
      expect((yield* run("--config", own, "types")).exit._tag).toBe("Success")
    }))
})
