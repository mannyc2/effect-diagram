/** The report's sections for the generic measures: loc, bytes, exports, examples, tests and ready. */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Order from "effect/Order"
import * as Record from "effect/Record"
import { type Loose, n, table } from "./format.ts"

/** Each folder's lines, src's whole and hand-written, its folders by code, the generated files and the largest. */
export const loc = (L: Loose): ReadonlyArray<string> => {
  const src = L.groups[Array.headNonEmpty(Record.keys(L.groups) as Array.NonEmptyArray<string>)]
  const byCode = Order.flip(Order.mapInput(Number.Order, ([, d]: readonly [string, Loose]): number => d.code))
  return [
    "## 1. loc: lines of code",
    "",
    `Method: ${L.method} Noise: none (a count; the same tree gives the same numbers).`,
    "",
    table(
      ["folder", "files", "total", "code", "comment", "blank", "bytes"],
      Array.map(
        Array.filter(Record.toEntries(L.groups as Record<string, Loose>), ([, g]) => !g.missing),
        ([k, g]) => [k, n(g.files), n(g.total), n(g.code), n(g.comment), n(g.blank), n(g.bytes)]
      )
    ),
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
    "",
    table(
      ["src folder (depth 1)", "files", "total", "code"],
      Array.map(
        Array.sort(Record.toEntries(src.dirs as Record<string, Loose>), byCode),
        ([k, d]) => [k, n(d.files), n(d.total), n(d.code)]
      )
    ),
    "",
    "Generated files (each generator found in the worktree and naming the file):",
    "",
    table(
      ["file", "generator", "names it", "code lines", "generated part / hand part"],
      Array.map(L.generated as ReadonlyArray<Loose>, (g) => [
        g.file,
        g.generator ?? "",
        g.generatorNamesIt ? "yes" : "**no**",
        n(g.counts?.code),
        g.partial ? `${n(g.partial.generated.code)} / ${n(g.partial.handWritten.code)} (marker line)` : "whole file"
      ])
    ),
    "",
    "Largest src files by code lines:",
    "",
    table(
      ["file", "code", "total"],
      Array.map(Array.take(L.largestSrcFiles as ReadonlyArray<Loose>, 12), (f) => [f.file, n(f.code), n(f.total)])
    ),
    ""
  ]
}

/** Each row's gzipped and minified bytes, and the index sum. */
export const bytes = (B: Loose): ReadonlyArray<string> => [
  "## 2. bytes: gzipped bytes per entry",
  "",
  `Method: ${B.method} Noise: none (deterministic for one Bun version; equal on every run here).`,
  "",
  table(
    ["row", "kind", "gzipped", "minified", "chunks", "note"],
    Array.map(B.rows as ReadonlyArray<Loose>, (r) => [
      r.name,
      r.kind,
      r.gzipped === undefined ? "failed" : n(r.gzipped),
      n(r.minified),
      n(r.chunks),
      Array.join(
        Array.filter([
          r.outside ? `outside: ${r.outside}` : "",
          r.target === "bun" ? "built for bun" : "",
          r.status === "failed" ? `failed: ${r.error}` : ""
        ], (note) => note !== ""),
        "; "
      )
    ])
  ),
  "",
  B.indexSum ? `Index sum: ${n(B.indexSum.gzipped)} B over ${B.indexSum.rows} rows. ${B.indexSum.note}.` : "",
  ""
]

/** Each entry's public names, at its top and with its namespaces opened, and the totals. */
export const exports = (X: Loose): ReadonlyArray<string> => [
  "## 3. exports: public names per entry",
  "",
  `Method: ${X.method} Noise: none.`,
  "",
  table(
    ["entry", "top names", "top values", "top types", "namespaces", "flat names", "flat values", "flat types"],
    Array.map(X.entries as ReadonlyArray<Loose>, (e) =>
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
        ])
  ),
  "",
  `Totals over ${X.totals.entries} entries: ${n(X.totals.top)} top-level names, ${
    n(X.totals.flat)
  } with namespaces opened (${n(X.totals.flatValues)} usable as values, ${
    n(X.totals.flatTypes)
  } as types; a name can be both).`,
  ""
]

/** The example files, and the types each draws. */
export const examples = (E: Loose): ReadonlyArray<string> => [
  "## 4. examples: examples per type",
  "",
  `Method: ${E.method} Noise: none.`,
  "",
  `${E.files} example files in \`${E.dir}\`, ${n(E.lines.total)} lines (${
    n(E.lines.code)
  } code). Types used directly by at least one example: **${E.typesUsed} of 33**; reached through imports: ${E.typesReached} of 33.`,
  "",
  table(
    ["type", "module", "files (direct)", "files (reach)", "which (direct)"],
    Array.map(
      E.perType as ReadonlyArray<Loose>,
      (t) => [t.name, t.module, n(t.files), n(t.reachFiles), Array.join(t.list, ", ")]
    )
  ),
  ""
]

/** The test calls counted in the files, and the run's result. */
export const tests = (T: Loose): ReadonlyArray<string> => {
  const c = T.run.counts ?? {}
  const callees = Array.map(
    Array.take(Record.toEntries(T.static.byCallee as Record<string, Loose>), 12),
    ([k, v]) => `${k} ${n(v)}`
  )
  return [
    "## 5. tests",
    "",
    `Static: ${T.static.method}`,
    "",
    `${n(T.static.files)} test files, **${n(T.static.calls)}** test calls: ${Array.join(callees, ", ")}.`,
    "",
    `Run: \`${T.run.command}\`, ${T.run.runtime}. Result **${T.run.status}** (exit ${T.run.exitCode}) in ${
      n(T.run.wallSeconds, 1)
    } s wall (vitest's own: ${T.run.vitestDuration ?? "n/a"}): ${n(c.files)} files, ${n(c.tests)} tests, ${
      n(c.passed)
    } passed, ${n(c.failed)} failed, ${n(c.skipped)} skipped, ${
      n(c.todo)
    } todo. Noise: one run per measure; the wall time moves with machine load (vitest spreads over every core).`,
    "",
    ...(T.run.tail ? ["```", T.run.tail, "```", ""] : [])
  ]
}

/** Each stage of `ready` with its result and time, and the last lines of each that failed. */
export const ready = (Rd: Loose): ReadonlyArray<string> => [
  "## 6. ready",
  "",
  `Method: ${Rd.method}`,
  "",
  `Script: \`${Rd.script}\``,
  "",
  table(
    ["stage", "result", "seconds"],
    Array.map(
      Rd.stages as ReadonlyArray<Loose>,
      (s) => [`\`${s.stage}\``, s.ok ? "pass" : `**FAIL** (exit ${s.exitCode})`, n(s.seconds, 1)]
    )
  ),
  "",
  `**${Rd.passed ? "All stages pass" : "Some stage fails"}**; total ${n(Rd.totalSeconds, 1)} s (wall ${
    n(Rd.wallSeconds, 1)
  } s). Noise: one run; stage times move with machine load.`,
  "",
  ...Array.flatMap(
    Array.filter(Rd.stages as ReadonlyArray<Loose>, (x) => !x.ok),
    (s: Loose) => [`Failing stage \`${s.stage}\`, last lines:`, "", "```", s.tail, "```", ""]
  )
]
