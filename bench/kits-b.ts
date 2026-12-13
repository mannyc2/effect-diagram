/**
 * The Order and Chart kits compiled through `Visual` (spec 05 §2.3), measured on each type's Mermaid corpus at its own
 * width: per type, the marks a draw makes, the Visual nodes they reach the scene through, the share a layout's box
 * placed (a track solver's, by the parts it places) against the share at their own marks' bounds, the share placed by
 * `Visual.customLayout` closures (none), and the cost of compiling through `Visual` as a share of a whole draw.
 *
 *   bun --conditions=@effect-diagram/source bench/kits-b.ts
 *
 * Allocation is not read: Bun's JavaScriptCore has no count of bytes allocated, so the cost is time (the median over
 * repeated draws, warm), and `compose` makes two copies of each mark and one node per run of a part's marks.
 */
import "./lib/source.ts"
import * as BunServices from "@effect/platform-bun/BunServices"
import * as Diagram from "effect-diagram/Diagram"
import * as Order from "effect-diagram/kit/Order"
import * as Look from "effect-diagram/Look"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Text from "effect-diagram/Text"
import * as Types from "effect-diagram/Types"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { ROOT } from "./lib/workspace.ts"

/** Each type's corpus, and the part prefixes its track solver places (none for a chart: its scales place it). */
const TYPES: ReadonlyArray<readonly [name: string, file: string, solved: ReadonlyArray<string>]> = [
  ["eventmodeling", "eventmodeling-docs", ["frames/"]],
  ["gantt", "gantt-docs", []],
  ["gitGraph", "git-docs", ["commits/"]],
  ["journey", "journey-docs", ["tasks/"]],
  ["kanban", "kanban-docs", ["columns/"]],
  ["sequence", "sequence-docs", ["participants/"]],
  ["timeline", "timeline-docs", ["periods/"]],
  ["pie", "pie-docs", []],
  ["quadrantChart", "quadrant-docs", []],
  ["radar", "radar-docs", []],
  ["sankey", "sankey-docs", []],
  ["venn", "venn-docs", []],
  ["xychart", "xychart-docs", []]
]

const RUNS = 15
const median = (xs: ReadonlyArray<number>) => Array.sort(xs, Number.Order)[Math.floor(xs.length / 2)] ?? 0
const byName = new Map(Array.map(Types.all, (c) => [c.diagram.name, c.diagram] as const))
const decodeCorpus = /*#__PURE__*/ Schema.decodeEffect(/*#__PURE__*/ Schema.fromJsonString(Schema.Array(Schema.String)))

const runsOf = (parts: ReadonlyArray<string | undefined>) =>
  Array.reduce(parts, [0, "\u0000"] as readonly [number, string], ([n, last], p) => {
    const part = p ?? "~frame"
    return part === last ? [n, last] as const : [n + 1, part] as const
  })[0]

const measure = (name: string, file: string, solved: ReadonlyArray<string>) =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const raw = yield* fs.readFileString(`${ROOT}/packages/effect-diagram/test/corpus/${file}.json`)
    const texts = yield* decodeCorpus(raw)
    const rows = { marks: 0, nodes: 0, placed: 0, draw: [] as Array<number>, compose: [] as Array<number>, n: 0 }
    const metrics = yield* Text.TextMetrics
    const measureText = yield* Effect.orDie(metrics.prepare([]))
    for (const text of texts) {
      const read = Mermaid.read(Types.all)(text)
      const d = Result.isSuccess(read) ? byName.get(read.success.type) : undefined
      if (d === undefined || Result.isFailure(read) || d.name !== name) continue
      const model = read.success.model
      const { scene } = yield* Diagram.drawUnknown(d, model)
      const marks = scene.marks
      rows.n++
      rows.marks += marks.length
      rows.nodes += runsOf(Array.map(marks, (m) => m.part))
      rows.placed += Array.countBy(marks, (m) => Array.some(solved, (p) => String.startsWith(m.part ?? "", p)))
      const draws: Array<number> = []
      const composes: Array<number> = []
      // A fresh copy each time, so no draw is served from a memo of the model.
      const copies = Array.makeBy(RUNS, () => structuredClone(model))
      for (let i = 0; i < RUNS; i++) {
        const t0 = performance.now()
        yield* Diagram.drawUnknown(d, copies[i])
        draws.push(performance.now() - t0)
        const t1 = performance.now()
        Order.compose(name, marks, { look: Look.standard, measure: measureText })
        composes.push(performance.now() - t1)
      }
      rows.draw.push(median(draws))
      rows.compose.push(median(composes))
    }
    const all = Math.max(1, rows.marks)
    const [draw, compose] = [Number.sumAll(rows.draw), Number.sumAll(rows.compose)]
    return {
      type: name,
      texts: rows.n,
      marksPerDraw: Math.round(rows.marks / Math.max(1, rows.n)),
      nodesPerDraw: Math.round(rows.nodes / Math.max(1, rows.n)),
      solverPlaced: `${Math.round((100 * rows.placed) / all)}%`,
      ownBounds: `${Math.round((100 * (rows.marks - rows.placed)) / all)}%`,
      customLayout: "0%",
      drawMs: Number.round(draw / Math.max(1, rows.n), 2),
      composeMs: Number.round(compose / Math.max(1, rows.n), 2),
      v2OverV1: Number.round(draw / Math.max(1e-9, draw - compose), 2)
    }
  })

const program = Effect.gen(function*() {
  const out = yield* Effect.forEach(TYPES, ([name, file, solved]) => measure(name, file, solved), { concurrency: 1 })
  console.table(out)
})

await Effect.runPromise(
  program.pipe(Effect.provide(Layer.mergeAll(Layer.succeed(Text.TextMetrics, Text.metricsBuiltin), BunServices.layer)))
)
