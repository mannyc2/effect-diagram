/**
 * r11's render audit (research/work/r11-look-layout, in s4's version: scripts/measure.ts, harness.js, draw-spike.ts,
 * draw-today.py and analyze-s4.py), as one bun script. It draws each input four ways (plain, and for rooms of 390,
 * 768 and 1440 px; the plain one also in the "dark" and "auto" schemes when the drawer takes a scheme), opens every
 * drawing in headless Chrome through harness.js (contrast, text sizes, overflow, overlap, clipping, faces), and
 * writes audit.json with r11's verdicts:
 *   clean at a width: the drawing made for the room fits it at natural size, no label under 11 px, no word lost
 *   against the plain drawing; contrast per page and OS scheme (light, dark, a light page on a dark OS); faces:
 *   labels overflowing their shape with Verdana, Arial, system-ui and Times forced.
 *
 *   bun --conditions=@effect-diagram/source bench/audit/audit.ts --out <dir>
 *       (--corpus <type> | --inputs <dir of .mmd>) [--limit N]
 *       [--worktree <path>] [--probe <probe.ts>]     draw with a probe's drawAt (default: this worktree, rewrite.ts)
 *       [--chrome <path>]                              Chrome (default: bench/local.json `chrome`, else the platform's)
 *       [--skip-draw] [--skip-measure]
 *
 * The inputs and the drawing are here, the measuring in chrome.ts, the verdicts in analyze.ts. The drawing runs the
 * library's source in this process, which reaches its packages through the source condition: without it, the audit
 * stops before it loads the probe (bench/lib/source.ts).
 */
import * as Array from "effect/Array"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"
import * as Str from "effect/String"
import { flag, hasFlag, home, localConfig } from "../lib/cli.ts"
import { makeContext, probeOf } from "../lib/context.ts"
import { loadCorpus } from "../lib/corpus.ts"
import * as Host from "../lib/host.ts"
import { ROOT } from "../lib/workspace.ts"
import type { Context, DrawAt } from "../probe.ts"
import { analyze } from "./analyze.ts"
import { defaultChrome, measure } from "./chrome.ts"
import { oneSpace } from "./json.ts"

const VARIANTS = [["default", undefined], ["room390", 390], ["room768", 768], ["room1440", 1440]] as const

/** The corpus has no texts of the type asked for. */
class NoTexts
  extends Schema.TaggedError<NoTexts, { readonly "~effect-diagram/bench/NoTexts": unique symbol }>()("NoTexts", {
    type: Schema.String
  })
{
  override get message(): string {
    return `no ${this.type}-docs.json in the corpus`
  }
}

/** The probe cannot draw yet: its drawAt failed with an error named Unsupported. */
class Unsupported
  extends Schema.TaggedError<Unsupported, { readonly "~effect-diagram/bench/Unsupported": unique symbol }>()(
    "Unsupported",
    { reason: Schema.String }
  )
{
  override get message(): string {
    return this.reason
  }
}

/** The probe would not load, or has no drawAt, or its drawAt failed to be made. */
class ProbeFailed
  extends Schema.TaggedError<ProbeFailed, { readonly "~effect-diagram/bench/ProbeFailed": unique symbol }>()(
    "ProbeFailed",
    { reason: Schema.String }
  )
{
  override get message(): string {
    return this.reason
  }
}

/** The part of a bench config the drawing reads. */
const Config = Schema.fromJsonString(Schema.Struct({
  packageDir: Schema.optional(Schema.String),
  sourceConditions: Schema.optional(Schema.Array(Schema.String))
}))
const decodeConfig = Schema.decodeEffect(Config)

/** The files of `dir` ending in `ext`, without it, in name order. */
const stems = Effect.fn("bench/audit/stems")(function*(dir: string, ext: string) {
  const fs = yield* FileSystem.FileSystem
  const files = Array.filter(yield* fs.readDirectory(dir), Str.endsWith(ext))
  return Array.sort(Array.map(files, Str.slice(0, -ext.length)), Str.Order)
})

/** The Mermaid texts as <out>/inputs/<name>.mmd: the corpus's of a type, or a folder's; their names in order. */
const inputs = Effect.fn("bench/audit/inputs")(function*(out: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const dir = path.join(out, "inputs")
  yield* fs.makeDirectory(dir, { recursive: true })
  const limit = Number(flag("--limit") || Infinity)
  const corpusType = flag("--corpus")
  const from = flag("--inputs")
  if (corpusType) {
    const texts = (yield* loadCorpus()).files[`${corpusType}-docs.json`] ?? []
    if (texts.length === 0) return yield* new NoTexts({ type: corpusType })
    yield* Effect.forEach(
      Array.take(texts, limit),
      (text, at) => fs.writeFileString(path.join(dir, `${corpusType}-${Str.padStart(String(at), 3, "0")}.mmd`), text),
      { concurrency: 1, discard: true }
    )
  } else if (from) {
    const source = yield* home(from)
    const files = Array.take(
      Array.sort(Array.filter(yield* fs.readDirectory(source), Str.endsWith(".mmd")), Str.Order),
      limit
    )
    yield* Effect.forEach(files, (file) => fs.copyFile(path.join(source, file), path.join(dir, file)), {
      concurrency: 1,
      discard: true
    })
  }
  return yield* stems(dir, ".mmd")
})

/** Whether a probe's drawAt failed as the probe's way to say it cannot draw yet. */
const isUnsupported = (error: unknown): error is Error => error instanceof Error && error.name === "Unsupported"

/** The probe's drawAt made for the worktree, or none when the probe cannot draw yet (it said so). */
const drawer = Effect.fn("bench/audit/drawer")(function*(probeFile: string, ctx: Context) {
  const failed = (error: unknown) => new ProbeFailed({ reason: `${probeFile}: ${globalThis.String(error)}` })
  const mod = yield* Effect.tryPromise({ try: () => import(probeFile), catch: failed })
  const make = (yield* Effect.try({ try: () => probeOf(mod), catch: failed })).drawAt
  if (make === undefined) return yield* new ProbeFailed({ reason: `${probeFile} has no drawAt` })
  return yield* Effect.tryPromise({
    try: () => make(ctx),
    catch: (error) => (isUnsupported(error) ? new Unsupported({ reason: error.message }) : failed(error))
  }).pipe(
    Effect.asSome,
    Effect.catchTag(
      "Unsupported",
      (e) => Effect.as(Console.log(`audit: unsupported, nothing to draw yet (${e.reason})`), Option.none<DrawAt>())
    )
  )
})

/** Each input drawn four ways, the plain one in the dark and auto schemes too, with draw/log.json; false if none. */
const draw = Effect.fn("bench/audit/draw")(function*(out: string, names: ReadonlyArray<string>) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const worktree = yield* home(flag("--worktree") || ROOT)
  const probeFile = yield* home(flag("--probe") || path.join(ROOT, "bench/probes/rewrite.ts"))
  const config = yield* decodeConfig(
    yield* fs.readFileString(path.join(ROOT, "bench/configs/rewrite.json"))
  )
  yield* Effect.tryPromise({
    try: () => import("../lib/source.ts"),
    catch: (error) => new ProbeFailed({ reason: error instanceof Error ? error.message : globalThis.String(error) })
  })
  const ctx = yield* Effect.try({
    try: () =>
      makeContext({
        worktree,
        packageDir: path.resolve(worktree, config.packageDir ?? "."),
        runtime: "bun",
        from: "source",
        conditions: config.sourceConditions ?? []
      }),
    catch: (error) => new ProbeFailed({ reason: globalThis.String(error) })
  })
  const made = yield* drawer(probeFile, ctx)
  if (Option.isNone(made)) return false
  const drawAt = made.value
  const put = Effect.fnUntraced(function*(variant: string, name: string, svg: string) {
    yield* fs.makeDirectory(path.join(out, "draw", variant), { recursive: true })
    yield* fs.writeFileString(path.join(out, "draw", variant, `${name}.svg`), svg)
  })
  const drawOne = Effect.fnUntraced(function*(name: string, text: string, variant: string, width: number | undefined) {
    const drawn = drawAt(text, width === undefined ? {} : { width })
    if (drawn === undefined) return { name, variant, width, drawn: false }
    yield* put(variant, name, drawn.svg)
    if (variant === "default") {
      yield* Effect.forEach(["dark", "auto"] as const, (scheme) => {
        const other = drawAt(text, { scheme })
        return other === undefined ? Effect.void : put(scheme, name, other.svg)
      }, { concurrency: 1, discard: true })
    }
    return { name, variant, width, form: drawn.form ?? null, problems: drawn.problems ?? [] }
  })
  const log = yield* Effect.forEach(names, (name) =>
    Effect.flatMap(
      fs.readFileString(path.join(out, "inputs", `${name}.mmd`)),
      (text) => Effect.forEach(VARIANTS, ([variant, width]) => drawOne(name, text, variant, width), { concurrency: 1 })
    ), { concurrency: 1 })
  yield* fs.writeFileString(path.join(out, "draw/log.json"), `${yield* oneSpace(Array.flatten(log))}\n`)
  yield* Console.log(`audit: ${names.length} inputs drawn ${VARIANTS.length} ways into ${path.join(out, "draw")}`)
  return true
})

Host.main(Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const local = yield* localConfig()
  const out = yield* home(flag("--out") ?? path.join(ROOT, "bench/runs/audit"))
  const chrome = flag("--chrome") || local.chrome || (yield* defaultChrome())
  const names = yield* inputs(out)
  if (!hasFlag("--skip-draw") && !(yield* draw(out, names))) return
  const defaults = path.join(out, "draw/default")
  const drawn = (yield* fs.exists(defaults)) ? yield* stems(defaults, ".svg") : []
  if (!hasFlag("--skip-measure")) yield* measure(out, chrome, path.join(ROOT, "packages/effect-diagram/fonts"), drawn)
  yield* analyze(out)
}))
