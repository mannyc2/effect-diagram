/**
 * `draw`'s pictures kept from one run of the bin to the next, in the folder `--cache-dir` names, else the one
 * `ED_CACHE_DIR` does (read through `effect/Config`). With neither, and under `--no-cache`, nothing is read and nothing
 * written. The command hands each request over with its drawing not yet run (`RenderCache`), and a request answered
 * before is answered from the folder with nothing drawn.
 *
 * An entry is one file of the folder (`KeyValueStore.layerFileSystem`), holding a whole answer: the picture, and the
 * problems and words said with it. It is named by a digest of all the picture is drawn from (`keyOf`). The digest is
 * short (`Digest`: two texts can share one), so the entry holds the key itself, and answers only the same key. It opens
 * with a digest of what follows: an entry cut short, half written by another run or changed since is a miss, drawn
 * again and written over. No failure of the folder fails a draw: one that cannot be written is a warning on stderr.
 *
 * The layout engine a diagram names, the pictures' addresses in it, its look, widths and scheme are all in its request,
 * and so in its key. What a host gives a drawing beside the request (a solver such as ELK, engines, pictures, faces, a
 * rasterizer of its own) has no content to name it by: under any of it nothing is read or written (`unnamed`), as the
 * command already has it for a config file that fills a slot.
 *
 * Entries are never removed: the folder may be deleted at any time.
 */
import * as Agent from "@effect-diagram/agent/Agent"
import * as Digest from "@effect-diagram/doc/Digest"
import * as Observe from "@effect-diagram/doc/Observe"
import * as Assets from "@effect-diagram/render/Assets"
import * as Png from "@effect-diagram/render/Png"
import * as Text from "@effect-diagram/text/Text"
import * as Config from "effect/Config"
import * as Context from "effect/Context"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Url from "effect/http/Url"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as KeyValueStore from "effect/persistence/KeyValueStore"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"

/** The form of a key and an entry: raised when either changes, so no entry of another form is read. */
const SCHEMA_VERSION = 1

/** What to draw, and the folder `--cache-dir` names, when it names one. */
interface CacheRequest {
  readonly params: Agent.DrawParams
  readonly dir: Option.Option<string>
}

/**
 * The command's `RenderCache`, by its key: `@effect-diagram/cli` asks its host for it (`internal/cli/renderCache.ts`)
 * and exports nothing for it.
 */
export class RenderCache extends /*#__PURE__*/ Context.Service<RenderCache, {
  readonly draw: <R>(
    request: CacheRequest,
    drawn: Effect.Effect<Agent.DrawResult, never, R>
  ) => Effect.Effect<Agent.DrawResult, never, R>
}>()("effect-diagram/Cli/RenderCache") {}

/** The layout solver a host gives a drawing (`effect-diagram/Solver`), by its key: whether there is one is all asked. */
class Solver extends /*#__PURE__*/ Context.Service<Solver, object>()("~effect-diagram/layout/Solver") {}

/** The layout engines a host offers by name (`Layout.Engines`), by its key: whether there are any is all asked. */
class Engines extends /*#__PURE__*/ Context.Reference<{ readonly engines: Record.ReadonlyRecord<string, unknown> }>(
  "effect-diagram/Layout/Engines",
  { defaultValue: () => ({ engines: {} }) }
) {}

/**
 * Whether a picture in `format` is drawn from something the host gives that its key cannot name: a solver, an engine,
 * pictures by address, faces other than the built-in ones, or, for a PNG, a rasterizer that names no engine.
 */
const unnamed = (format: string): Effect.Effect<boolean> =>
  Effect.map(
    Effect.context<never>(),
    (context) =>
      Option.isSome(Context.getOption(context, Solver)) ||
      Option.isSome(Context.getOption(context, Assets.Assets)) ||
      !Record.isEmptyReadonlyRecord(Context.get(context, Engines).engines) ||
      Option.exists(Context.getOption(context, Text.Fonts), (fonts) => fonts !== Text.fontsBuiltin) ||
      (format !== "svg" && Option.exists(Context.getOption(context, Png.Rasterizer), (r) => r.engine === undefined))
  )

/** The folder `ED_CACHE_DIR` names; none when it is unset or blank. */
export const cacheDir: Config.Config<Option.Option<string>> = /*#__PURE__*/ Config.map(
  /*#__PURE__*/ Config.option(/*#__PURE__*/ Config.String("ED_CACHE_DIR")),
  /*#__PURE__*/ Option.filter(String.hasNonWhitespace)
)

const Key = /*#__PURE__*/ Schema.fromJsonString(/*#__PURE__*/ Schema.Struct({
  schemaVersion: Schema.Int,
  packageVersion: Schema.String,
  engine: Schema.String,
  params: /*#__PURE__*/ Schema.toCodecJson(Agent.DrawParams)
}))
const encodeKey = /*#__PURE__*/ Schema.encodeEffect(Key)
const Entry = /*#__PURE__*/ Schema.fromJsonString(
  /*#__PURE__*/ Schema.Struct({ key: Schema.String, answer: /*#__PURE__*/ Schema.toCodecJson(Agent.DrawResult) })
)
const encodeEntry = /*#__PURE__*/ Schema.encodeEffect(Entry)
const decodeEntry = /*#__PURE__*/ Schema.decodeEffect(Entry)
const decodeManifest = /*#__PURE__*/ Schema.decodeEffect(
  /*#__PURE__*/ Schema.fromJsonString(/*#__PURE__*/ Schema.Struct({ version: Schema.String }))
)

const { $is: resultIs } = /*#__PURE__*/ Data.taggedEnum<Agent.DrawResult>()
/** Whether a draw answered with an SVG. */
const isSvg = /*#__PURE__*/ resultIs("Svg")
/** Whether a draw answered with a PNG. */
const isPng = /*#__PURE__*/ resultIs("Png")

/** An entry's name in the folder: letters and digits alone, whatever the key holds. */
const nameOf = (key: string): string => `draw${Digest.ofLong(key)}${Digest.of(key)}`

/** An entry's text: a digest of `body`, a line break, and `body`. */
const seal = (body: string): string => `${Digest.ofLong(body)}\n${body}`

/** The body of an entry's text, when it is the one written: none when the digest it opens with is not the body's. */
const unseal = (text: string): Option.Option<string> =>
  Option.flatMap(String.indexOf(text, "\n"), (end) => {
    const body = String.slice(text, end + 1)
    return Option.liftPredicate(body, () => Digest.ofLong(body) === String.slice(text, 0, end))
  })

const make = /*#__PURE__*/ Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const preset = yield* cacheDir

  /** The version a package's manifest gives. The packages are released together, at the command's own. */
  const versionIn = (manifest: string) =>
    Effect.map(Effect.flatMap(fs.readFileString(manifest), decodeManifest), (m) => m.version)
  // Read once, by the first picture a cache is asked for.
  const ownVersion = yield* Effect.cached(versionIn(path.join(import.meta.dirname, "../package.json")))
  // resvg is an optional peer, upgraded on its own, and draws a PNG's pixels. One not found here drew none.
  const resvgVersion = yield* Effect.cached(
    Effect.try({
      try: () => Url.fromString(import.meta.resolve("@resvg/resvg-wasm/package.json")),
      catch: () => "not installed"
    }).pipe(
      Effect.flatMap(Effect.fromResult),
      Effect.flatMap(path.fromFileUrl),
      Effect.flatMap(versionIn),
      Effect.orElseSucceed(() => "unknown")
    )
  )

  /** What draws the pixels of a PNG; an SVG is the command's own. */
  const engineOf = (format: string) =>
    format === "svg" ? Effect.succeed("svg") : Effect.gen(function*() {
      const rasterizer = yield* Effect.serviceOption(Png.Rasterizer)
      const name = Option.match(rasterizer, { onNone: () => "none", onSome: (r) => r.engine })
      return `${name}@${yield* resvgVersion}`
    })

  /** All a picture is drawn from: the diagram as read, with its type, every option, and the versions that draw it. */
  const keyOf = Effect.fnUntraced(function*(params: Agent.DrawParams) {
    const format = params.as ?? "png"
    return yield* encodeKey({
      schemaVersion: SCHEMA_VERSION,
      packageVersion: yield* ownVersion,
      engine: yield* engineOf(format),
      params: { ...params, as: format }
    })
  })

  /** The store over `dir`, which is made when it is not there. It holds nothing open, so its scope ends at once. */
  const storeIn = (dir: string) =>
    Effect.scoped(Effect.map(
      Layer.build(KeyValueStore.layerFileSystem(dir)),
      (built) => Context.get(built, KeyValueStore.KeyValueStore)
    )).pipe(Effect.provideService(FileSystem.FileSystem, fs), Effect.provideService(Path.Path, path))

  /** The answer kept under `key`; none when there is no entry, or one that cannot be read or is another key's. */
  const kept = (store: KeyValueStore.KeyValueStore, key: string) =>
    Effect.gen(function*() {
      const body = Option.flatMap(Option.fromUndefinedOr(yield* store.get(nameOf(key))), unseal)
      if (Option.isNone(body)) return Option.none<Agent.DrawResult>()
      const entry = yield* decodeEntry(body.value)
      return Option.liftPredicate(entry.answer, () => entry.key === key)
    }).pipe(Effect.orElseSucceed(() => Option.none<Agent.DrawResult>()))

  const told = (op: "hit" | "miss" | "store", key: string) =>
    Observe.emit({ _tag: "CacheOp", cache: "cli/draw", op, key: nameOf(key) })

  return RenderCache.of({
    draw: Effect.fnUntraced(function*<R>(
      request: CacheRequest,
      drawn: Effect.Effect<Agent.DrawResult, never, R>
    ) {
      const dir = Option.orElse(request.dir, () => preset)
      if (Option.isNone(dir) || (yield* unnamed(request.params.as ?? "png"))) return yield* drawn
      const opened = yield* Effect.all([keyOf(request.params), storeIn(dir.value)], { concurrency: 1 }).pipe(
        Effect.tapError((e) => Effect.logWarning(`pictures are not kept in ${dir.value}: ${e.message}`)),
        Effect.option
      )
      if (Option.isNone(opened)) return yield* drawn
      const [key, store] = opened.value
      const found = yield* kept(store, key)
      yield* told(Option.isSome(found) ? "hit" : "miss", key)
      if (Option.isSome(found)) return found.value
      const answer = yield* drawn
      // Only the picture asked for: a refusal, or an SVG in place of a PNG, may come out otherwise another time.
      if (!(request.params.as === "svg" ? isSvg : isPng)(answer)) return answer
      yield* Effect.flatMap(encodeEntry({ key, answer }), (body) => store.set(nameOf(key), seal(body))).pipe(
        Effect.andThen(told("store", key)),
        Effect.catch((e) => Effect.logWarning(`a picture was not kept in ${dir.value}: ${e.message}`))
      )
      return answer
    })
  })
})

/** The bin's `RenderCache`: `ED_CACHE_DIR` is read once, as the layer is built. */
export const layer: Layer.Layer<RenderCache, Config.ConfigError, FileSystem.FileSystem | Path.Path> =
  /*#__PURE__*/ Layer.effect(
    RenderCache,
    make
  )
