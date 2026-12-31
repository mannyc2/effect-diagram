/**
 * The drag and behind stages: drag and heap on the drag algebra's probe, and what runs behind the pointer, on a
 * chain of 100 nodes and of 500, each figure against its row in budgets.json.
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as String from "effect/String"
import type { Options } from "./options.ts"
import { judge, kindOf, type Row, time, unheld } from "./rows.ts"
import { first, jsonLine, type Ran, readJson, type Result, spawn } from "./script.ts"
import { measureCmd } from "./yardstick.ts"

/** The chains the two stages drag on. */
const SIZES = [100, 500] as const

/** A stage's failure when one of its scripts exited with any code but 0. */
const failedOf = (runs: ReadonlyArray<Ran>): string | undefined =>
  Option.getOrUndefined(Option.map(Array.findFirst(runs, (r) => r.code !== 0), (r) => `${r.cmd} exited ${r.code}`))

/**
 * The heap rows of the 100-node run, its drags on the heap fixture's own ten nodes: what four thousand drags keep once
 * warm, in cells of data and in kB, the kB a first hundred add (nearly all of it code the engine compiles once, so it
 * has no limit), and the rows no probe measures on the rewrite.
 */
const heapRows = (B: any, M: any): Array<Row> => {
  const heap = (key: string) => first(M?.heap?.rows, (x) => x.key === key)
  const kept = M?.heap?.kept
  const kind = kindOf(B.heap.kinds?.drags)
  return [
    judge("heap: four thousand drags, cells of data kept", kept?.moreCells, "cells", B.heap.kept.cells, { kind }),
    judge("heap: four thousand drags, kB kept", kept?.moreKB, "kB", B.heap.kept.kB, { kind }),
    judge("heap: a hundred drags, kB held (first pass)", heap("drags")?.moreKB, "kB", undefined, {
      note: "compiled code, nearly all of it"
    }),
    ...Array.map(["diagrams", "measures"], (key) =>
      unheld(
        `heap: ${key}, kB held (first pass)`,
        "kB",
        B.heap.kB[key],
        "no probe measures it on the rewrite: the drag probe runs drags only, and probes/rewrite.ts reports heap unsupported"
      )),
    ...Array.map(["diagrams", "measures"], (key) =>
      unheld(
        `heap: ${key}, kB held (steady, second pass)`,
        "kB",
        B.heap.steadyKB[key],
        "the yardstick has no second pass"
      ))
  ]
}

/** A drag run's measures (`measures` of measure.ts's JSON) on a chain of `nodes`: a node's and a line's moves. */
export const dragRows = (B: any, nodes: number, M: any): Array<Row> => {
  const row = nodes === 100 ? B.drag : B.drag.at500
  const kinds = B.drag.kinds as Readonly<Record<string, string>>
  const kind = (key: string) => (nodes === 100 ? kinds[key] : kinds["at500"])
  const moves = Array.flatMap(["a node", "a line"], (what) => {
    const r = first(M?.drag?.rows, (x) => String.startsWith(`${x.input}`, `move ${what}`))
    const at = `drag ${what}, ${nodes} nodes`
    return [
      time(`${at}: start (first feedback)`, r?.startMs, row.start, kind("start")),
      time(`${at}: start p95`, r?.p95?.startMs?.p95, row.startP95, kind("startP95")),
      time(`${at}: a step`, r?.stepMs, row.step, kind("step")),
      time(`${at}: a frame, p95`, r?.p95?.frameMs?.p95, row.frameP95, kind("frameP95")),
      judge(`${at}: the worst frame`, r?.worstFrameMs, "ms", row.worstFrame, {
        kind: kindOf(kind("worstFrame")),
        note: "a frame's limit"
      })
    ]
  })
  return nodes === 100 ? [...moves, ...heapRows(B, M)] : moves
}

/** Drag and heap on the drag algebra's probe: a chain of 100 nodes (drag, heap) and of 500 (drag). */
export const drag = Effect.fn("bench/release/drag")(function*(options: Options) {
  const path = yield* Path.Path
  const each = yield* Effect.forEach(SIZES, (nodes) =>
    Effect.gen(function*() {
      const out = path.join(options.dir, `drag-${nodes}.json`)
      const measures = nodes === 100 ? "drag,heap" : "drag"
      const cmd = measureCmd(options, "bench/probes/drag-algebra.ts", measures, out, "bench/configs/rewrite.json")
      const ran = yield* spawn(options, "drag", cmd, { DRAG_MODEL: "chain", DRAG_NODES: `${nodes}` })
      const run = yield* readJson(out)
      return { ran, artifact: options.rel(out), rows: dragRows(options.budgets, nodes, run?.measures) }
    }), { concurrency: 1 })
  const runs = Array.map(each, (e) => e.ran)
  return {
    rows: Array.flatMap(each, (e) => e.rows),
    runs,
    artifacts: Array.map(each, (e) => e.artifact),
    failed: failedOf(runs)
  } satisfies Result
})

/** The 100-node chain's rows behind the pointer: the longest wait, render work until drawn, and what a drag holds. */
const behind100 = (B: any, r: any): Array<Row> => {
  const k = B.drag.kinds
  const b = B.drag.behind
  const at = "a line's end, 100 nodes"
  return [
    judge(`behind ${at}: the longest wait between frames`, r?.stretchMs?.max, "ms", b.stretchMs, {
      kind: kindOf(k["behind.stretchMs"]),
      note: "a frame's limit"
    }),
    time(
      `behind ${at}: render work until the 8 nearest are drawn`,
      r?.readyMs?.near8,
      b.nearReadyMs,
      k["behind.nearReadyMs"],
      2,
      r === undefined
        ? undefined
        : `${r.readyRenders.near8} of ${r.readyRenders.all} renders; open by the user's ruling U-near8-open`
    ),
    time(`behind ${at}: render work until every state is drawn`, r?.readyMs?.all, b.allReadyMs, k["behind.allReadyMs"]),
    judge(`behind ${at}: kB one drag holds`, r?.heldKB, "kB", b.heldKB, { kind: kindOf(k["behind.heldKB"]) })
  ]
}

/** The 500-node chain's rows: the longest wait against its target, the rest with no row to be held to. */
const behind500 = (B: any, r: any): Array<Row> => {
  const at = "a line's end, 500 nodes"
  const wait = judge(
    `behind ${at}: the longest wait between frames`,
    r?.stretchMs?.max,
    "ms",
    B.drag.behind.stretchMsAt500,
    {
      kind: kindOf(B.drag.kinds["behind.stretchMsAt500"]),
      note: "a frame's limit"
    }
  )
  if (r === undefined) return [wait]
  return [
    wait,
    judge(`behind ${at}: render work until the 8 nearest are drawn`, r.readyMs.near8, "ms", undefined, {
      note: `${r.readyRenders.near8} of ${r.readyRenders.all} renders; no row at 500 nodes`
    }),
    judge(`behind ${at}: kB one drag holds`, r.heldKB, "kB", undefined, { note: "no row at 500 nodes" })
  ]
}

/** behind.ts's JSON line on a chain of `nodes` (undefined when it printed none) against budgets.json. */
export const behindRows = (B: any, nodes: number, r: any): Array<Row> =>
  nodes === 100 ? behind100(B, r) : behind500(B, r)

/** What runs behind the pointer: bench/behind.ts on a line's end (a node of the chain has no moves). */
export const behind = Effect.fn("bench/release/behind")(function*(options: Options) {
  const each = yield* Effect.forEach(SIZES, (nodes) =>
    Effect.gen(function*() {
      const ran = yield* spawn(options, "behind", [
        options.bun,
        "--conditions=@effect-diagram/source",
        "bench/behind.ts",
        `${nodes}`,
        "chain",
        "line"
      ])
      return { ran, rows: behindRows(options.budgets, nodes, yield* jsonLine(ran.text)) }
    }), { concurrency: 1 })
  const runs = Array.map(each, (e) => e.ran)
  return { rows: Array.flatMap(each, (e) => e.rows), runs, failed: failedOf(runs) } satisfies Result
})
