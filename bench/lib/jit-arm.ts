/**
 * One arm of bench/jit.ts, in a process of its own: Schema run by its interpreter (`plain`) or by Effect's JIT
 * compiler (`jit`, the side-effect import `effect/schema/SchemaJITCompiler/enable`), over the documented Mermaid
 * corpus (packages/effect-diagram/test/corpus/*-docs.json, 522 texts).
 *
 *   bun --conditions=@effect-diagram/source bench/lib/jit-arm.ts <plain|jit> <warm> <runs>
 *
 * Effect's JIT replaces a parser only when it is installed before the parser is first captured, and the library
 * hoists its decoders to module scope, so the enable import comes first and every module of the library is imported
 * after it, dynamically. Each corpus text is read once with every type's codec (`Mermaid.read`, timed as the cold
 * first pass), then each op runs `warm` passes over every model and `runs` timed passes:
 *
 *   read     Mermaid.read with all 33 codecs, on the texts
 *   check    Data.check(diagram, input), the input being the model encoded by its diagram
 *   salvage  Data.salvage(diagram, input, model)
 *   apply    Patch.apply(diagram)(model, []): encode, apply nothing, decode with every check
 *
 * It writes one JSON line on stdout: the time to the library loaded (from the process's time origin), the first
 * document's read, the corpus's first read, each op's first pass and the median of its timed passes, and a digest of
 * every result, so the two arms can be held to the same answers.
 *
 * Plain, end to end: the process is the measurement, as lib/runner.ts's are.
 */
// pattern-exception: PAT-04 — the whole process is the measured region: module loading, the JIT's first compiles and every pass are timed inside it (bench: jit.ts, plain against jit)
/* oxlint-disable effecttsgo/node-builtin-import, effecttsgo/async-function, effecttsgo/global-json, effecttsgo/prefer-effect-array, effecttsgo/prefer-effect-record, effecttsgo/prefer-effect-string, effecttsgo/prefer-effect-number */
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { typeFolder, typeNames } from "./families.ts"
import { median } from "./stats.ts"

type Any = any

const arm = process.argv[2]
const warm = Number(process.argv[3] ?? 3)
const runs = Number(process.argv[4] ?? 9)
if (arm !== "plain" && arm !== "jit") throw new Error("jit-arm.ts <plain|jit> <warm> <runs>")

if (arm === "jit") await import("effect/schema/SchemaJITCompiler/enable")
const Schema: Any = await import("effect/Schema")
const Mermaid: Any = await import("effect-diagram/Mermaid")
const Data: Any = await import("effect-diagram/Data")
const Patch: Any = await import("effect-diagram/Patch")
const codecs: Array<Any> = []
for (const type of typeNames()) codecs.push((await import(`effect-diagram/types/${typeFolder(type)}/mermaid`)).mermaid)
const loadedMs = performance.now()

const corpusDir = join(import.meta.dir, "../../packages/effect-diagram/test/corpus")
const texts: Array<string> = readdirSync(corpusDir)
  .filter((file) => file.endsWith("-docs.json"))
  .sort()
  .flatMap((file) => JSON.parse(readFileSync(join(corpusDir, file), "utf8")) as Array<string>)

const read = Mermaid.read(codecs)
const codecOf = (type: string): Any =>
  codecs.find((c) => c.keyword === type || c.diagram?.name === type || c.diagram?.type === type)

/**
 * The command's case first: one document read in a process that has read nothing (the corpus's first flowchart), so
 * its time holds the compiles one type's parsers need. Then the texts read once: the cold first pass over every type,
 * and what every op runs over.
 */
const firstText = JSON.parse(readFileSync(join(corpusDir, "flowchart-docs.json"), "utf8"))[0] as string
const firstDocStarted = performance.now()
read(firstText)
const firstDoc = performance.now() - firstDocStarted
const firstReadStarted = performance.now()
const reads = texts.map((text) => read(text))
const firstRead = performance.now() - firstReadStarted
const readyMs = performance.now()

const entries = reads.flatMap((r: Any) => {
  if (r._tag !== "Success") return []
  const codec = codecOf(r.success.type)
  if (codec === undefined) return []
  const diagram = codec.diagram
  return [{
    diagram,
    model: r.success.model,
    input: Schema.encodeUnknownSync(diagram.schema)(r.success.model),
    apply: Patch.apply(diagram)
  }]
})

/** A result as text, for the digest: every Option, Result and model as its JSON, bigints as strings. */
const show = (value: unknown): string =>
  JSON.stringify(value, (_, v) => (typeof v === "bigint" ? `${v}n` : v)) ?? "undefined"

const ops: Record<string, () => Array<unknown>> = {
  read: () => texts.map((text) => read(text)),
  check: () => entries.map((e) => Data.check(e.diagram, e.input)),
  salvage: () => entries.map((e) => Data.salvage(e.diagram, e.input, e.model)),
  apply: () => entries.map((e) => e.apply(e.model, []))
}

const result: Record<string, { firstMs: number; medianMs: number; digest: string }> = {}
for (const [name, op] of Object.entries(ops)) {
  const started = performance.now()
  const answers = op()
  const firstMs = performance.now() - started
  for (let i = 0; i < warm; i++) op()
  const times: Array<number> = []
  for (let i = 0; i < runs; i++) {
    const t = performance.now()
    op()
    times.push(performance.now() - t)
  }
  result[name] = { firstMs, medianMs: median(times), digest: Bun.hash(show(answers)).toString(16) }
}

process.stdout.write(
  `${
    JSON.stringify({
      arm,
      texts: texts.length,
      entries: entries.length,
      loadedMs,
      firstDocMs: firstDoc,
      firstReadMs: firstRead,
      readyMs,
      ops: result
    })
  }\n`
)
