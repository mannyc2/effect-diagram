/** The headline numbers of a measure.ts run, by key: what report.ts tabulates and measure.ts prints at the end. */
const ok = (m: any): boolean => m !== undefined && m.status === "ok"

export interface Headline {
  readonly key: string
  readonly label: string
  readonly value: number | undefined
  readonly unit: string
  readonly lowerIsBetter: boolean
}

export const headline = (r: any): Array<Headline> => {
  const m = r.measures ?? {}
  const rows: Array<Headline> = []
  const add = (key: string, label: string, value: unknown, unit: string, lowerIsBetter = true) =>
    rows.push({ key, label, value: typeof value === "number" ? value : undefined, unit, lowerIsBetter })
  if (ok(m.loc)) {
    add("loc.src.code", "src code lines, all", m.loc.allSrc?.code, "lines")
    add("loc.hand.code", "src code lines, hand-written", m.loc.handWrittenSrc?.code, "lines")
    add("loc.src.total", "src total lines, all", m.loc.allSrc?.total, "lines")
    add("loc.test.code", "test code lines", m.loc.groups?.test?.code, "lines")
    add("loc.examples.code", "examples code lines", m.loc.groups?.examples?.code, "lines")
  }
  if (ok(m.bytes)) {
    for (const row of m.bytes.rows) {
      if (row.outside === null && row.gzipped !== undefined && !String(row.name).endsWith("(whole entry)")) {
        add(`bytes.${row.name}`, `gzipped ${row.name}${row.kind === "fixture" ? " (page)" : ""}`, row.gzipped, "B")
      }
    }
    add("bytes.indexSum", "gzipped, sum of page rows (index)", m.bytes.indexSum?.gzipped, "B")
  }
  if (ok(m.exports)) {
    const root = m.exports.entries.find((e: any) => e.subpath === ".")
    add("exports.root.flat", "public names at the root (namespaces opened)", root?.flat?.names, "names")
    add("exports.total.flat", "public names, every entry (namespaces opened)", m.exports.totals?.flat, "names")
    add("exports.entries", "entries", m.exports.totals?.entries, "entries")
  }
  if (ok(m.examples)) {
    add("examples.typesUsed", "types drawn by an example (direct)", m.examples.typesUsed, "of 33", false)
    add("examples.files", "example files", m.examples.files, "files", false)
  }
  if (ok(m.layout)) {
    for (const row of m.layout.random) add(`layout.${row.nodes}`, `layout, ${row.nodes} nodes`, row.medianMs, "ms")
    for (const row of m.layout.random) {
      if (row.freshMedianMs !== undefined) {
        add(`layout.fresh.${row.nodes}`, `layout, ${row.nodes} nodes, fresh`, row.freshMedianMs, "ms")
      }
    }
    for (const row of Array.isArray(m.layout.alloc) ? m.layout.alloc : []) {
      add(`layout.allocMB.${row.nodes}`, `layout, ${row.nodes} nodes, fresh, node MB allocated`, row.mb, "MB")
    }
  }
  if (ok(m.drag)) {
    for (const row of m.drag.rows) {
      const what = row.input.startsWith("move a node") ? "node" : "line"
      add(`drag.${what}.start`, `drag ${what}, start (100 nodes)`, row.startMs, "ms")
      add(`drag.${what}.step`, `drag ${what}, step`, row.stepMs, "ms")
      if (row.p95 !== undefined) {
        add(`drag.${what}.startP95`, `drag ${what}, start p95`, row.p95.startMs?.p95, "ms")
        add(`drag.${what}.stepP95`, `drag ${what}, step p95`, row.p95.stepMs?.p95, "ms")
        add(`drag.${what}.frameP95`, `drag ${what}, frame p95`, row.p95.frameMs?.p95, "ms")
      }
    }
  }
  if (ok(m.hot)) {
    for (const row of m.hot.rows) {
      if (row.bun?.status === "ok") add(`hot.${row.op}.bun`, `hot ${row.op}, bun`, row.bun.medianMs, "ms")
      if (row.node?.status === "ok") add(`hot.${row.op}.node`, `hot ${row.op}, node`, row.node.medianMs, "ms")
    }
  }
  if (ok(m.motion)) {
    m.motion.rows.forEach((row: any, i: number) => {
      add(`motion.${i}.setup`, `morph setup, ${row.case}`, row.setupMs, "ms")
      add(`motion.${i}.at`, `morph frame at(t), ${row.case}`, row.atMs, "ms")
      add(`motion.${i}.withWrite`, `morph frame with Svg.write, ${row.case}`, row.withWriteMs, "ms")
    })
  }
  if (ok(m.heap)) { for (const row of m.heap.rows) add(`heap.${row.key}`, `heap growth, ${row.key}`, row.moreKB, "kB") }
  if (ok(m.elements)) {
    add("elements.bytes", "board HTML, 530 examples", m.elements.shipped?.bytes, "B")
    add("elements.elements", "board elements, 530 examples", m.elements.shipped?.elements, "el")
  }
  for (const what of ["firstDraw", "firstBoard"]) {
    if (ok(m[what])) {
      for (const mode of m[what].modes) {
        if (mode.status === "ok") {
          add(
            `${what}.${mode.runtime}.${mode.from}`,
            `${what}, ${mode.runtime} from ${mode.from} (net)`,
            mode.netMs,
            "ms"
          )
        }
      }
    }
  }
  if (ok(m.typeDraw)) {
    const good = m.typeDraw.rows.filter((r: any) => r.status === "ok")
    add(
      "typeDraw.sum",
      `typeDraw, sum of ${good.length} type medians`,
      good.reduce((s: number, r: any) => s + r.medianMs, 0),
      "ms"
    )
    for (const t of ["flowchart", "sequence", "gantt", "pie", "xychart"]) {
      const row = good.find((r: any) => r.type === t)
      add(`typeDraw.${t}`, `typeDraw ${t}`, row?.medianMs, "ms")
      if (row?.warmMs != null) add(`typeDraw.${t}.warm`, `typeDraw ${t}, warm`, row.warmMs, "ms")
    }
  }
  if (ok(m.tests)) {
    add("tests.static", "test calls (static)", m.tests.static?.calls, "calls", false)
    add("tests.run", "tests run (vitest count)", m.tests.run?.counts?.tests, "tests", false)
    add("tests.failed", "tests failed", m.tests.run?.counts?.failed, "tests")
    add("tests.seconds", "test run wall time", m.tests.run?.wallSeconds, "s")
  }
  if (ok(m.ready)) add("ready.seconds", "ready, sum of stages", m.ready.totalSeconds, "s")
  return rows
}

/** A headline value as text: milliseconds by size, other units with thousands separators. */
export const formatHeadline = (h: Pick<Headline, "unit">, v: number | undefined): string => {
  if (v === undefined) return "n/a"
  if (h.unit === "ms") return v < 0.1 ? `${v.toFixed(4)} ms` : v < 10 ? `${v.toFixed(3)} ms` : `${v.toFixed(1)} ms`
  const digits = h.unit === "MB" ? 3 : h.unit === "s" || h.unit === "kB" ? 1 : 0
  return `${v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })} ${h.unit}`
}
