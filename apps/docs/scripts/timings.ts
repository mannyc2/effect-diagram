/**
 * The performance examples' own facts (lane ex-features-2), read from this repository into examples/data, each file
 * with the commit it read (catalog §D: own data is written by a script, never by hand). Run it from anywhere:
 *
 *   bun --conditions=@effect-diagram/source apps/docs/scripts/timings.ts
 *
 * It measures drag times with bench/measure.ts, so those figures are this machine's, which the file records with
 * its load.
 */
import * as BunRuntime from "@effect/platform-bun/BunRuntime"
import * as BunServices from "@effect/platform-bun/BunServices"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Repo from "./repo.ts"

/** A drag budget: start, its 95th percentile, a step, a frame's 95th percentile and the worst frame, in ms. */
const DragBudget = Schema.Struct({
  start: Schema.Finite,
  startP95: Schema.Finite,
  step: Schema.Finite,
  frameP95: Schema.Finite,
  worstFrame: Schema.Finite
})

/** bench/budgets.json's time rows and drag budgets. */
const Budgets = Schema.Struct({
  time: Schema.Struct({
    ratio: Schema.Finite,
    gated: Schema.Array(Schema.Finite),
    quiet: Schema.Record(Schema.String, Schema.Finite),
    runs: Schema.Record(Schema.String, Schema.Finite)
  }),
  drag: Schema.Struct({ ...DragBudget.fields, at500: DragBudget })
})
type Budgets = typeof Budgets.Type

/** bench/fixtures/graphs.json: where its graphs come from, and the random ones by size. */
const Fixture = Schema.Struct({
  source: Schema.Struct({ sha: Schema.String, file: Schema.String, what: Schema.String }),
  random: Schema.Array(Schema.Struct({ nodes: Schema.Finite, diagram: Schema.Unknown }))
})

/** bench/fixtures/manifest.json: each fixture's hash. */
const Manifest = Schema.Struct({ files: Schema.Record(Schema.String, Schema.Struct({ sha256: Schema.String })) })

// The time gate's graphs (bench/fixtures/graphs.json, which bench/measure.ts lays out for bench/budgets.json `time`)
// at the sizes it gates, with each size's runs, quiet figure and the ratio a median may reach.
const layoutBudgets = Effect.fnUntraced(function*(budgets: Budgets) {
  const fixture = yield* Repo.readJson("bench/fixtures/graphs.json", Fixture)
  const manifest = yield* Repo.readJson("bench/fixtures/manifest.json", Manifest)
  return {
    command: "bench/fixtures/graphs.json (random) and bench/budgets.json time, at the sizes the time gate gates",
    fixture: {
      file: "bench/fixtures/graphs.json",
      sha256: manifest.files["graphs.json"]?.sha256,
      from: `${fixture.source.file} at ${String.slice(fixture.source.sha, 0, 8)}: ${fixture.source.what}`
    },
    ratio: budgets.time.ratio,
    rows: yield* Effect.forEach(
      budgets.time.gated,
      (nodes) => {
        const graph = Array.findFirst(fixture.random, (g) => g.nodes === nodes)
        const quietMs = budgets.time.quiet[globalThis.String(nodes)]
        const runs = budgets.time.runs[globalThis.String(nodes)]
        if (Option.isNone(graph) || quietMs === undefined || runs === undefined) {
          return Effect.fail(new Repo.Unexpected({ message: `no row for ${nodes}` }))
        }
        return Effect.succeed({ nodes, runs, quietMs, graph: graph.value.diagram })
      },
      { concurrency: 1 }
    )
  }
})

/** What bench/measure.ts writes of its drag measure: the machine, and a row per part dragged. */
const Run = Schema.Struct({
  machine: Schema.Struct({
    cpu: Schema.String,
    os: Schema.String,
    bun: Schema.String,
    loadAverageStart: Schema.Array(Schema.Finite)
  }),
  measures: Schema.Struct({
    drag: Schema.Struct({
      rows: Schema.Array(Schema.Struct({
        input: Schema.String,
        candidates: Schema.Finite,
        startMs: Schema.Finite,
        stepMs: Schema.Finite,
        worstFrameMs: Schema.Finite,
        p95: Schema.Struct({
          startMs: Schema.Struct({ p95: Schema.Finite }),
          frameMs: Schema.Struct({ p95: Schema.Finite })
        })
      }))
    })
  })
})

/** bench/measure.ts's drag measure on a chain of `nodes` nodes, written to `file` and read back. */
const measureDrag = Effect.fnUntraced(function*(dir: string, nodes: number) {
  const path = yield* Path.Path
  const file = path.join(dir, `drag-${nodes}.json`)
  yield* Repo.run(
    "bun",
    [
      "bench/measure.ts",
      "--worktree",
      ".",
      "--probe",
      "bench/probes/drag-algebra.ts",
      "--config",
      "bench/configs/rewrite.json",
      "--only",
      "drag",
      "--out",
      file
    ],
    { DRAG_MODEL: "chain", DRAG_NODES: globalThis.String(nodes) }
  )
  return { nodes, run: yield* Repo.readJson(file, Run) }
})

const ms = (x: number) => Number.round(x, 4)

// Drag times: bench/measure.ts's drag measure (the drag algebra's engine, bench/probes/drag-algebra.ts) on a chain
// of 100 and of 500 nodes, a node and a line's end each, against bench/budgets.json `drag`, judged as
// bench/release.ts judges them: a time row's limit is twice its quiet figure, the worst frame's is its figure.
const dragTimes = Effect.fnUntraced(function*(budgets: Budgets) {
  const fs = yield* FileSystem.FileSystem
  const dir = yield* fs.makeTempDirectoryScoped({ prefix: "timings-drag-" })
  const runs = yield* Effect.forEach([100, 500], (nodes) => measureDrag(dir, nodes), { concurrency: 1 })
  const machine = runs[0]!.run.machine
  return {
    command:
      "DRAG_MODEL=chain DRAG_NODES=<100 or 500> bun bench/measure.ts --worktree . --probe bench/probes/drag-algebra.ts --config bench/configs/rewrite.json --only drag",
    machine: {
      cpu: machine.cpu,
      os: machine.os,
      bun: machine.bun,
      load: Array.map(runs, (r) => r.run.machine.loadAverageStart[0])
    },
    rule:
      "bench/release.ts: start, start p95, a step and a frame's p95 may reach twice their bench/budgets.json drag figure; the worst frame its figure",
    sizes: Array.map(runs, ({ nodes, run }) => {
      const budget = nodes === 100 ? budgets.drag : budgets.drag.at500
      return {
        nodes,
        limits: {
          start: budget.start * 2,
          startP95: budget.startP95 * 2,
          step: budget.step * 2,
          frameP95: budget.frameP95 * 2,
          worstFrame: budget.worstFrame
        },
        parts: Array.map(run.measures.drag.rows, (r) => ({
          part: String.startsWith(r.input, "move a node") ? "a node" : "a line",
          states: r.candidates,
          start: ms(r.startMs),
          startP95: ms(r.p95.startMs.p95),
          step: ms(r.stepMs),
          frameP95: ms(r.p95.frameMs.p95),
          worstFrame: ms(r.worstFrameMs)
        }))
      }
    })
  }
}, Effect.scoped)

const program = Effect.gen(function*() {
  const at = yield* Repo.commit
  const budgets = yield* Repo.decode(Budgets)(yield* Repo.git("show", "HEAD:bench/budgets.json"))
  yield* Repo.write(at, "layout-budgets.json", yield* layoutBudgets(budgets))
  yield* Repo.write(at, "drag-times.json", yield* dragTimes(budgets))
})

program.pipe(Effect.provide(BunServices.layer), BunRuntime.runMain)
