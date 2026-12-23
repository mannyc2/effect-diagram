/**
 * The config file (PAT-02): the file `--config` names, else `./effect-diagram.config.ts` when there is one. Its default
 * export is a record of slots, each one layer (`Config`). Each slot is built in turn with the host's services and the
 * slots before it, then checked against what it promises: a service slot must hold its service, and a registry slot
 * its registry (a `Context.Reference` reads as its default when nothing stored it, so only `getOrUndefined` tells). A
 * registry slot may not take a name the host already serves unless `override` names it. What the slots built shadows
 * the host's services, a registry merged over the host's own (PAT-14), beside `Loaded`: the file read and its slots.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Assets from "@effect-diagram/render/Assets"
import * as Png from "@effect-diagram/render/Png"
import * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import { pipe } from "effect/Function"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientError from "effect/http/HttpClientError"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import {
  type CliFailure,
  type CliRequirements,
  type Config,
  ConfigSchema,
  failure,
  importFile,
  Loaded,
  messageOf,
  notImported,
  type Registry,
  type Slot,
  slots
} from "./cliTypes.ts"

/** The file read when `--config` names none, from the folder the command runs in. */
const DEFAULT = "effect-diagram.config.ts"

/** What a slot promises to hold: a service, or a registry (a Reference, read as stored and never as its default). */
const promised = <I, S>(key: Context.Key<I, S>) => ({
  service: key.key,
  holds: (built: Context.Context<never>): boolean => Context.getOrUndefined(built, key) !== undefined
})
const PROMISES = {
  fonts: /*#__PURE__*/ promised(Text.Fonts),
  assets: /*#__PURE__*/ promised(Assets.Assets),
  rasterizer: /*#__PURE__*/ promised(Png.Rasterizer),
  engines: /*#__PURE__*/ promised(Layout.Engines),
  types: /*#__PURE__*/ promised(Diagram.Types)
}

const decodeConfig = /*#__PURE__*/ Schema.decodeEffect(ConfigSchema)

/** The config module's default export, checked: a record of known slots, each a layer. */
const configOf = (file: string, mod: unknown): Effect.Effect<Config, CliFailure> => {
  const why = (message: string) => failure("not-a-config", `${file}: not a config: ${message}`)
  if (!Predicate.hasProperty(mod, "default")) return Effect.fail(why("it has no default export"))
  const d = mod.default
  const known = Array.join(slots, ", ")
  if (Layer.isLayer(d)) {
    return Effect.fail(why(`its default export is one Layer; export a record of slots (${known}), each one layer`))
  }
  if (!Predicate.isObject(d)) return Effect.fail(why(`its default export is no record of slots (${known})`))
  const unknown = Array.difference<string>(Record.keys(d), Record.keys(ConfigSchema.fields))
  if (unknown.length > 0) {
    return Effect.fail(why(`${Array.join(unknown, ", ")}: no such slot; the slots are ${known}, and override`))
  }
  return Effect.mapError(decodeConfig(d), (e) => why(e.message))
}

/** Whether the config's `override` lets a registry slot replace `name`. */
const allowed = (override: Config["override"], slot: Registry, name: string): boolean => {
  if (override === true) return true
  const names = override?.[slot]
  return names === true || (names !== undefined && names.includes(name))
}

/**
 * The names a registry slot registers that the host already serves: in the types, a type of a built-in's name; in the
 * engines, one the host's registry offers or a served type ships. A name the host serves the very same thing under is
 * no clash.
 */
const clashes = (slot: Slot, seen: Context.Context<never>, built: Context.Context<never>): ReadonlyArray<string> => {
  const served = Context.getOrUndefined(seen, Diagram.Types) ?? []
  if (slot === "types") {
    const host = new Set(served)
    const names = new Set(Array.map(served, (t) => Diagram.typeOf(t).name))
    return pipe(
      Context.getOrUndefined(built, Diagram.Types) ?? [],
      Array.filter((t) => !host.has(t) && names.has(Diagram.typeOf(t).name)),
      Array.map((t) => Diagram.typeOf(t).name)
    )
  }
  if (slot !== "engines") return []
  const outer = Context.getOrUndefined(seen, Layout.Engines)?.engines ?? {}
  const names = new Set([
    ...Record.keys(outer),
    ...Array.flatMap(served, (t) => Array.map(Diagram.typeOf(t).engines, (e) => e.name))
  ])
  const inner = Context.getOrUndefined(built, Layout.Engines)?.engines ?? {}
  return Array.filter(Record.keys(inner), (name) => inner[name] !== outer[name] && names.has(name))
}

/** A fonts slot measures too: unless it brings its own `TextMetrics`, the tables are read from its fonts. */
const measured = (built: Context.Context<never>) =>
  Option.isSome(Context.getOption(built, Text.TextMetrics))
    ? Effect.succeed(built)
    : Effect.map(
      Effect.provideContext(Layer.build(Text.layerTables), built),
      (metrics): Context.Context<never> => Context.merge(built, metrics)
    )

/**
 * The client a slot fetches over when its host serves none: each request fails, unsent, saying so. A slot that takes
 * a client still builds (it cannot be told from one that takes none), and what it fetches is refused.
 */
const noClient: HttpClient.HttpClient = /*#__PURE__*/ HttpClient.make((request) =>
  Effect.fail(
    new HttpClientError.HttpClientError({
      reason: new HttpClientError.InvalidUrlError({ request, description: "the command's host serves no HttpClient" })
    })
  )
)

/** Builds one slot with the slots before it (`ctx`) provided, checks its promise and its names, and adds it. */
const buildSlot = /*#__PURE__*/ Effect.fnUntraced(
  function*(file: string, config: Config, ctx: Context.Context<never>, slot: Slot) {
    const layer = config[slot]
    if (layer === undefined) return ctx
    const fail = (code: CliFailure["code"], why: string, cause?: unknown) =>
      failure(code, `${file}: the ${slot} slot ${why}`, cause)
    const client = Option.getOrElse(yield* Effect.serviceOption(HttpClient.HttpClient), () => noClient)
    // @effect-diagnostics-next-line anyUnknownInErrorContext:off -- a user's slot fails with anything: caught whole below
    const built = yield* Layer.build(layer).pipe(
      Effect.provideContext(ctx),
      Effect.provideService(HttpClient.HttpClient, client),
      // Never `orDie` a user's config: a defect in it is said as the slot's failure too.
      Effect.catchCause((cause) =>
        Cause.hasInterruptsOnly(cause)
          ? Effect.interrupt
          : Effect.fail(fail("build-failed", `failed: ${messageOf(Cause.squash(cause))}`, Cause.squash(cause)))
      )
    )
    const promise = PROMISES[slot]
    if (!promise.holds(built)) return yield* fail("missing", `provides no ${promise.service}`)
    if (slot === "types" || slot === "engines") {
      const seen = Context.merge(yield* Effect.context<never>(), ctx)
      const names = Array.filter(clashes(slot, seen, built), (name) => !allowed(config.override, slot, name))
      if (names.length > 0) {
        const quoted = Array.join(Array.map(names, (n) => `"${n}"`), ", ")
        return yield* fail(
          "clash",
          `registers ${Array.join(names, ", ")}, which the host already serves; to replace ` +
            `${names.length === 1 ? "it" : "them"}, add override: { ${slot}: [${quoted}] }`
        )
      }
    }
    return Context.merge(ctx, slot === "fonts" ? yield* measured(built) : built)
  }
)

/** A config file's slots as one layer, built in order and checked, with `Loaded` saying which it fills. */
const load = /*#__PURE__*/ Effect.fnUntraced(function*(file: string) {
  const config = yield* configOf(file, yield* importFile(file, "not-loaded"))
  const filled = Array.filter(slots, (slot) => config[slot] !== undefined)
  return Layer.merge(
    Layer.effectContext(
      Effect.reduce(
        slots,
        () => Context.empty(),
        (ctx: Context.Context<never>, slot) => buildSlot(file, config, ctx, slot)
      )
    ),
    Layer.succeed(Loaded, Loaded.of({ file: Option.some(file), slots: filled }))
  )
})

/**
 * The config's layer: the file `--config` names, else `./effect-diagram.config.ts` when it exists, else nothing. What
 * it builds is provided over the host's services, to every subcommand, with `Loaded`. A `Loaded` in context already is
 * a config its host keeps built (the bin's `--watch`): it stands, and nothing is loaded again.
 */
export const layer = (given: Option.Option<string>): Layer.Layer<Loaded, CliFailure, CliRequirements> =>
  Layer.unwrap(Effect.gen(function*() {
    const kept = yield* Effect.serviceOption(Loaded)
    if (Option.isSome(kept)) return Layer.succeed(Loaded, kept.value)
    if (Option.isSome(given)) return yield* load(given.value)
    const fs = yield* FileSystem.FileSystem
    const there = yield* Effect.mapError(fs.exists(DEFAULT), notImported(DEFAULT, "not-loaded"))
    return there ? yield* load(DEFAULT) : Layer.succeed(Loaded, Loaded.of({ file: Option.none(), slots: [] }))
  }))
