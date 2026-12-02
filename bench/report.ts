/**
 * A readable Markdown table of every number in a measure.ts JSON, with each method and its noise.
 *
 *   bun bench/report.ts --in <run.json> --out <run.md> [--calibration calibration.json] [--repeat run2.json] [--against baseline.json]
 *
 * --repeat adds a second run of the same tree and the run-to-run change of each headline number (its noise).
 * --against adds another run's headline numbers and the change, for a spike against the baseline.
 */
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { formatHeadline, headline } from "./lib/headline.ts"

const argv = process.argv.slice(2)
const flag = (name: string): string | undefined => {
  const at = argv.indexOf(name)
  return at >= 0 ? argv[at + 1] : undefined
}
const home = (p: string): string => p.replace(/^~(?=\/|$)/, os.homedir())
const inFile = flag("--in")
const outFile = flag("--out")
if (inFile === undefined || outFile === undefined) {
  throw new Error(
    "usage: report.ts --in <run.json> --out <run.md> [--calibration c.json] [--repeat run2.json] [--against base.json]"
  )
}
const run = JSON.parse(fs.readFileSync(path.resolve(home(inFile)), "utf8"))
const calFile = flag("--calibration")
const cal = calFile !== undefined ? JSON.parse(fs.readFileSync(path.resolve(home(calFile)), "utf8")) : undefined
const againstFile = flag("--against")
const against = againstFile !== undefined
  ? JSON.parse(fs.readFileSync(path.resolve(home(againstFile)), "utf8"))
  : undefined
const repeatFile = flag("--repeat")
const repeat = repeatFile !== undefined
  ? JSON.parse(fs.readFileSync(path.resolve(home(repeatFile)), "utf8"))
  : undefined
const M = run.measures as Record<string, any>

const n = (
  v: unknown,
  digits = 0
): string => (typeof v === "number" && Number.isFinite(v)
  ? v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })
  : v === null || v === undefined
  ? "n/a"
  : String(v))
const ms = (
  v: unknown
): string => (typeof v !== "number"
  ? "n/a"
  : v < 0.1
  ? `${v.toFixed(4)} ms`
  : v < 10
  ? `${v.toFixed(3)} ms`
  : `${v.toFixed(1)} ms`)
const table = (head: ReadonlyArray<string>, rows: ReadonlyArray<ReadonlyArray<string>>): string =>
  [
    `| ${head.join(" | ")} |`,
    `|${head.map((_h, i) => (i === 0 ? "---" : "---:")).join("|")}|`,
    ...rows.map((r) => `| ${r.join(" | ")} |`)
  ].join("\n")
const ok = (m: any): boolean => m !== undefined && m.status === "ok"
const lines: Array<string> = []
const out = (...more: ReadonlyArray<string>) => lines.push(...more)

// --- header -----------------------------------------------------------------------------------------------------
const mc = run.machine
out(
  `# Baseline measures: ${run.worktree.name ?? "?"} ${run.worktree.version ?? ""} at ${
    run.worktree.sha?.slice(0, 8) ?? "?"
  }`,
  "",
  `Written by bench/report.ts from \`${path.basename(inFile)}\` (measure.ts v${run.tool.version}, ${
    run.args.quick ? "--quick" : "full run"
  }${run.args.only ? `, --only ${run.args.only}` : ""}).`,
  "",
  table(["", "value"], [
    [
      "worktree",
      `\`${run.worktree.path}\`${run.worktree.packageDir !== "." ? ` (package ${run.worktree.packageDir})` : ""}`
    ],
    [
      "commit",
      `${run.worktree.sha ?? "n/a"} (${run.worktree.branch ?? "?"}), ${
        run.worktree.dirty ? `**dirty**: ${run.worktree.changed.length} tracked files changed` : "clean"
      }; ${run.worktree.untracked} untracked; changed by the run: ${run.worktree.changedByRun ? "**yes**" : "no"}`
    ],
    ["when", `${run.startedAt} to ${run.finishedAt} (${n(run.wallSeconds, 1)} s)`],
    [
      "machine",
      `${mc.hostname}: ${mc.cpu}, ${mc.cores.logical} cores (${mc.cores.performance} performance + ${mc.cores.efficiency} efficiency), ${
        n(mc.memoryBytes / 2 ** 30, 0)
      } GiB, ${mc.os}, ${mc.arch}`
    ],
    ["runtimes", `bun ${mc.bun}; node ${mc.node}`],
    [
      "power",
      mc.power ? `${mc.power.source}${mc.power.onBattery ? " (**on battery**)" : ""}; ${mc.power.battery}` : "n/a"
    ],
    [
      "load average (1, 5, 15 min)",
      `start ${mc.loadAverageStart.join(", ")}; end ${
        mc.loadAverageEnd.join(", ")
      }. Other agents shared this Mac: timings carry that noise.`
    ],
    ["fixtures", `${run.fixtures.ok ? "match" : "**DO NOT match**"} manifest.json (from ${run.fixtures.from})`],
    ["probe", run.tool.probe ? `\`${run.tool.probe.file}\` (sha256 ${run.tool.probe.sha256})` : "none"]
  ]),
  ""
)

// --- headline ---------------------------------------------------------------------------------------------------
const mine = headline(run)
const pct = (a: number | undefined, b: number | undefined): string =>
  a !== undefined && b !== undefined && b !== 0
    ? `${a / b - 1 >= 0 ? "+" : ""}${((a / b - 1) * 100).toFixed(1)}%`
    : "n/a"
const repeatMap = repeat === undefined ? undefined : new Map(headline(repeat).map((h) => [h.key, h]))
const againstMap = against === undefined ? undefined : new Map(headline(against).map((h) => [h.key, h]))
out("## Headline numbers", "")
if (repeatMap !== undefined) {
  out(
    `Repeat: a second full run (\`${path.basename(repeatFile!)}\`, started ${repeat.startedAt}, load average ${
      repeat.machine.loadAverageStart.join(", ")
    }) of the same tree on the same machine; run-to-run = repeat / this - 1, the noise of each number between two runs.`,
    ""
  )
}
if (againstMap !== undefined) {
  out(
    `Against: \`${path.basename(againstFile!)}\` (${against.worktree.name ?? "?"} at ${
      against.worktree.sha?.slice(0, 8) ?? "?"
    }); change = this run / that run - 1.`,
    ""
  )
}
const head = [
  "measure",
  "value",
  ...(repeatMap ? ["repeat", "run-to-run"] : []),
  ...(againstMap ? ["against", "change"] : [])
]
out(table(
  head,
  mine.map((h) => {
    const r = repeatMap?.get(h.key)
    const a = againstMap?.get(h.key)
    return [
      h.label,
      formatHeadline(h, h.value),
      ...(repeatMap ? [formatHeadline(h, r?.value), pct(r?.value, h.value)] : []),
      ...(againstMap ? [formatHeadline(h, a?.value), pct(h.value, a?.value)] : [])
    ]
  })
))
out("")
const failed = Object.entries(M).filter(([, v]) => v.status !== "ok")
if (failed.length > 0) {
  out(`Not ok: ${failed.map(([k, v]) => `${k} (${v.status}${v.reason ? `: ${v.reason}` : ""})`).join("; ")}.`, "")
}

// --- loc --------------------------------------------------------------------------------------------------------
if (ok(M.loc)) {
  const L = M.loc
  out(
    "## 1. loc: lines of code",
    "",
    `Method: ${L.method} Noise: none (a count; the same tree gives the same numbers).`,
    ""
  )
  out(
    table(
      ["folder", "files", "total", "code", "comment", "blank", "bytes"],
      Object.entries(L.groups).filter(([, g]: any) => !g.missing).map((
        [k, g]: any
      ) => [k, n(g.files), n(g.total), n(g.code), n(g.comment), n(g.blank), n(g.bytes)])
    )
  )
  out(
    "",
    table(["src", "files", "total", "code", "comment", "blank"], [
      ["all src", n(L.allSrc.files), n(L.allSrc.total), n(L.allSrc.code), n(L.allSrc.comment), n(L.allSrc.blank)],
      [
        "hand-written src",
        n(L.handWrittenSrc.files),
        n(L.handWrittenSrc.total),
        n(L.handWrittenSrc.code),
        n(L.handWrittenSrc.comment),
        n(L.handWrittenSrc.blank)
      ],
      [
        "hand-written, generated files dropped whole",
        n(L.handWrittenSrcWholeFiles.files),
        n(L.handWrittenSrcWholeFiles.total),
        n(L.handWrittenSrcWholeFiles.code),
        n(L.handWrittenSrcWholeFiles.comment),
        n(L.handWrittenSrcWholeFiles.blank)
      ]
    ]),
    "",
    L.handWrittenNote,
    ""
  )
  const src = L.groups[Object.keys(L.groups)[0]!]
  out(
    table(
      ["src folder (depth 1)", "files", "total", "code"],
      Object.entries(src.dirs).sort((a: any, b: any) => b[1].code - a[1].code).map((
        [k, d]: any
      ) => [k, n(d.files), n(d.total), n(d.code)])
    ),
    ""
  )
  out("Generated files (each generator found in the worktree and naming the file):", "")
  out(
    table(
      ["file", "generator", "names it", "code lines", "generated part / hand part"],
      L.generated.map((
        g: any
      ) => [
        g.file,
        g.generator ?? "",
        g.generatorNamesIt ? "yes" : "**no**",
        n(g.counts?.code),
        g.partial ? `${n(g.partial.generated.code)} / ${n(g.partial.handWritten.code)} (marker line)` : "whole file"
      ])
    ),
    ""
  )
  out(
    "Largest src files by code lines:",
    "",
    table(["file", "code", "total"], L.largestSrcFiles.slice(0, 12).map((f: any) => [f.file, n(f.code), n(f.total)])),
    ""
  )
}

// --- bytes ------------------------------------------------------------------------------------------------------
if (ok(M.bytes)) {
  out(
    "## 2. bytes: gzipped bytes per entry",
    "",
    `Method: ${M.bytes.method} Noise: none (deterministic for one Bun version; equal on every run here).`,
    ""
  )
  out(
    table(
      ["row", "kind", "gzipped", "minified", "chunks", "budget (budgets.json)", "note"],
      M.bytes.rows.map((r: any) => [
        r.name,
        r.kind,
        r.gzipped === undefined ? "failed" : n(r.gzipped),
        n(r.minified),
        n(r.chunks),
        r.budget === null || r.budget === undefined ? "" : n(r.budget),
        [
          r.outside ? `outside: ${r.outside}` : "",
          r.target === "bun" ? "built for bun" : "",
          r.status === "failed" ? `failed: ${r.error}` : ""
        ].filter(Boolean).join("; ")
      ])
    ),
    "",
    M.bytes.indexSum
      ? `Index sum: ${n(M.bytes.indexSum.gzipped)} B over ${M.bytes.indexSum.rows} rows. ${M.bytes.indexSum.note}.`
      : "",
    ""
  )
}

// --- exports ----------------------------------------------------------------------------------------------------
if (ok(M.exports)) {
  out("## 3. exports: public names per entry", "", `Method: ${M.exports.method} Noise: none.`, "")
  out(
    table(
      ["entry", "top names", "top values", "top types", "namespaces", "flat names", "flat values", "flat types"],
      M.exports.entries.map((e: any) =>
        e.status !== "ok"
          ? [e.subpath, e.reason ?? e.status, "", "", "", "", "", ""]
          : [
            e.subpath,
            n(e.top.names),
            n(e.top.values),
            n(e.top.types),
            n(e.top.namespaces),
            n(e.flat.names),
            n(e.flat.values),
            n(e.flat.types)
          ]
      )
    ),
    "",
    `Totals over ${M.exports.totals.entries} entries: ${n(M.exports.totals.top)} top-level names, ${
      n(M.exports.totals.flat)
    } with namespaces opened (${n(M.exports.totals.flatValues)} usable as values, ${
      n(M.exports.totals.flatTypes)
    } as types; a name can be both).`,
    ""
  )
}

// --- examples ---------------------------------------------------------------------------------------------------
if (ok(M.examples)) {
  const E = M.examples
  out("## 4. examples: examples per type", "", `Method: ${E.method} Noise: none.`, "")
  out(
    `${E.files} example files in \`${E.dir}\`, ${n(E.lines.total)} lines (${
      n(E.lines.code)
    } code). Types used directly by at least one example: **${E.typesUsed} of 33**; reached through imports: ${E.typesReached} of 33.`,
    ""
  )
  out(
    table(
      ["type", "module", "files (direct)", "files (reach)", "which (direct)"],
      E.perType.map((t: any) => [t.name, t.module, n(t.files), n(t.reachFiles), t.list.join(", ")])
    ),
    ""
  )
}

// --- tests ------------------------------------------------------------------------------------------------------
if (ok(M.tests)) {
  const T = M.tests
  out(
    "## 5. tests",
    "",
    `Static: ${T.static.method}`,
    "",
    `${n(T.static.files)} test files, **${n(T.static.calls)}** test calls: ${
      Object.entries(T.static.byCallee).slice(0, 12).map(([k, v]) => `${k} ${n(v)}`).join(", ")
    }.`,
    ""
  )
  const c = T.run.counts ?? {}
  out(
    `Run: \`${T.run.command}\`, ${T.run.runtime}. Result **${T.run.status}** (exit ${T.run.exitCode}) in ${
      n(T.run.wallSeconds, 1)
    } s wall (vitest's own: ${T.run.vitestDuration ?? "n/a"}): ${n(c.files)} files, ${n(c.tests)} tests, ${
      n(c.passed)
    } passed, ${n(c.failed)} failed, ${n(c.skipped)} skipped, ${
      n(c.todo)
    } todo. Noise: one run per measure; the wall time moves with machine load (vitest spreads over every core).`,
    ""
  )
  if (T.run.tail) out("```", T.run.tail, "```", "")
}

// --- ready ------------------------------------------------------------------------------------------------------
if (ok(M.ready)) {
  const Rd = M.ready
  out("## 6. ready", "", `Method: ${Rd.method}`, "", `Script: \`${Rd.script}\``, "")
  out(
    table(
      ["stage", "result", "seconds"],
      Rd.stages.map((s: any) => [`\`${s.stage}\``, s.ok ? "pass" : `**FAIL** (exit ${s.exitCode})`, n(s.seconds, 1)])
    ),
    "",
    `**${Rd.passed ? "All stages pass" : "Some stage fails"}**; total ${n(Rd.totalSeconds, 1)} s (wall ${
      n(Rd.wallSeconds, 1)
    } s). Noise: one run; stage times move with machine load.`,
    ""
  )
  for (const s of Rd.stages.filter((x: any) => !x.ok)) {
    out(`Failing stage \`${s.stage}\`, last lines:`, "", "```", s.tail, "```", "")
  }
}

// --- layout -----------------------------------------------------------------------------------------------------
if (ok(M.layout)) {
  out(
    "## 7. layout",
    "",
    `Method: probe \`layout\` (${
      M.layout.note ?? ""
    }), timed as bench/run.ts \`inTurn\`: min(10, runs) warm calls, then \`runs\` timed calls, median (two middles averaged), one fresh Bun process for the measure; the probe's import took ${
      ms(M.layout.loadMs)
    } (untimed). Spread columns are over the timed calls.`,
    ""
  )
  out(
    table(
      ["graph", "edges", "runs", "median", "p25", "p75", "min", "max"],
      M.layout.random.map((
        r: any
      ) => [
        `random, ${r.nodes} nodes, ${r.groups} groups`,
        n(r.edges),
        n(r.runs),
        `**${ms(r.medianMs)}**`,
        ms(r.spreadMs.p25),
        ms(r.spreadMs.p75),
        ms(r.spreadMs.min),
        ms(r.spreadMs.max)
      ])
    )
  )
  if (M.layout.stress?.length) {
    out(
      "",
      table(
        ["stress graph", "nodes", "edges", "runs", "median", "max"],
        M.layout.stress.map((r: any) => [r.name, n(r.nodes), n(r.edges), n(r.runs), ms(r.medianMs), ms(r.spreadMs.max)])
      )
    )
  }
  out("")
}

// --- drag -------------------------------------------------------------------------------------------------------
if (ok(M.drag)) {
  out(
    "## 8. drag",
    "",
    `Method: probe \`drag\` (${
      M.drag.note ?? ""
    }), timed as bench/drag.ts \`time()\`: one untimed press, then \`runs\` fresh presses (start), \`runs\` prepared presses, and \`runs\` drags of \`moves\` moves each (step = Drag.move alone; frame = move + preview); upper medians.`,
    ""
  )
  out(
    table(
      ["input", "candidates", "runs x moves", "start", "prepared start", "step", "frame", "worst frame"],
      M.drag.rows.map((
        r: any
      ) => [
        r.input,
        n(r.candidates),
        `${r.runs} x ${r.moves}`,
        `**${ms(r.startMs)}**`,
        ms(r.preparedMs),
        `**${ms(r.stepMs)}**`,
        ms(r.frameMs),
        ms(r.worstFrameMs)
      ])
    ),
    ""
  )
}

// --- heap -------------------------------------------------------------------------------------------------------
if (ok(M.heap)) {
  out(
    "## 9. heap",
    "",
    `Method: probe \`heap\` (${
      M.heap.note ?? ""
    }), read as bench/heap.ts \`held()\`: the work run \`warm\` times, the heap read (least of 3 readings, each a turn of the event loop then Bun.gc(true), bun:jsc heapStats().heapSize), the work run \`times\` times, the heap read again; growth = after - before. Its own Bun process.`,
    ""
  )
  out(
    table(
      ["work", "warm + times", "before", "after", "growth", "work time"],
      M.heap.rows.map((
        r: any
      ) => [
        r.input,
        `${r.warm} + ${r.times}`,
        `${n(r.beforeBytes / 1e6, 2)} MB`,
        `${n(r.afterBytes / 1e6, 2)} MB`,
        `**${n(r.moreKB, 0)} kB**`,
        ms(r.workMs)
      ])
    ),
    ""
  )
}

// --- elements ---------------------------------------------------------------------------------------------------
if (ok(M.elements)) {
  const El = M.elements
  out(
    "## 10. elements",
    "",
    `Method: probe \`elements\` (${
      El.note ?? ""
    }). Bytes are UTF-8 bytes of each HTML string, elements the matches of /<[a-zA-Z]/, as bench/ui/elements.ts counts them, summed over the 8 kace diagrams (board), the 114 Mermaid flowcharts (read, then board) and the 408 other corpus texts (figure on the still board). Noise: none.`,
    ""
  )
  out(
    table(["set", "examples", "bytes shipped", "elements shipped"], [
      ["all", n(El.examples), `**${n(El.shipped.bytes)}**`, `**${n(El.shipped.elements)}**`],
      ["kace boards", n(El.split.kace.examples), n(El.split.kace.bytes), n(El.split.kace.elements)],
      [
        "Mermaid flowcharts on boards",
        n(El.split.flowcharts.examples),
        n(El.split.flowcharts.bytes),
        n(El.split.flowcharts.elements)
      ],
      ["other types as figures", n(El.split.figures.examples), n(El.split.figures.bytes), n(El.split.figures.elements)],
      ["one form each (the larger)", n(El.examples), n(El.oneForm.bytes), n(El.oneForm.elements)]
    ]),
    "",
    `Over the 1.3 ratio: ${
      El.overRatio.length === 0 ? "none" : El.overRatio.map((o: any) => `${o.name} (${o.ratio})`).join(", ")
    }. Shifts: ${El.shifts.length} in ${n(El.readings)} readings of ${El.boards} boards. Refits (watched): ${
      Object.entries(El.refits).map(([room, c]) => `${c} at ${room} px`).join(", ")
    }. Skipped (failed their check): ${El.skipped.length}.`,
    ""
  )
}

// --- first draw and board -----------------------------------------------------------------------------------------
for (const what of ["firstDraw", "firstBoard"] as const) {
  if (!ok(M[what])) continue
  const F = M[what]
  out(
    `## ${what === "firstDraw" ? "11. firstDraw" : "12. firstBoard"}`,
    "",
    `Method: ${F.method} Fixture: ${F.fixture}.${
      F.build
        ? ` Built first with the config's build (${F.build.ok ? "ok" : "failed"}, ${n(F.build.seconds, 1)} s).`
        : ""
    }`,
    ""
  )
  out(
    table(
      [
        "runtime, from",
        "status",
        "net (median real - median empty)",
        "real median",
        "real p25-p75",
        "empty median",
        "in process: start to output",
        "library import",
        "operation",
        "output bytes"
      ],
      F.modes.map((m: any) =>
        m.status !== "ok"
          ? [
            m.label,
            `${m.status}: ${String(m.error ?? m.reason ?? "").split("\n")[0]?.slice(0, 120)}`,
            "",
            "",
            "",
            "",
            "",
            "",
            "",
            ""
          ]
          : [
            m.label,
            "ok",
            `**${ms(m.netMs)}**`,
            ms(m.wallMs.median),
            `${ms(m.wallMs.p25)} - ${ms(m.wallMs.p75)}`,
            ms(m.emptyMs.median),
            ms(m.inProcessMs.sinceOrigin),
            ms(m.inProcessMs.libraryImport),
            ms(m.inProcessMs.operation),
            n(m.outputBytes)
          ]
      )
    ),
    ""
  )
}

// --- typeDraw ---------------------------------------------------------------------------------------------------
if (ok(M.typeDraw)) {
  const Td = M.typeDraw
  out(
    "## 13. typeDraw",
    "",
    `Method: probe \`typeDraw\` (${
      Td.note ?? ""
    }): per type, the first call timed alone (cold for that type), then ${Td.warm} warm calls, then the timed runs, median; one Bun process, types in name order. Fixture per type: fixtures/types.json (rule in make-fixtures.ts).`,
    ""
  )
  out(
    table(
      ["type", "fixture", "lines", "SVG bytes", "first call", "median", "p25", "p75"],
      Td.rows.map((r: any) =>
        r.status !== "ok"
          ? [r.type, r.fixture, n(r.lines), `failed: ${r.error}`, "", "", "", ""]
          : [
            r.type,
            r.fixture,
            n(r.lines),
            n(r.svgBytes),
            ms(r.firstMs),
            `**${ms(r.medianMs)}**`,
            ms(r.spreadMs.p25),
            ms(r.spreadMs.p75)
          ]
      )
    ),
    ""
  )
}

// --- calibration --------------------------------------------------------------------------------------------------
if (cal !== undefined) {
  out(
    "## Calibration against today's own benches",
    "",
    `${cal.note} Run ${cal.when} on ${cal.sha.slice(0, 8)}, ${cal.pairs} alternated pairs, load average ${
      cal.loadAverageStart.join(", ")
    } at the start and ${
      cal.loadAverageEnd.join(", ")
    } at the end. A timed row agrees when |median(probe runs) - median(bench runs)| <= the larger of the two tools' run-to-run ranges and the bench's printed precision. ${cal.precision}`,
    ""
  )
  out(
    `bytes (\`bun run bytes --json\` against measure.ts): **${
      cal.bytes.filter((r: any) => r.equal).length
    } of ${cal.bytes.length} rows equal** byte for byte.`,
    ""
  )
  out(
    table(
      [
        "entry",
        "bun run bytes gzipped",
        "measure.ts gzipped",
        "bun run bytes minified",
        "measure.ts minified",
        "equal"
      ],
      cal.bytes.map((
        r: any
      ) => [
        r.entry,
        n(r.bench.gzipped),
        n(r.measure?.gzipped),
        n(r.bench.minified),
        n(r.measure?.minified),
        r.equal ? "yes" : "**no**"
      ])
    ),
    ""
  )
  out(
    `elements (\`bun run elements\` against the probe): **${cal.elements.equal ? "equal" : "DIFFERENT"}**: ${
      n(cal.elements.bench.bytes)
    } B and ${n(cal.elements.bench.elements)} elements vs ${n(cal.elements.probe.bytes)} B and ${
      n(cal.elements.probe.elements)
    }; one form ${n(cal.elements.bench.formBytes)} vs ${
      n(cal.elements.probe.formBytes)
    }; shifts ${cal.elements.bench.shifts} vs ${cal.elements.probe.shifts} in ${cal.elements.bench.readings} vs ${cal.elements.probe.readings} readings.`,
    ""
  )
  const row = (
    label: string,
    a: any,
    unit: (v: number) => string
  ) => [
    label,
    a.bench.map(unit).join(", "),
    a.probe.map(unit).join(", "),
    unit(a.benchMedian),
    unit(a.probeMedian),
    `${a.diff >= 0 ? "+" : ""}${unit(a.diff)}${Number.isFinite(a.diffPct) ? ` (${a.diffPct}%)` : " (bench printed 0)"}`,
    unit(a.noise),
    a.withinNoise ? "yes" : "**no**"
  ]
  const head = [
    "row",
    "bench runs",
    "probe runs",
    "bench median",
    "probe median",
    "difference",
    "noise",
    "within noise"
  ]
  out(
    "layout (`bun run bench --only time` against the probe's layout runner):",
    "",
    table(head, Object.entries(cal.layout).map(([k, a]) => row(`${k} nodes`, a, ms))),
    ""
  )
  out(
    "drag (`bun bench/drag.ts` against the probe's drag runner):",
    "",
    table(
      head,
      Object.entries(cal.drag).flatMap(([input, r]: any) =>
        ["start", "prepared", "step", "frame"].map((k) => row(`${input}: ${k}`, r[k], ms))
      )
    ),
    ""
  )
  out(
    "The step and frame rows agree only to the bench's printed precision: bench/drag.ts prints a step to 0.001 ms and a frame to 0.01 ms (every frame printed 0.00), so for them the probe's own run-to-run range is the better noise figure.",
    ""
  )
  out(
    `Candidates probed: ${
      Object.entries(cal.drag).map(([input, r]: any) =>
        `${input}: bench ${[...new Set(r.candidates.bench)].join("/")}, probe ${
          [...new Set(r.candidates.probe ?? [])].join("/")
        }`
      ).join("; ")
    }.`,
    ""
  )
  const kb = (v: number) => `${n(v, 0)} kB`
  out(
    "heap (`bun bench/heap.ts --json` against the probe's heap runner):",
    "",
    table(head, Object.entries(cal.heap).map(([k, a]) => row(k, a, kb))),
    ""
  )
}

fs.writeFileSync(path.resolve(home(outFile)), `${lines.join("\n")}\n`)
console.log(`wrote ${outFile}`)
