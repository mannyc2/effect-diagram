/**
 * The kits' gates (spec 05 §2.3), over one fixture per type (bench/fixtures/types.json):
 *
 * - share: of the marks a type's drawing makes, how many its public visual (`Diagram.toVisual`) places by declared
 *   relations or by a layout solver, as `Visual.audit` counts them, against marks inside a layout of one's own or an
 *   opaque scene leaf. No type may fall below the floor `bench/budgets.json` `kits.share` records for it.
 * - alloc: the bytes one `Diagram.draw` allocates (`draw`), and one `Diagram.toVisual` compiled by `Visual.compile`
 *   (`visual`), per type, then per family as the mean of its types. Each family's must stay within `kits.ratio` (1.5)
 *   times the v1 figure `kits.alloc` records.
 *
 *   node --expose-gc --max-semi-space-size=1024 --min-semi-space-size=1024 \
 *     --conditions=@effect-diagram/source bench/kits.ts [--out <file.json>] [--check] [--types a,b]
 *
 * Allocation is heapUsed over a window of draws with no GC (a 1 GB young generation, `gc()` before), the median of
 * five windows. On a runtime without `gc` (bun) only the shares are read. Plain, end to end: the process is the
 * measurement.
 */
// pattern-exception: PAT-04 — the whole process is the measurement: heapUsed windows see everything it runs, so its readers, writers and windows stay plain, as bench/lib/runner/run.ts's do (bench: kits.ts allocation windows; no Effect runtime inside a window but the draws themselves)
/* oxlint-disable effecttsgo/prefer-effect-string */
import * as Diagram from "effect-diagram/Diagram"
import * as Layout from "effect-diagram/Layout"
import * as Look from "effect-diagram/Look"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Text from "effect-diagram/Text"
import * as Types from "effect-diagram/Types"
import * as Visual from "effect-diagram/Visual"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as fs from "node:fs"
import * as path from "node:path"
import * as url from "node:url"

const HERE = path.dirname(url.fileURLToPath(import.meta.url))

/** The five families of spec 05 §2.3, by each type's name (`diagram.name`). */
export const FAMILIES: Readonly<Record<string, ReadonlyArray<string>>> = {
  graph: [
    "agentflow",
    "architecture",
    "block",
    "c4",
    "class",
    "er",
    "flowchart",
    "requirement",
    "state",
    "usecase",
    "mindmap",
    "ishikawa",
    "treeView"
  ],
  order: ["eventmodeling", "gantt", "gitGraph", "journey", "kanban", "sequence", "timeline"],
  chart: ["pie", "quadrantChart", "radar", "sankey", "venn", "xychart"],
  tree: ["treemap"],
  draw: ["cynefin", "info", "packet", "railroad", "swimlane", "wardley"]
}

interface Fixture {
  readonly name: string
  readonly fixture: { readonly mermaid: string }
}

interface Row {
  readonly type: string
  readonly family: string
  readonly marks: number
  readonly share: number
  readonly audit: Record<string, number>
  readonly draw?: number | undefined
  readonly visual?: number | undefined
}

const arg = (name: string): string | undefined => {
  const at = process.argv.indexOf(name)
  return at < 0 ? undefined : process.argv[at + 1]
}

const familyOf = (type: string): string =>
  Array.findFirst(Record.toEntries(FAMILIES), ([, types]) => types.includes(type)).pipe(
    Option.match({ onNone: () => "other", onSome: ([family]) => family })
  )

const median = (xs: ReadonlyArray<number>): number => {
  const sorted = Array.sort(xs, Order.Number)
  return sorted[Math.floor(sorted.length / 2)] ?? 0
}

const run = <A, E>(effect: Effect.Effect<A, E, Text.TextMetrics>): A =>
  Effect.runSync(Effect.provideService(effect, Text.TextMetrics, Text.metricsBuiltin))

/** What `Diagram.toVisual` reads, as the laws build it: the current look, its measure and the plain engines. */
const envOf = Effect.gen(function*() {
  const look = yield* Look.Current
  const metrics = yield* Text.TextMetrics
  const measure = yield* Effect.orElseSucceed(metrics.prepare([look.metrics.font]), () => Text.measureBuiltin)
  const engines = Array.filter(
    Record.values((yield* Layout.Engines).engines),
    (e): e is Layout.Engine => "run" in e
  )
  return { look, measure, engines }
})

/** The bytes one call allocates: heapUsed over `n` calls with no GC, the median of five windows. */
const allocOf = (gc: () => void, n: number, call: (i: number) => unknown): number => {
  const windows: Array<number> = []
  for (let w = 0; w < 5; w++) {
    gc()
    const before = process.memoryUsage().heapUsed
    for (let i = 0; i < n; i++) call(i)
    windows.push((process.memoryUsage().heapUsed - before) / n)
  }
  return Math.round(median(windows))
}

const main = () => {
  const fixtures: ReadonlyArray<Fixture> = JSON.parse(
    fs.readFileSync(path.join(HERE, "fixtures/types.json"), "utf8")
  ).types
  const only = arg("--types")?.split(",")
  const gc = (globalThis as { gc?: () => void }).gc
  const rows: Array<Row> = []
  const visualEnv = run(envOf)
  for (const f of fixtures) {
    if (only !== undefined && !only.includes(f.name)) continue
    const codec = Array.findFirst(Types.all, (c) => c.diagram.name === f.name).pipe(Option.getOrUndefined)
    const read = codec === undefined ? undefined : Mermaid.read([codec])(f.fixture.mermaid)
    if (codec === undefined || read === undefined || !Result.isSuccess(read)) {
      process.stderr.write(`kits: ${f.name}: the fixture didn't read\n`)
      continue
    }
    const diagram = codec.diagram
    const model = read.success.model
    const visual = run(Diagram.toVisual(diagram, model, visualEnv))
    const audit = Visual.audit(visual)
    const placed = audit.relation + audit.solver
    rows.push({
      type: f.name,
      family: familyOf(f.name),
      marks: audit.marks,
      share: audit.marks === 0 ? 0 : Number.round(placed / audit.marks, 3),
      audit: { ...audit },
      ...(gc === undefined ? {} : {
        draw: allocOf(gc, 20, () => run(Diagram.draw(diagram, model))),
        visual: allocOf(
          gc,
          20,
          () => run(Effect.flatMap(Diagram.toVisual(diagram, model, visualEnv), (drawn) => Visual.compile(drawn)))
        )
      })
    })
  }
  return rows
}

/** Each family's mean bytes per draw and per visual, over its types measured. */
const families = (rows: ReadonlyArray<Row>) =>
  Record.map(FAMILIES, (types) => {
    const of = Array.filter(rows, (r) => types.includes(r.type))
    const mean = (pick: (r: Row) => number | undefined) => {
      const xs = Array.filter(Array.map(of, pick), (x): x is number => x !== undefined)
      return xs.length === 0 ? undefined : Math.round(Number.sumAll(xs) / xs.length)
    }
    return { types: of.length, draw: mean((r) => r.draw), visual: mean((r) => r.visual) }
  })

const rows = main()
const result = { rows, families: families(rows) }
const out = arg("--out")
if (out !== undefined) fs.writeFileSync(out, JSON.stringify(result, null, 2) + "\n")
for (const r of rows) {
  process.stdout.write(
    `${r.type.padEnd(14)} ${r.family.padEnd(6)} marks ${String(r.marks).padStart(4)} share ${r.share.toFixed(3)}` +
      (r.draw === undefined ? "" : ` draw ${r.draw} B visual ${r.visual} B`) + "\n"
  )
}
process.stdout.write(JSON.stringify(result.families) + "\n")

interface Budget {
  readonly ratio: number
  readonly alloc: Readonly<Record<string, { readonly draw: number; readonly visual: number }>>
  readonly share: Readonly<Record<string, number>>
}

/** What falls short of `kits` in bench/budgets.json: a share under its floor, a family over `ratio` times v1. */
const shortOf = (budget: Budget): ReadonlyArray<string> => [
  ...Array.filterMap(rows, (r) => {
    const floor = budget.share[r.type]
    return floor !== undefined && r.share < floor
      ? Result.succeed(`${r.type}: share ${r.share} under its floor ${floor}`)
      : Result.failVoid
  }),
  ...Array.flatMap(Record.toEntries(result.families), ([family, f]) => {
    const v1 = budget.alloc[family]
    if (v1 === undefined) return []
    return Array.filterMap(["draw", "visual"] as const, (k) => {
      const now = f[k]
      return now !== undefined && now > budget.ratio * v1[k]
        ? Result.succeed(`${family}: ${k} ${now} B over ${budget.ratio} × v1 ${v1[k]} B`)
        : Result.failVoid
    })
  })
]

if (process.argv.includes("--check")) {
  const budget: Budget = JSON.parse(fs.readFileSync(path.join(HERE, "budgets.json"), "utf8")).kits
  const short = shortOf(budget)
  for (const line of short) process.stderr.write(`kits: ${line}\n`)
  process.stdout.write(short.length === 0 ? "kits: ok\n" : `kits: ${short.length} short\n`)
  process.exitCode = short.length === 0 ? 0 : 1
}
