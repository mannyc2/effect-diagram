/**
 * One in-process probe measure, in a process of its own (measure.ts spawns one per measure, so no measure's
 * garbage, JIT state or loaded modules are in another's numbers, as today's bench/run.ts ran heap.ts on its own):
 *
 *   bun [--conditions=<source>] lib/runner.ts <spec.json>
 *   node [--conditions=<source>] [--expose-gc] lib/runner.ts <spec.json>     (hot rows on node, allocation)
 *
 * spec: { measure: "layout" | "drag" | "heap" | "elements" | "typeDraw" | "hot" | "motion", probe, run (lib/context.ts RunSpec),
 * fixtures (dir), quick, out, op? (hot), types? (typeDraw filter), warm? (typeDraw warm rule) }. Writes one JSON
 * result to `out`. The timing loops are today's bench's, ported from research/baseline/lib/runner.ts:
 * layout = bench/run.ts `inTurn` (warm min(10, runs) calls, then `runs` timed, median with the two middles averaged),
 * on one prepared graph and fresh, then with `alloc` (node) the bytes one layout of a fresh graph allocates;
 * drag = bench/drag.ts `time()` (upper median), then s1's p95.ts percentiles;
 * heap = bench/heap.ts `held()`; elements = bench/ui/elements.ts's counting and totals; typeDraw = the first call,
 * the early calls (the quick probe's 7 after 2 warm), the baseline's 30 after 5 warm, and the warm rule (2,000 after
 * 200); hot = r5's prof/hot.ts (median of `runs` after `warm`, fresh inputs made before timing where r5 says so);
 * motion = s4's morph-bench.ts (research/spikes/s4-charts-morph) on flowchart morphs: the fixture re-formed and
 * edited, and graphs.json's 20-node graph re-formed (73 marks or so, the size of s4's chart morphs); and, once pie
 * and xychart are exported, s4's first chart morph: xychart-docs #0's bars to a pie of the same rows at 768 px.
 */
import * as fs from "node:fs"
import * as path from "node:path"
import type { Corpus, Graph, HotOp, Shown, Wraps } from "../probe.ts"
import { makeContext, probeOf, type RunSpec } from "./context.ts"

interface Spec {
  readonly measure: "layout" | "drag" | "heap" | "elements" | "typeDraw" | "hot" | "motion"
  readonly probe: string
  readonly run: RunSpec
  readonly fixtures: string
  readonly quick: boolean
  readonly out: string
  /** hot: which of r5's paths. */
  readonly op?: HotName
  /** hot and layout: also the bytes one op allocates (node with --expose-gc). */
  readonly alloc?: boolean
  /** typeDraw: only these types (today's names); absent, all 33. */
  readonly types?: ReadonlyArray<string>
  /** typeDraw: run the warm rule (2,000 calls after 200); default true unless quick. */
  readonly warm?: boolean
}

type HotName = "check" | "draw" | "paint" | "textWraps" | "boardFirstHtml" | "parse"

/** An Error a probe throws when the modules a measure needs do not exist yet. */
const isUnsupported = (error: unknown): error is Error => error instanceof Error && error.name === "Unsupported"
const why = (error: unknown): string => String((error as Error)?.message ?? error).slice(0, 500)

const spec: Spec = JSON.parse(fs.readFileSync(process.argv[2]!, "utf8"))
const fixture = (name: string): any => JSON.parse(fs.readFileSync(path.join(spec.fixtures, name), "utf8"))
const write = (result: unknown): void => fs.writeFileSync(spec.out, `${JSON.stringify(result, null, 1)}\n`)

/** bench/run.ts's median: the middle, or the mean of the two middles. */
const median = (values: ReadonlyArray<number>): number => {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? (sorted[middle] ?? 0) : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
}

/** bench/drag.ts's median: the upper middle. */
const upperMedian = (values: ReadonlyArray<number>): number => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)] ?? NaN
}

/** Spread of the runs, for the noise column: quartiles by nearest rank, min and max. */
const spread = (values: ReadonlyArray<number>) => {
  const sorted = [...values].sort((a, b) => a - b)
  const at = (q: number): number =>
    sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))] ?? NaN
  return {
    n: sorted.length,
    min: sorted[0] ?? NaN,
    p25: at(0.25),
    p75: at(0.75),
    max: sorted[sorted.length - 1] ?? NaN
  }
}

/** bench/run.ts `inTurn` for one function: warm min(10, runs) calls, then `runs` timed calls. */
const inTurn = (runs: number, fn: () => unknown): Array<number> => {
  for (let warm = 0; warm < Math.min(10, runs); warm++) fn()
  const times: Array<number> = []
  for (let run = 0; run < runs; run++) {
    const started = performance.now()
    fn()
    times.push(performance.now() - started)
  }
  return times
}

/** A random graph of graphs.json: the layout measure's sizes. */
type RandomGraph = { readonly nodes: number; readonly groups: number; readonly diagram: Graph }

/** bench/budgets.json at 9fed63dc: layout runs per size, and the stress graphs' runs. Fixed for every worktree. */
const LAYOUT_RUNS: Readonly<Record<string, number>> = { 8: 200, 20: 120, 50: 60, 100: 30, 200: 20 }
const STRESS_RUNS = 3
const TYPE_RUNS = { warm: 5, runs: 30 }
/** s4's morph bench: the transition made 30 times (the median: setup), then passes of 120 frames over 600 ms. */
const MORPH = { duration: 600, frames: 120, setups: 30, warm: 5, passes: 15 }
const QUICK_MORPH = { duration: 600, frames: 120, setups: 10, warm: 2, passes: 5 }

/** A graphs.json graph as Mermaid flowchart text: each group a subgraph holding its nodes and its child groups. */
const mermaidOf = (graph: Graph): string => {
  const inside = (parent: string | undefined, indent: string): Array<string> => [
    ...(graph.groups ?? []).filter((g) => g.group === parent).flatMap((g) => [
      `${indent}subgraph ${g.id}[${g.label ?? g.id}]`,
      ...inside(g.id, `${indent}  `),
      `${indent}end`
    ]),
    ...graph.nodes.filter((n) => n.group === parent).map((n) => `${indent}${n.id}[${n.label}]`)
  ]
  const edges = graph.edges.map((e) => `  ${e.from} -->${e.label === undefined ? "" : `|${e.label}|`} ${e.to}`)
  return ["flowchart TB", ...inside(undefined, "  "), ...edges].join("\n")
}
const QUICK_TYPE_RUNS = { warm: 2, runs: 7 }

const timedLoad = async <A>(load: () => Promise<A>): Promise<{ value: A; ms: number }> => {
  const started = performance.now()
  const value = await load()
  return { value, ms: performance.now() - started }
}

/** bench/run.ts `inTurn` on fresh inputs: each call (warm ones too) gets its own thunk, prepared before timing. */
const inTurnFresh = (runs: number, prepare: () => () => unknown): Array<number> => {
  const warm = Math.min(10, runs)
  const thunks = Array.from({ length: warm + runs }, prepare)
  for (let at = 0; at < warm; at++) thunks[at]!()
  const times: Array<number> = []
  for (let at = warm; at < warm + runs; at++) {
    const started = performance.now()
    thunks[at]!()
    times.push(performance.now() - started)
  }
  return times
}

/** Percentiles by nearest rank, as s1's p95.ts takes them. */
const pct = (values: ReadonlyArray<number>) => {
  const sorted = [...values].sort((a, b) => a - b)
  const at = (q: number): number =>
    sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))] ?? NaN
  return { n: sorted.length, p50: at(0.5), p95: at(0.95), p99: at(0.99), max: sorted[sorted.length - 1] ?? NaN }
}

/** The drag percentiles' plan: s1's ab-drag (200 presses, 20 runs of the fixture's 40 moves). */
const P95 = { presses: 200, runs: 20, warm: 10 }
const QUICK_P95 = { presses: 50, runs: 5, warm: 5 }

/** r5's runs and warm per path, and whether each op reads a fresh input (BUDGETS `hot.*.probe`). */
const HOT: Readonly<
  Record<HotName, { readonly runs: number; readonly warm: number; readonly fresh: boolean; readonly r5: string }>
> = {
  check: { runs: 15, warm: 3, fresh: true, r5: "check --fresh" },
  draw: { runs: 12, warm: 3, fresh: true, r5: "draw --fresh" },
  paint: { runs: 15, warm: 3, fresh: false, r5: "paint" },
  textWraps: { runs: 30, warm: 5, fresh: false, r5: "label-cold" },
  boardFirstHtml: { runs: 20, warm: 5, fresh: true, r5: "ssr-200 --fresh" },
  parse: { runs: 15, warm: 3, fresh: false, r5: "parse" }
}

/** r5's allocation reading: heapUsed across a window of ops in which no GC ran (node, --expose-gc). */
const allocated = async (op: HotOp, fresh: boolean): Promise<{ bytesPerOp: number; ops: number } | string> => {
  const gc = (globalThis as { gc?: () => void }).gc
  if (gc === undefined || typeof (globalThis as { Bun?: unknown }).Bun !== "undefined") return "needs node --expose-gc"
  const { PerformanceObserver } = await import("node:perf_hooks")
  const seen: Array<{ startTime: number }> = []
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) seen.push(entry)
  })
  observer.observe({ entryTypes: ["gc"] })
  let ops = 32
  for (let attempt = 0; attempt < 8; attempt++) {
    const inputs = Array.from({ length: ops }, () => (fresh ? op.input() : undefined))
    const same = fresh ? undefined : op.input()
    gc()
    gc()
    await new Promise((resolve) => setTimeout(resolve, 20))
    seen.length = 0
    const startedAt = performance.now()
    const before = process.memoryUsage().heapUsed
    for (let i = 0; i < ops; i++) op.run(fresh ? inputs[i] : same)
    const after = process.memoryUsage().heapUsed
    const endedAt = performance.now()
    await new Promise((resolve) => setTimeout(resolve, 50))
    const gcs = seen.filter((entry) => entry.startTime >= startedAt && entry.startTime <= endedAt).length
    if (gcs === 0 && after > before) {
      observer.disconnect()
      return { bytesPerOp: Math.round((after - before) / ops), ops }
    }
    ops = Math.max(1, Math.floor(ops / 4))
  }
  observer.disconnect()
  return "a GC ran in every window"
}

const measures = {
  layout: async () => {
    const probe = probeOf(await import(spec.probe))
    if (probe.layout === undefined) return { status: "unsupported" }
    const graphs = fixture("graphs.json")
    const { value: layout, ms: loadMs } = await timedLoad(() => probe.layout!(ctx))
    const random = (graphs.random as ReadonlyArray<RandomGraph>).map(
      ({ nodes, groups, diagram }) => {
        const full = LAYOUT_RUNS[String(nodes)] ?? 20
        const runs = spec.quick ? Math.max(5, Math.ceil(full / 4)) : full
        const times = inTurn(runs, layout(diagram))
        const fresh = inTurnFresh(runs, () => layout(structuredClone(diagram)))
        return {
          nodes,
          groups,
          edges: diagram.edges.length,
          runs,
          medianMs: median(times),
          spreadMs: spread(times),
          freshMedianMs: median(fresh),
          freshSpreadMs: spread(fresh)
        }
      }
    )
    // BUDGETS `time.allocMB`: what one layout of a fresh graph allocates once warm, r5's reading (node, --expose-gc).
    const alloc: Array<object> = []
    for (const { nodes, diagram } of spec.alloc === true ? graphs.random as ReadonlyArray<RandomGraph> : []) {
      const op: HotOp<Graph> = { input: () => structuredClone(diagram), run: (graph) => layout(graph)() }
      const got = await allocated(op as HotOp, true)
      alloc.push(typeof got === "string" ? { nodes, status: got } : { nodes, ...got, mb: got.bytesPerOp / 1e6 })
    }
    const stress = spec.quick || spec.alloc === true
      ? []
      : (graphs.stress as ReadonlyArray<{ name: string; diagram: Graph }>).map(({ name, diagram }) => {
        const times = inTurn(STRESS_RUNS, layout(diagram))
        return {
          name,
          nodes: diagram.nodes.length,
          edges: diagram.edges.length,
          runs: STRESS_RUNS,
          medianMs: median(times),
          spreadMs: spread(times)
        }
      })
    return {
      status: "ok",
      loadMs,
      random,
      stress,
      ...(spec.alloc === true ? { alloc } : {}),
      note: probe.notes?.layout
    }
  },

  drag: async () => {
    const probe = probeOf(await import(spec.probe))
    if (probe.drag === undefined) return { status: "unsupported" }
    const drag = fixture("drag.json")
    const RUNS: number = spec.quick ? 3 : drag.runs
    const MOVES: number = drag.moves
    const { value: make, ms: loadMs } = await timedLoad(() => probe.drag!(ctx))
    const rows = (drag.presses as ReadonlyArray<{ name: string; part: any; by: { x: number; y: number } }>).map(
      ({ name, part, by }) => {
        const subject = make(drag.diagram as Graph, part)
        const from = subject.from
        subject.press()
        const starts: Array<number> = []
        const steps: Array<number> = []
        const frames: Array<number> = []
        let candidates = 0
        for (let run = 0; run < RUNS; run++) {
          const begun = performance.now()
          const held = subject.press()
          starts.push(performance.now() - begun)
          candidates = subject.candidates(held)
        }
        const prepared: Array<number> = []
        if (subject.prepared !== undefined) {
          for (let run = 0; run < RUNS; run++) {
            const pressNow = subject.prepared()
            const begun = performance.now()
            pressNow()
            prepared.push(performance.now() - begun)
          }
        }
        for (let run = 0; run < RUNS; run++) {
          let held = subject.press()
          for (let index = 1; index <= MOVES; index++) {
            const pointer = { x: from.x + by.x * (index / MOVES), y: from.y + by.y * (index / MOVES) }
            const moved0 = performance.now()
            const moved = subject.move(held, pointer)
            const moved1 = performance.now()
            subject.preview?.(moved)
            const moved2 = performance.now()
            steps.push(moved1 - moved0)
            frames.push(moved2 - moved0)
            held = subject.next(moved)
          }
        }
        // s1's p95.ts: warm presses, then `presses` fresh starts timed, then `runs` drags of the fixture's moves.
        const plan = spec.quick ? QUICK_P95 : P95
        for (let i = 0; i < plan.warm; i++) subject.press()
        const p95Starts: Array<number> = []
        for (let i = 0; i < plan.presses; i++) {
          const begun = performance.now()
          subject.press()
          p95Starts.push(performance.now() - begun)
        }
        const p95Steps: Array<number> = []
        const p95Frames: Array<number> = []
        for (let run = 0; run < plan.runs; run++) {
          let held = subject.press()
          for (let index = 1; index <= MOVES; index++) {
            const pointer = { x: from.x + by.x * (index / MOVES), y: from.y + by.y * (index / MOVES) }
            const t0 = performance.now()
            const moved = subject.move(held, pointer)
            const t1 = performance.now()
            subject.preview?.(moved)
            const t2 = performance.now()
            p95Steps.push(t1 - t0)
            p95Frames.push(t2 - t0)
            held = subject.next(moved)
          }
        }
        return {
          input: name,
          candidates,
          runs: RUNS,
          moves: MOVES,
          startMs: upperMedian(starts),
          preparedMs: prepared.length === 0 ? null : upperMedian(prepared),
          stepMs: upperMedian(steps),
          frameMs: subject.preview === undefined ? null : upperMedian(frames),
          worstFrameMs: subject.preview === undefined ? null : Math.max(...frames),
          spread: { startMs: spread(starts), stepMs: spread(steps) },
          p95: {
            presses: plan.presses,
            runs: plan.runs,
            startMs: pct(p95Starts),
            stepMs: pct(p95Steps),
            frameMs: subject.preview === undefined ? null : pct(p95Frames)
          }
        }
      }
    )
    return { status: "ok", loadMs, rows, note: probe.notes?.drag }
  },

  heap: async () => {
    if (spec.run.runtime !== "bun") return { status: "unsupported", reason: "the heap reading is bun:jsc's" }
    const probe = probeOf(await import(spec.probe))
    if (probe.heap === undefined) return { status: "unsupported" }
    const { heapStats } = await import("bun:jsc")
    const heap = fixture("heap.json")
    const READINGS: number = heap.readings
    const settled = async (): Promise<number> => {
      let least = Infinity
      for (let reading = 0; reading < READINGS; reading++) {
        await new Promise((resolve) => setTimeout(resolve, 0))
        Bun.gc(true)
        least = Math.min(least, heapStats().heapSize)
      }
      return least
    }
    const held = async (
      key: string,
      input: string,
      warm: number,
      times: number,
      work: (index: number) => void | Promise<void>
    ) => {
      // A work on the event loop is waited for, one at a time; a synchronous one runs straight through, as before.
      const each = async (from: number, count: number) => {
        for (let index = from; index < from + count; index++) {
          const pending = work(index)
          if (pending !== undefined) await pending
        }
      }
      await each(0, warm)
      const before = await settled()
      const began = performance.now()
      await each(warm, times)
      const ms = performance.now() - began
      const after = await settled()
      return {
        key,
        input,
        warm,
        times,
        beforeBytes: before,
        afterBytes: after,
        moreKB: (after - before) / 1000,
        workMs: ms
      }
    }
    const { value: make, ms: loadMs } = await timedLoad(() => probe.heap!(ctx))
    const work = make({ flow: heap.flow, steps: heap.steps, feeds: heap.feeds, rooms: heap.rooms })
    const w = heap.work
    const rows = [
      await held("diagrams", w.diagrams.input, w.diagrams.warm, w.diagrams.times, work.diagrams()),
      await held("measures", w.measures.input, w.measures.warm, w.measures.times, work.measures()),
      await held("drags", w.drags.input, w.drags.warm, w.drags.times, work.drags())
    ]
    return { status: "ok", loadMs, rows, note: probe.notes?.heap }
  },

  elements: async () => {
    const probe = probeOf(await import(spec.probe))
    if (probe.elements === undefined) return { status: "unsupported" }
    const els = fixture("elements.json")
    const corpus = fixture("corpus.json")
    const started = performance.now()
    const { value: e, ms: loadMs } = await timedLoad(() => probe.elements!(ctx))
    type Counted = { bytes: number; elements: number }
    const count = (html: string): Counted => ({
      bytes: Buffer.byteLength(html),
      elements: (html.match(/<[a-zA-Z]/g) ?? []).length
    })
    type Item = {
      name: string
      shipped: Counted
      form: Counted
      readings: number
      shifts: ReadonlyArray<string>
      refits: ReadonlyArray<number>
    }
    const measured: Array<Item> = []
    const skipped: Array<string> = []
    const take = (name: string, shown: Shown | undefined): void => {
      if (shown === undefined) {
        skipped.push(name)
        return
      }
      const shipped = count(shown.shipped)
      const forms = (shown.forms ?? [shown.shipped]).map(count)
      const form = forms.reduce((best, next) => (next.bytes > best.bytes ? next : best))
      measured.push({
        name,
        shipped,
        form,
        readings: shown.readings ?? 0,
        shifts: (shown.shifts ?? []).map((s) => `${name} ${s}`),
        refits: shown.refits ?? []
      })
    }
    for (const { name, diagram } of els.kace as ReadonlyArray<{ name: string; diagram: any }>) {
      take(name, e.board(diagram))
    }
    ;(corpus.files[els.boards] as ReadonlyArray<string>).forEach((text, index) =>
      take(`flowchart ${index}`, e.boardFromMermaid(text))
    )
    const others = Object.keys(corpus.files).filter((file) => file.endsWith("-docs.json") && file !== els.boards).sort()
    for (const file of others) {
      ;(corpus.files[file] as ReadonlyArray<string>).forEach((text, index) =>
        take(`${file.replace("-docs.json", "")} ${index}`, e.figure(text))
      )
    }
    const total = (pick: (item: Item) => Counted): Counted =>
      measured.reduce(
        (sum, item) => ({ bytes: sum.bytes + pick(item).bytes, elements: sum.elements + pick(item).elements }),
        { bytes: 0, elements: 0 }
      )
    const ratioOf = (item: Item): number =>
      Math.max(item.shipped.bytes / item.form.bytes, item.shipped.elements / item.form.elements)
    const over = measured.filter((item) => ratioOf(item) > els.ratio + 0.005).map((item) => ({
      name: item.name,
      ratio: Number(ratioOf(item).toFixed(3))
    }))
    const boards = measured.filter((item) => item.readings > 0)
    const rooms = [els.rooms.desk, els.rooms.tablet, els.rooms.phone] as ReadonlyArray<number>
    const byKind = (prefix: (name: string) => boolean) => {
      const items = measured.filter((item) => prefix(item.name))
      return {
        examples: items.length,
        ...items.reduce(
          (sum, item) => ({ bytes: sum.bytes + item.shipped.bytes, elements: sum.elements + item.shipped.elements }),
          { bytes: 0, elements: 0 }
        )
      }
    }
    return {
      status: "ok",
      loadMs,
      wallMs: performance.now() - started,
      examples: measured.length,
      skipped,
      shipped: total((item) => item.shipped),
      oneForm: total((item) => item.form),
      overRatio: over,
      readings: measured.reduce((sum, item) => sum + item.readings, 0),
      shifts: measured.flatMap((item) => item.shifts),
      boards: boards.length,
      refits: Object.fromEntries(
        rooms.map((room) => [String(room), boards.filter((item) => item.refits.includes(room)).length])
      ),
      split: {
        kace: byKind((name) => name.startsWith("kace ")),
        flowcharts: byKind((name) => name.startsWith("flowchart ")),
        figures: byKind((name) => !name.startsWith("kace ") && !name.startsWith("flowchart "))
      },
      note: probe.notes?.elements
    }
  },

  typeDraw: async () => {
    const probe = probeOf(await import(spec.probe))
    if (probe.typeDraw === undefined) return { status: "unsupported" }
    const types = fixture("types.json")
    const plan = spec.quick ? QUICK_TYPE_RUNS : TYPE_RUNS
    const warmRule = spec.warm ?? !spec.quick
    const { value: make, ms: loadMs } = await timedLoad(() => probe.typeDraw!(ctx))
    const wanted = (types.types as ReadonlyArray<any>).filter((type) =>
      spec.types === undefined || spec.types.includes(type.name)
    )
    const rows = wanted.map((type) => {
      const row = {
        type: type.name,
        module: type.module,
        fixture: `${type.fixture.file}#${type.fixture.index}`,
        lines: type.fixture.lines
      }
      try {
        const fn = make(type.name, type.fixture.mermaid)
        const first0 = performance.now()
        const svg = fn()
        const firstMs = performance.now() - first0
        if (typeof svg !== "string" || !svg.trimStart().startsWith("<svg")) {
          throw new Error("the draw returned no SVG string")
        }
        // Calls 2 to 36, each timed: the quick probe's early calls are 4 to 10 (2 warm, 7 timed after the first),
        // the baseline's median is 7 to 36 (5 warm, 30 timed after the first). Quick runs stop after the early calls.
        const calls: Array<number> = []
        const last = spec.quick ? 1 + QUICK_TYPE_RUNS.warm + QUICK_TYPE_RUNS.runs : 1 + TYPE_RUNS.warm + TYPE_RUNS.runs
        for (let call = 2; call <= last; call++) {
          const started = performance.now()
          fn()
          calls.push(performance.now() - started)
        }
        const early = calls.slice(QUICK_TYPE_RUNS.warm, QUICK_TYPE_RUNS.warm + QUICK_TYPE_RUNS.runs)
        const times = spec.quick ? early : calls.slice(TYPE_RUNS.warm, TYPE_RUNS.warm + TYPE_RUNS.runs)
        let warmMs: number | null = null
        if (warmRule) {
          for (let w = 0; w < 200; w++) fn()
          const warm: Array<number> = []
          for (let run = 0; run < 2000; run++) {
            const started = performance.now()
            fn()
            warm.push(performance.now() - started)
          }
          warmMs = median(warm)
        }
        return {
          ...row,
          status: "ok",
          svgBytes: Buffer.byteLength(svg),
          firstMs,
          earlyMs: median(early),
          runs: plan.runs,
          medianMs: median(times),
          spreadMs: spread(times),
          warmMs
        }
      } catch (error) {
        return { ...row, status: isUnsupported(error) ? "unsupported" : "failed", error: why(error) }
      }
    })
    return {
      status: rows.length > 0 && rows.every((r: any) => r.status === "unsupported") ? "unsupported" : "ok",
      loadMs,
      warm: plan.warm,
      warmRule: warmRule ? "median of 2,000 calls after 200 warm" : null,
      rows,
      note: probe.notes?.typeDraw
    }
  },

  hot: async () => {
    const probe = probeOf(await import(spec.probe))
    const name = spec.op
    if (name === undefined || !(name in HOT)) return { status: "failed", error: `no hot path named ${String(name)}` }
    if (probe.hot === undefined) return { status: "unsupported" }
    const plan = HOT[name]
    const { value: hot, ms: loadMs } = await timedLoad(() => probe.hot!(ctx))
    const make = hot[name] as ((input: any) => HotOp | Promise<HotOp>) | undefined
    if (make === undefined) return { status: "unsupported", reason: `the probe has no hot.${name}` }
    const setup0 = performance.now()
    const input = name === "boardFirstHtml"
      ? (fixture("graphs.json").random as ReadonlyArray<{ nodes: number; diagram: Graph }>).find((g) =>
        g.nodes === 200
      )!.diagram
      : name === "textWraps"
      ? (fixture("wraps.json") as Wraps)
      : (fixture("corpus.json") as Corpus)
    const op = await make(input)
    const runs = spec.quick ? Math.max(3, Math.ceil(plan.runs / 3)) : plan.runs
    const total = plan.warm + runs
    const same = op.input()
    const inputs = plan.fresh ? Array.from({ length: total }, () => op.input()) : []
    const setupMs = performance.now() - setup0
    for (let i = 0; i < plan.warm; i++) op.run(plan.fresh ? inputs[i] : same)
    const times: Array<number> = []
    for (let i = plan.warm; i < total; i++) {
      const input = plan.fresh ? inputs[i] : same
      const started = performance.now()
      op.run(input)
      times.push(performance.now() - started)
    }
    inputs.length = 0
    return {
      status: "ok",
      op: name,
      r5: plan.r5,
      fresh: plan.fresh,
      loadMs,
      setupMs,
      items: op.items ?? null,
      runs,
      warm: plan.warm,
      // r5's quantile(sorted, 0.5): the upper middle for an even count, as BUDGETS `hot.*.today` were read.
      medianMs: upperMedian(times),
      spreadMs: spread(times),
      ...(spec.alloc ? { alloc: await allocated(op, plan.fresh) } : {}),
      note: probe.notes?.hot
    }
  },

  /**
   * BUDGETS `motion`: per case, the setup (the median of the transition made `setups` times), then `warm` and
   * `passes` timed passes of `frames` frames spread over the duration, each pass's mean frame time, and the median of
   * the passes: the frame alone, then written as SVG.
   */
  motion: async () => {
    const probe = probeOf(await import(spec.probe))
    if (probe.motion === undefined) return { status: "unsupported" }
    const { value: morph, ms: loadMs } = await timedLoad(() => probe.motion!(ctx))
    const types = fixture("types.json").types as ReadonlyArray<{ name: string; fixture: { mermaid: string } }>
    const flowchart = types.find((t) => t.name === "flowchart")!.fixture.mermaid
    const edited = flowchart.replace("  Orders --> DB", "  Orders --> Queue[Message queue]\n  Queue --> DB")
    if (edited === flowchart) throw new Error("the flowchart fixture has no `Orders --> DB` line to edit")
    const random = fixture("graphs.json").random as ReadonlyArray<RandomGraph>
    const twenty = mermaidOf(random.find((g) => g.nodes === 20)!.diagram)
    // s4's first chart morph: the corpus's first XY chart (12 months, bars and a line) to a pie of its bars.
    const sales: string = (fixture("corpus.json") as Corpus).files["xychart-docs.json"]?.[0] ?? ""
    const [months, values] = [/x-axis \[([^\]]*)\]/, /bar \[([^\]]*)\]/].map((re) =>
      (re.exec(sales)?.[1] ?? "").split(",").map((s) => s.trim())
    )
    const slices = `pie title Sales Revenue\n${(months ?? []).map((m, i) => `  "${m}" : ${values?.[i]}`).join("\n")}`
    const charts = ctx.has("./types/pie/mermaid") && ctx.has("./types/xychart/mermaid") && sales !== ""
    const cases: ReadonlyArray<{ name: string; from: readonly [string, number]; to: readonly [string, number] }> = [
      { name: "flowchart fixture, wide to rail (1440 to 390 px)", from: [flowchart, 1440], to: [flowchart, 390] },
      { name: "flowchart fixture at 768 px, a queue put before DB", from: [flowchart, 768], to: [edited, 768] },
      { name: "graphs.json's 20-node graph, wide to rail (1440 to 390 px)", from: [twenty, 1440], to: [twenty, 390] },
      ...(charts
        ? [{ name: "xychart-docs #0's bars to their pie at 768 px", from: [sales, 768], to: [slices, 768] }] as const
        : [])
    ]
    const plan = spec.quick ? QUICK_MORPH : MORPH
    const rows = cases.map((c) => {
      const m = morph({ mermaid: c.from[0], width: c.from[1] }, { mermaid: c.to[0], width: c.to[1] })
      const setup = Array.from({ length: plan.setups }, () => {
        const started = performance.now()
        m.make(plan.duration)
        return performance.now() - started
      })
      const at = m.make(plan.duration)
      const times = Array.from({ length: plan.frames }, (_, i) => ((i + 0.5) * plan.duration) / plan.frames)
      const pass = (write: boolean): number => {
        let sink = 0
        const started = performance.now()
        for (const t of times) sink += write ? m.write(at(t)).length : m.marks(at(t))
        const ms = (performance.now() - started) / plan.frames
        if (sink === 0) throw new Error("the morph drew no frames")
        return ms
      }
      const passes = (write: boolean): Array<number> => {
        for (let i = 0; i < plan.warm; i++) pass(write)
        return Array.from({ length: plan.passes }, () => pass(write))
      }
      const [alone, written] = [passes(false), passes(true)]
      const mid = at(plan.duration / 2)
      return {
        case: c.name,
        marks: { from: m.marks(at(0)), to: m.marks(at(plan.duration)), mid: m.marks(mid) },
        setupMs: median(setup),
        atMs: median(alone),
        atSpreadMs: spread(alone),
        withWriteMs: median(written),
        withWriteSpreadMs: spread(written),
        svgBytesMid: m.write(mid).length
      }
    })
    return { status: "ok", loadMs, ...plan, rows, note: probe.notes?.motion }
  }
} as const

const ctx = makeContext(spec.run)
try {
  const result = await measures[spec.measure]()
  write({ measure: spec.measure, runtime: spec.run.runtime, from: spec.run.from, ...result })
  process.exit(0)
} catch (error) {
  if (isUnsupported(error)) {
    write({
      measure: spec.measure,
      runtime: spec.run.runtime,
      from: spec.run.from,
      status: "unsupported",
      reason: why(error)
    })
    process.exit(0)
  }
  write({ measure: spec.measure, status: "failed", error: String((error as Error)?.stack ?? error).slice(0, 4000) })
  process.exit(1)
}
