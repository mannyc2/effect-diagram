/**
 * heap: bench/heap.ts `held()`, bun:jsc's heap size settled (the least of the fixture's readings, each after a full GC)
 * before and after the fixture's works; and what a thousand drags keep, in cells of data. Plain: it runs inside the
 * runner's measured process.
 */
// pattern-exception: PAT-04 — the heap measure's works and readings, inside the runner's measured process (bench: measure.ts heap; no harness code inside a measurement)
import { probeOf } from "../context.ts"
import { type Run, timedLoad } from "./run.ts"

/** The heap's cells that the engine makes of code, not the program of data: it goes on compiling for hundreds of drags. */
const CODE = /CodeBlock|Executable|Structure|SymbolTable|PropertyTable|RareData|Butterfly|Module/

/** What drags keep: over how many, the least of how many readings, each after a few small ones. */
const KEPT = { times: 1000, readings: 10, few: 4 }

export const measureHeap = async ({ ctx, fixture, spec }: Run) => {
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
  /**
   * How many cells of data the heap holds: the least of the readings, each after a few works on little. The engine may
   * still hold the last few drawings when it is read, so those are small; what a work keeps is in every reading.
   */
  const cells = async (little: (index: number) => void | Promise<void>) => {
    let least = Infinity
    for (let reading = 0; reading < KEPT.readings; reading++) {
      for (let index = 0; index < KEPT.few; index++) await little(index)
      await new Promise((resolve) => setTimeout(resolve, 0))
      Bun.gc(true)
      const counts = heapStats().objectTypeCounts
      let data = 0
      for (const kind in counts) if (!CODE.test(kind)) data += counts[kind] ?? 0
      least = Math.min(least, data)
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
  const drags = work.drags()
  const rows = [
    await held("diagrams", w.diagrams.input, w.diagrams.warm, w.diagrams.times, work.diagrams()),
    await held("measures", w.measures.input, w.measures.warm, w.measures.times, work.measures()),
    await held("drags", w.drags.input, w.drags.warm, w.drags.times, drags)
  ]
  const little = work.littleDrags?.()
  if (little === undefined) return { status: "ok", loadMs, rows, note: probe.notes?.heap }
  const before = await cells(little)
  for (let index = 0; index < KEPT.times; index++) await drags(w.drags.warm + w.drags.times + index)
  const kept = { ...KEPT, beforeCells: before, moreCells: (await cells(little)) - before }
  return { status: "ok", loadMs, rows, kept, note: probe.notes?.heap }
}
