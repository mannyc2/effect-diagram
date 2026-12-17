import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as String from "effect/String"
import * as Profiles from "../../src/dev/profiles.ts"

const frame = (functionName: string, url: string, lineNumber: number) => ({ functionName, url, lineNumber })

/**
 * A profile worked by hand. `main` calls `fib`, which calls itself, and `work`, which calls `main` again:
 *
 *   (root) 1 > main 2 > fib 3 > fib 4
 *                     > work 5 > main 6
 *
 * Six samples, in nodes 2 3 4 4 5 6, each lasting until the next (the last until the end, at 10 ms): 1, 2, 1, 3, 1
 * and 1 ms. So by node: main 2 has 1 ms, fib 3 has 2, fib 4 has 4, work 5 has 1 and main 6 has 1, 9 ms in all.
 */
const cpu = {
  nodes: [
    { id: 1, callFrame: frame("(root)", "", -1), hitCount: 0, children: [2] },
    { id: 2, callFrame: frame("main", "file:///repo/a.js", 0), hitCount: 1, children: [3, 5] },
    { id: 3, callFrame: frame("fib", "file:///repo/a.js", 10), hitCount: 1, children: [4] },
    { id: 4, callFrame: frame("fib", "file:///repo/a.js", 10), hitCount: 2 },
    {
      id: 5,
      callFrame: frame("work", "file:///repo/node_modules/.bun/dep@1.0.0/node_modules/dep/b.js", 5),
      children: [6]
    },
    { id: 6, callFrame: frame("main", "file:///repo/a.js", 0), hitCount: 1, children: [] }
  ],
  startTime: 0,
  endTime: 10_000,
  samples: [2, 3, 4, 4, 5, 6],
  timeDeltas: [1000, 1000, 2000, 1000, 3000, 1000]
}

const costs = (rows: ReadonlyArray<Profiles.Row>) =>
  Array.map(rows, (row) => [row.name, row.at, row.self, row.total, row.count] as const)

describe("profile summaries (src/dev/profiles.ts)", () => {
  it("gives a function its own samples, and its outermost call's subtree once", () => {
    const found = Profiles.top(Profiles.tallyCpu(cpu, "/repo"))
    expect([found.kind, found.unit, found.sum, found.samples, found.tree]).toEqual(["cpu", "ms", 9, 6, true])
    // fib: nodes 3 and 4 themselves (2 + 4); main: nodes 2 and 6 (1 + 1); the root has no sample and is left out.
    expect(costs(found.self)).toEqual([
      ["fib", "a.js:11", 6, 6, 2],
      ["main", "a.js:1", 2, 9, 2],
      ["work", "dep/b.js:6", 1, 2, 1]
    ])
    // main: node 2's subtree, all 9 ms, with node 6 under it not counted again; fib: node 3's subtree (2 + 4).
    expect(costs(found.inclusive)).toEqual([
      ["main", "a.js:1", 2, 9, 2],
      ["fib", "a.js:11", 6, 6, 2],
      ["work", "dep/b.js:6", 1, 2, 1]
    ])
  })

  it("keeps the functions that match, and as many as asked", () => {
    const tally = Profiles.tallyCpu(cpu, "/repo")
    expect(Array.map(Profiles.top(tally, 25, "dep/").self, (row) => row.name)).toEqual(["work"])
    expect(Array.map(Profiles.top(tally, 1).inclusive, (row) => row.name)).toEqual(["main"])
  })

  it("counts each hit as a millisecond when the profile has no times", () => {
    const { samples: _, timeDeltas: __, ...untimed } = cpu
    const found = Profiles.top(Profiles.tallyCpu(untimed))
    // Hit counts 1, 1, 2 and 1: main 2, fib 3; node 5 has none.
    expect(found.sum).toBe(5)
    expect(costs(found.self)).toEqual([
      ["fib", "/repo/a.js:11", 3, 3, 2],
      ["main", "/repo/a.js:1", 2, 5, 2]
    ])
  })

  it("sums several profiles of a kind, and refuses a mix", () => {
    const tally = Profiles.tallyCpu(cpu, "/repo")
    const both = Option.map(Profiles.merge([tally, tally]), (merged) => Profiles.top(merged))
    expect(Option.map(both, (found) => [found.sum, found.samples])).toEqual(Option.some([18, 12]))
    expect(Option.map(both, (found) => costs(found.inclusive)[0])).toEqual(Option.some(["main", "a.js:1", 4, 18, 4]))
    const heap = Profiles.tallyHeapSampling({ head: { callFrame: frame("(root)", "", -1), selfSize: 0, children: [] } })
    expect(Profiles.merge([tally, heap])).toEqual(Option.none())
    expect(Profiles.merge([])).toEqual(Option.none())
  })

  it("sums a sampling heap profile's bytes the same way", () => {
    const alloc = frame("alloc", "file:///repo/x.js", 0)
    const found = Profiles.top(Profiles.tallyHeapSampling({
      head: {
        callFrame: frame("(root)", "", -1),
        selfSize: 0,
        children: [
          { callFrame: alloc, selfSize: 100, children: [{ callFrame: alloc, selfSize: 50, children: [] }] },
          { callFrame: frame("", "file:///repo/y.js", 2), selfSize: 30, children: [] }
        ]
      }
    }, "/repo"))
    expect([found.kind, found.unit, found.sum, found.samples, found.tree]).toEqual(["heap", "bytes", 180, 3, true])
    expect(costs(found.inclusive)).toEqual([
      ["alloc", "x.js:1", 150, 150, 2],
      ["(anonymous)", "y.js:3", 30, 30, 1]
    ])
  })

  it("counts a heap snapshot's live objects by type and name, every string as one row", () => {
    const found = Profiles.top(Profiles.tallyHeapSnapshot({
      snapshot: { meta: { node_fields: ["type", "name", "id", "self_size"], node_types: [["object", "string"]] } },
      // Two `Scene` objects of 40 and 24 bytes, and two strings of 16 and 8.
      nodes: [0, 0, 1, 40, 1, 1, 2, 16, 0, 0, 3, 24, 1, 2, 4, 8],
      strings: ["Scene", "some text", "other text"]
    }))
    expect([found.sum, found.samples, found.tree, found.inclusive]).toEqual([88, 4, false, []])
    expect(costs(found.self)).toEqual([
      ["Scene (object)", "", 64, 64, 2],
      ["(string)", "", 24, 24, 2]
    ])
  })

  it("says a time in milliseconds and a size in binary units", () => {
    const lines = (found: Profiles.Top) => String.split(Profiles.format(found), "\n")
    expect(lines(Profiles.top(Profiles.tallyCpu(cpu, "/repo"), 1))).toEqual([
      "9.0 ms sampled in 6 samples",
      "top 1 by self time",
      "    66.7%       6.0 ms  fib  a.js:11",
      "top 1 by inclusive time",
      "   100.0%       9.0 ms  main  a.js:1"
    ])
    const alloc = (selfSize: number) => ({ callFrame: frame("alloc", "", -1), selfSize, children: [] })
    const heap = {
      head: { callFrame: frame("(root)", "", -1), selfSize: 0, children: [alloc(1536), alloc(3_145_728)] }
    }
    // 1536 B and 3 MiB in the one function: 3 147 264 B, which is 3.0 MiB to a tenth.
    expect(lines(Profiles.top(Profiles.tallyHeapSampling(heap)))[0]).toBe("3 MiB in 2 sampled frames")
    const small = { head: { callFrame: frame("(root)", "", -1), selfSize: 0, children: [alloc(1536)] } }
    expect(lines(Profiles.top(Profiles.tallyHeapSampling(small)))).toEqual([
      "1.5 KiB in 1 sampled frames",
      "top 1 by self size",
      "   100.0%      1.5 KiB  alloc",
      "top 1 by inclusive size",
      "   100.0%      1.5 KiB  alloc"
    ])
  })

  const cpuText = JSON.stringify(cpu)
  const heapText = JSON.stringify({ head: { callFrame: frame("f", "", 0), selfSize: 7, children: [] }, samples: [] })

  it.effect("reads a profile's text as the kind its fields say", () =>
    Effect.gen(function*() {
      const read = yield* Profiles.decode(cpuText)
      expect(Profiles.top(Profiles.tally(read, "/repo")).sum).toBe(9)
      const heap = yield* Profiles.decode(heapText)
      expect(Profiles.tally(heap)).toMatchObject({ kind: "heap", sum: 7, inclusive: true })
      const failed = yield* Effect.flip(Profiles.decode("{\"nodes\": 1}"))
      expect(failed._tag).toBe("SchemaError")
    }))
})
