/**
 * heap: bench/heap.ts `held()`, bun:jsc's heap size settled (the least of the fixture's readings, each after a full GC)
 * before and after the fixture's works. Plain: it runs inside the runner's measured process.
 */
// pattern-exception: PAT-04 — the heap measure's works and readings, inside the runner's measured process (bench: measure.ts heap; no harness code inside a measurement)
/* oxlint-disable effecttsgo/async-function, effecttsgo/new-promise, effecttsgo/global-timers */
import { probeOf } from "../context.ts"
import { type Run, timedLoad } from "./run.ts"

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
}
