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
import * as Path from "effect/Path"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import {
  BuildFailed,
  Clash,
  type CliRequirements,
  type Config,
  ConfigFileError,
  ConfigImport,
  Loaded,
  Missing,
  NotAConfig,
  NotLoaded,
  type Registry,
  type Slot,
  type SlotLayer,
  slots
} from "./cliTypes.ts"

/** The file read when `--config` names none, from the folder the command runs in. */
const DEFAULT = "effect-diagram.config.ts"

/** What a slot promises: the key of its service, and whether a built context holds it. */
interface Promised {
  readonly service: string
  readonly holds: (built: Context.Context<never>) => boolean
}
const service = <I, S>(key: Context.Key<I, S>): Promised => ({
  service: key.key,
  holds: (built) => Option.isSome(Context.getOption(built, key))
})
const registry = <I, S>(key: Context.Key<I, S>): Promised => ({
  service: key.key,
  holds: (built) => Context.getOrUndefined(built, key) !== undefined
})
const PROMISES: Readonly<Record<Slot, Promised>> = {
  fonts: /*#__PURE__*/ service(Text.Fonts),
  assets: /*#__PURE__*/ service(Assets.Assets),
  rasterizer: /*#__PURE__*/ service(Png.Rasterizer),
  engines: /*#__PURE__*/ registry(Layout.Engines),
  types: /*#__PURE__*/ registry(Diagram.Types)
}

const SlotSchema = /*#__PURE__*/ Schema.declare((u: unknown): u is SlotLayer => Layer.isLayer(u), {
  expected: "a Layer"
})
const Names = /*#__PURE__*/ Schema.Union([
  /*#__PURE__*/ Schema.Literal(true),
  /*#__PURE__*/ Schema.Array(Schema.String)
])
const ConfigSchema = /*#__PURE__*/ Schema.Struct({
  fonts: /*#__PURE__*/ Schema.optional(SlotSchema),
  assets: /*#__PURE__*/ Schema.optional(SlotSchema),
  rasterizer: /*#__PURE__*/ Schema.optional(SlotSchema),
  engines: /*#__PURE__*/ Schema.optional(SlotSchema),
  types: /*#__PURE__*/ Schema.optional(SlotSchema),
  override: /*#__PURE__*/ Schema.optional(
    /*#__PURE__*/ Schema.Union([
      /*#__PURE__*/ Schema.Literal(true),
      /*#__PURE__*/ Schema.Struct({
        types: /*#__PURE__*/ Schema.optional(Names),
        engines: /*#__PURE__*/ Schema.optional(Names)
      })
    ])
  )
})
const decodeConfig = /*#__PURE__*/ Schema.decodeEffect(ConfigSchema)

/** The config module's default export, checked: a record of known slots, each a layer. */
const configOf = (file: string, mod: unknown): Effect.Effect<Config, ConfigFileError> => {
  const fail = (message: string) => Effect.fail(new ConfigFileError({ file, reason: new NotAConfig({ message }) }))
  if (!Predicate.hasProperty(mod, "default")) return fail("it has no default export")
  const d = mod.default
  if (Layer.isLayer(d)) {
    return fail(
      `its default export is one Layer; export a record of slots (${Array.join(slots, ", ")}), each one layer`
    )
  }
  if (!Predicate.isObject(d)) return fail(`its default export is no record of slots (${Array.join(slots, ", ")})`)
  const unknown = Array.filter(Record.keys(d), (k) => k !== "override" && !Array.some(slots, (s) => s === k))
  if (unknown.length > 0) {
    return fail(`${Array.join(unknown, ", ")}: no such slot; the slots are ${Array.join(slots, ", ")}, and override`)
  }
  return Effect.mapError(
    decodeConfig(d),
    (e) => new ConfigFileError({ file, reason: new NotAConfig({ message: e.message }) })
  )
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
    const fail = (reason: BuildFailed | Missing | Clash) => new ConfigFileError({ file, reason })
    const client = Option.getOrElse(yield* Effect.serviceOption(HttpClient.HttpClient), () => noClient)
    // @effect-diagnostics-next-line anyUnknownInErrorContext:off -- a user's slot fails with anything: caught whole below
    const built = yield* Layer.build(layer).pipe(
      Effect.provideContext(ctx),
      Effect.provideService(HttpClient.HttpClient, client),
      // Never `orDie` a user's config: a defect in it is said as the slot's failure too.
      Effect.catchCause((cause) =>
        Cause.hasInterruptsOnly(cause)
          ? Effect.interrupt
          : Effect.fail(fail(new BuildFailed({ slot, cause: Cause.squash(cause) })))
      )
    )
    const promise = PROMISES[slot]
    if (!promise.holds(built)) return yield* fail(new Missing({ slot, service: promise.service }))
    if (slot === "types" || slot === "engines") {
      const seen = Context.merge(yield* Effect.context<never>(), ctx)
      const names = Array.filter(clashes(slot, seen, built), (name) => !allowed(config.override, slot, name))
      if (names.length > 0) return yield* fail(new Clash({ slot, names }))
    }
    return Context.merge(ctx, slot === "fonts" ? yield* measured(built) : built)
  }
)

/** A config file's slots as one layer, built in order and checked, with `Loaded` saying which it fills. */
const load = /*#__PURE__*/ Effect.fnUntraced(function*(file: string) {
  const path = yield* Path.Path
  const importer = yield* ConfigImport
  const notLoaded = (cause: unknown) => new ConfigFileError({ file, reason: new NotLoaded({ cause }) })
  const url = yield* Effect.mapError(path.toFileUrl(path.resolve(file)), notLoaded)
  const mod = yield* Effect.tryPromise({ try: () => importer(url.href), catch: notLoaded })
  const config = yield* configOf(file, mod)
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
export const layer = (given: Option.Option<string>): Layer.Layer<Loaded, ConfigFileError, CliRequirements> =>
  Layer.unwrap(Effect.gen(function*() {
    const kept = yield* Effect.serviceOption(Loaded)
    if (Option.isSome(kept)) return Layer.succeed(Loaded, kept.value)
    if (Option.isSome(given)) return yield* load(given.value)
    const fs = yield* FileSystem.FileSystem
    const there = yield* Effect.mapError(
      fs.exists(DEFAULT),
      (cause) => new ConfigFileError({ file: DEFAULT, reason: new NotLoaded({ cause }) })
    )
    return there ? yield* load(DEFAULT) : Layer.succeed(Loaded, Loaded.of({ file: Option.none(), slots: [] }))
  }))
