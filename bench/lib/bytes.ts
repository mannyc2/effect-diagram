/**
 * One page's bytes, as today's bench/bytes.ts and research/baseline/measure.ts weigh them: Bun.build, minified, for
 * a browser, with the external modules left out; chunk names rewritten from the modules each holds (today's
 * bench/chunks.ts), so the same files weigh the same from any folder; each chunk a page loads at first (the entry's
 * chunk and its static imports) gzipped at level 6 and summed. The metafile's inputs come back too, so a caller can
 * say which modules a page holds.
 */
import * as BunCrypto from "@effect/platform-bun/BunCrypto"
import * as BunPath from "@effect/platform-bun/BunPath"
import * as Array from "effect/Array"
import * as Digest from "effect/crypto/Digest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"

export interface Built {
  readonly minified: number
  readonly gzipped: number
  readonly chunks: number
  readonly modules: number
  /** Every module the loaded chunks hold, as the metafile names them (node_modules paths kept from node_modules/). */
  readonly inputs: ReadonlyArray<string>
}

export interface BuildOptions {
  readonly external: ReadonlyArray<string>
  readonly conditions: ReadonlyArray<string>
  /** Split chunks and count only what loads at first (a page that imports more later). */
  readonly first?: boolean
  readonly target?: "browser" | "bun"
}

/** Effect outside, Effect UI with it (effect/ui since 4.2.0): how the yardstick and the docs weigh an entry. */
export const OUTSIDE: ReadonlyArray<string> = ["effect", "effect/*"]

/** Bun.build failed on a file: what its log said. */
export class BuildFailed
  extends Schema.TaggedError<BuildFailed, { readonly "~effect-diagram/bench/BuildFailed": unique symbol }>()(
    "BuildFailed",
    {
      file: Schema.String,
      log: Schema.String
    }
  )
{
  override get message(): string {
    return `${this.file}: ${this.log}`
  }
}

/** Where a module sits: from node_modules/ on for a dependency, else relative to `from`. */
const placed = (path: Path.Path, module: string, from: string): string =>
  Option.match(String.lastIndexOf(module, "node_modules/"), {
    onNone: () => path.relative(from, module),
    onSome: (at) => String.slice(module, at)
  })

interface Chunk {
  readonly name: string | null
  readonly text: string
  readonly modules: ReadonlyArray<string>
}

/** bench/chunks.ts `renamed`, replicated: chunk names from the modules each holds. */
const renamed = Effect.fnUntraced(function*(chunks: ReadonlyArray<Chunk>, from: string) {
  const path = yield* Path.Path
  const digest = yield* Digest.Digest
  const named = Array.filter(chunks, (chunk): chunk is Chunk & { readonly name: string } => chunk.name !== null)
  if (named.length === 0) return Array.map(chunks, ({ text }) => text)
  const found = new RegExp(`(?<![\\w$])(?:${Array.join(Array.map(named, ({ name }) => name), "|")})(?![\\w$])`, "g")
  const pairs = yield* Effect.forEach(named, ({ name, modules }) =>
    Effect.gen(function*() {
      const held = Array.join(Array.sort(Array.map(modules, (m) => placed(path, m, from)), String.Order), "\n")
      const hex = yield* digest.digestHex(Digest.sha256, new TextEncoder().encode(held))
      const hash = BigInt(`0x${hex}`).toString(36)
      return [name, String.slice(String.padStart(hash, name.length, "0"), -name.length)] as const
    }), { concurrency: 1 })
  const names = new Map(pairs)
  // pattern-exception: PAT-04 — each chunk name in a chunk's text, renamed (no Effect form: String.replace takes no replacer function)
  // oxlint-disable-next-line effecttsgo/prefer-effect-string
  return Array.map(chunks, ({ text }) => text.replace(found, (name) => names.get(name) ?? name))
})

/** What a build reads from the platform: paths, and SHA-256 for the chunk names. */
const platform = Layer.mergeAll(BunPath.layer, BunCrypto.layerDigest)

/** bench/bytes.ts `bundle`, replicated, with gzip at level 6 named. */
export const build: (file: string, options: BuildOptions) => Effect.Effect<Built, BuildFailed> = Effect.fn(
  "bench/bytes/build"
)(function*(file: string, options: BuildOptions) {
  const path = yield* Path.Path
  const out = yield* Effect.tryPromise({
    try: () =>
      Bun.build({
        minify: true,
        target: options.target ?? "browser",
        external: [...options.external],
        conditions: [...options.conditions],
        entrypoints: [file],
        metafile: true,
        splitting: options.first === true
      }),
    catch: (error) => new BuildFailed({ file, log: globalThis.String(error) })
  })
  if (!out.success || out.metafile === undefined) {
    return yield* new BuildFailed({ file, log: Array.join(Array.map(out.logs, (log) => log.message), "\n") })
  }
  const chunks = out.metafile.outputs
  const own = Option.getOrElse(
    Array.findFirst(Record.keys(chunks), (chunk) => chunks[chunk]?.entryPoint !== undefined),
    () => ""
  )
  const loaded = new Set([own])
  for (const chunk of loaded) {
    for (const { path: next, kind } of chunks[chunk]?.imports ?? []) {
      if (kind !== "dynamic-import" && chunks[next] !== undefined) loaded.add(next)
    }
  }
  const inputsOf = (output: string): ReadonlyArray<string> => Record.keys(chunks[output]?.inputs ?? {})
  const raw = yield* Effect.forEach(
    out.outputs,
    (output) =>
      Effect.map(Effect.promise(() => output.text()), (text): Chunk => ({
        name: output.hash,
        text,
        modules: Array.map(inputsOf(output.path), (input) => path.resolve(input))
      })),
    { concurrency: 8 }
  )
  const dir = path.dirname(file)
  const kept = Array.filter(Array.zip(out.outputs, yield* renamed(raw, dir)), ([output]) => loaded.has(output.path))
  const inputs = Array.flatMap(
    kept,
    ([output]) => Array.map(inputsOf(output.path), (input) => placed(path, path.resolve(input), dir))
  )
  return {
    minified: Number.sumAll(Array.map(kept, ([, text]) => text.length)),
    gzipped: Number.sumAll(Array.map(kept, ([, text]) => Bun.gzipSync(text, { level: 6 }).length)),
    chunks: loaded.size,
    modules: inputs.length,
    inputs
  } satisfies Built
}, Effect.provide(platform))

/** Effect's Optic modules among a build's inputs. */
export const opticModules = (inputs: ReadonlyArray<string>): ReadonlyArray<string> =>
  Array.filter(inputs, (input) => /node_modules\/effect\/dist\/(?:.*\/)?Optic[^/]*\.js$/.test(input))
