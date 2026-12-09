/** The headline numbers of a measure.ts run, by key: what report.ts tabulates and measure.ts prints at the end. */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as String from "effect/String"
import { formatMs } from "./md.ts"

// A run's measures, as measure.ts writes them: read field by field.
// oxlint-disable-next-line typescript/no-explicit-any
type Loose = any

const ok = (m: Loose): boolean => m !== undefined && m.status === "ok"

export interface Headline {
  readonly key: string
  readonly label: string
  readonly value: number | undefined
  readonly unit: string
  readonly lowerIsBetter: boolean
}

const row = (key: string, label: string, value: unknown, unit: string, lowerIsBetter = true): Headline => ({
  key,
  label,
  value: Predicate.isNumber(value) ? value : undefined,
  unit,
  lowerIsBetter
})

const loc = (m: Loose): ReadonlyArray<Headline> => [
  row("loc.src.code", "src code lines, all", m.allSrc?.code, "lines"),
  row("loc.hand.code", "src code lines, hand-written", m.handWrittenSrc?.code, "lines"),
  row("loc.src.total", "src total lines, all", m.allSrc?.total, "lines"),
  row("loc.test.code", "test code lines", m.groups?.test?.code, "lines"),
  row("loc.examples.code", "examples code lines", m.groups?.examples?.code, "lines")
]

const bytes = (m: Loose): ReadonlyArray<Headline> => [
  ...Array.map(
    Array.filter(
      m.rows as ReadonlyArray<Loose>,
      (r) =>
        r.outside === null && r.gzipped !== undefined && !String.endsWith(globalThis.String(r.name), "(whole entry)")
    ),
    (r) => row(`bytes.${r.name}`, `gzipped ${r.name}${r.kind === "fixture" ? " (page)" : ""}`, r.gzipped, "B")
  ),
  row("bytes.indexSum", "gzipped, sum of page rows (index)", m.indexSum?.gzipped, "B")
]

const exports = (m: Loose): ReadonlyArray<Headline> => {
  const root = Option.getOrUndefined(Array.findFirst(m.entries as ReadonlyArray<Loose>, (e) => e.subpath === "."))
  return [
    row("exports.root.flat", "public names at the root (namespaces opened)", root?.flat?.names, "names"),
    row("exports.total.flat", "public names, every entry (namespaces opened)", m.totals?.flat, "names"),
    row("exports.entries", "entries", m.totals?.entries, "entries")
  ]
}

const examples = (m: Loose): ReadonlyArray<Headline> => [
  row("examples.typesUsed", "types drawn by an example (direct)", m.typesUsed, "of 33", false),
  row("examples.files", "example files", m.files, "files", false)
]

const layout = (m: Loose): ReadonlyArray<Headline> => {
  const random = m.random as ReadonlyArray<Loose>
  return [
    ...Array.map(random, (r) => row(`layout.${r.nodes}`, `layout, ${r.nodes} nodes`, r.medianMs, "ms")),
    ...Array.map(
      Array.filter(random, (r) => r.freshMedianMs !== undefined),
      (r) => row(`layout.fresh.${r.nodes}`, `layout, ${r.nodes} nodes, fresh`, r.freshMedianMs, "ms")
    ),
    ...Array.map(
      Array.isArray(m.alloc) ? m.alloc as ReadonlyArray<Loose> : [],
      (r) => row(`layout.allocMB.${r.nodes}`, `layout, ${r.nodes} nodes, fresh, node MB allocated`, r.mb, "MB")
    )
  ]
}

const drag = (m: Loose): ReadonlyArray<Headline> =>
  Array.flatMap(m.rows as ReadonlyArray<Loose>, (r) => {
    const what = String.startsWith(r.input, "move a node") ? "node" : "line"
    return [
      row(`drag.${what}.start`, `drag ${what}, start (100 nodes)`, r.startMs, "ms"),
      row(`drag.${what}.step`, `drag ${what}, step`, r.stepMs, "ms"),
      ...(r.p95 === undefined ? [] : [
        row(`drag.${what}.startP95`, `drag ${what}, start p95`, r.p95.startMs?.p95, "ms"),
        row(`drag.${what}.stepP95`, `drag ${what}, step p95`, r.p95.stepMs?.p95, "ms"),
        row(`drag.${what}.frameP95`, `drag ${what}, frame p95`, r.p95.frameMs?.p95, "ms")
      ])
    ]
  })

const hot = (m: Loose): ReadonlyArray<Headline> =>
  Array.flatMap(m.rows as ReadonlyArray<Loose>, (r) => [
    ...(r.bun?.status === "ok" ? [row(`hot.${r.op}.bun`, `hot ${r.op}, bun`, r.bun.medianMs, "ms")] : []),
    ...(r.node?.status === "ok" ? [row(`hot.${r.op}.node`, `hot ${r.op}, node`, r.node.medianMs, "ms")] : [])
  ])

const motion = (m: Loose): ReadonlyArray<Headline> =>
  Array.flatMap(m.rows as ReadonlyArray<Loose>, (r, i) => [
    row(`motion.${i}.setup`, `morph setup, ${r.case}`, r.setupMs, "ms"),
    row(`motion.${i}.at`, `morph frame at(t), ${r.case}`, r.atMs, "ms"),
    row(`motion.${i}.withWrite`, `morph frame with Svg.write, ${r.case}`, r.withWriteMs, "ms")
  ])

const heap = (m: Loose): ReadonlyArray<Headline> =>
  Array.map(m.rows as ReadonlyArray<Loose>, (r) => row(`heap.${r.key}`, `heap growth, ${r.key}`, r.moreKB, "kB"))

const elements = (m: Loose): ReadonlyArray<Headline> => [
  row("elements.bytes", "board HTML, 530 examples", m.shipped?.bytes, "B"),
  row("elements.elements", "board elements, 530 examples", m.shipped?.elements, "el")
]

const first = (what: "firstDraw" | "firstBoard") => (m: Loose): ReadonlyArray<Headline> =>
  Array.map(
    Array.filter(m.modes as ReadonlyArray<Loose>, (mode) => mode.status === "ok"),
    (mode) =>
      row(`${what}.${mode.runtime}.${mode.from}`, `${what}, ${mode.runtime} from ${mode.from} (net)`, mode.netMs, "ms")
  )

const typeDraw = (m: Loose): ReadonlyArray<Headline> => {
  const good = Array.filter(m.rows as ReadonlyArray<Loose>, (r) => r.status === "ok")
  const sum = Number.sumAll(Array.map(good, (r): number => r.medianMs))
  return [
    row("typeDraw.sum", `typeDraw, sum of ${good.length} type medians`, sum, "ms"),
    ...Array.flatMap(["flowchart", "sequence", "gantt", "pie", "xychart"], (t) => {
      const found = Option.getOrUndefined(Array.findFirst(good, (r) => r.type === t))
      return [
        row(`typeDraw.${t}`, `typeDraw ${t}`, found?.medianMs, "ms"),
        ...(found?.warmMs != null ? [row(`typeDraw.${t}.warm`, `typeDraw ${t}, warm`, found.warmMs, "ms")] : [])
      ]
    })
  ]
}

const tests = (m: Loose): ReadonlyArray<Headline> => [
  row("tests.static", "test calls (static)", m.static?.calls, "calls", false),
  row("tests.run", "tests run (vitest count)", m.run?.counts?.tests, "tests", false),
  row("tests.failed", "tests failed", m.run?.counts?.failed, "tests"),
  row("tests.seconds", "test run wall time", m.run?.wallSeconds, "s")
]

const ready = (m: Loose): ReadonlyArray<Headline> => [row("ready.seconds", "ready, sum of stages", m.totalSeconds, "s")]

/** Each measure's headline rows, in the order the headline lists them. */
const SECTIONS: ReadonlyArray<readonly [string, (m: Loose) => ReadonlyArray<Headline>]> = [
  ["loc", loc],
  ["bytes", bytes],
  ["exports", exports],
  ["examples", examples],
  ["layout", layout],
  ["drag", drag],
  ["hot", hot],
  ["motion", motion],
  ["heap", heap],
  ["elements", elements],
  ["firstDraw", first("firstDraw")],
  ["firstBoard", first("firstBoard")],
  ["typeDraw", typeDraw],
  ["tests", tests],
  ["ready", ready]
]

export const headline = (r: Loose): Array<Headline> => {
  const m = r.measures ?? {}
  return Array.flatMap(SECTIONS, ([name, rows]) => (ok(m[name]) ? rows(m[name]) : []))
}

/** A headline value as text: milliseconds by size, other units with thousands separators. */
export const formatHeadline = (h: Pick<Headline, "unit">, v: number | undefined): string => {
  if (v === undefined) return "n/a"
  if (h.unit === "ms") return formatMs(v)
  const digits = h.unit === "MB" ? 3 : h.unit === "s" || h.unit === "kB" ? 1 : 0
  return `${v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })} ${h.unit}`
}
