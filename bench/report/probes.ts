/** The report's sections for the probes run in their own Bun process: layout, drag, heap, elements, first draws, types. */
import * as Array from "effect/Array"
import { pipe } from "effect/Function"
import * as Record from "effect/Record"
import * as Str from "effect/String"
import { type Loose, ms, n, table } from "./format.ts"

/** The random graphs' layout times and their spread, and the stress graphs'. */
export const layout = (Ly: Loose): ReadonlyArray<string> => [
  "## 7. layout",
  "",
  `Method: probe \`layout\` (${
    Ly.note ?? ""
  }), timed as bench/run.ts \`inTurn\`: min(10, runs) warm calls, then \`runs\` timed calls, median (two middles averaged), one fresh Bun process for the measure; the probe's import took ${
    ms(Ly.loadMs)
  } (untimed). Spread columns are over the timed calls.`,
  "",
  table(
    ["graph", "edges", "runs", "median", "p25", "p75", "min", "max"],
    Array.map(Ly.random as ReadonlyArray<Loose>, (r) => [
      `random, ${r.nodes} nodes, ${r.groups} groups`,
      n(r.edges),
      n(r.runs),
      `**${ms(r.medianMs)}**`,
      ms(r.spreadMs.p25),
      ms(r.spreadMs.p75),
      ms(r.spreadMs.min),
      ms(r.spreadMs.max)
    ])
  ),
  ...(Ly.stress?.length
    ? [
      "",
      table(
        ["stress graph", "nodes", "edges", "runs", "median", "max"],
        Array.map(
          Ly.stress as ReadonlyArray<Loose>,
          (r) => [r.name, n(r.nodes), n(r.edges), n(r.runs), ms(r.medianMs), ms(r.spreadMs.max)]
        )
      )
    ]
    : []),
  ""
]

/** Each drag input's press, prepared press, step and frame. */
export const drag = (D: Loose): ReadonlyArray<string> => [
  "## 8. drag",
  "",
  `Method: probe \`drag\` (${
    D.note ?? ""
  }), timed as bench/drag.ts \`time()\`: one untimed press, then \`runs\` fresh presses (start), \`runs\` prepared presses, and \`runs\` drags of \`moves\` moves each (step = Drag.move alone; frame = move + preview); upper medians.`,
  "",
  table(
    ["input", "candidates", "runs x moves", "start", "prepared start", "step", "frame", "worst frame"],
    Array.map(D.rows as ReadonlyArray<Loose>, (r) => [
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
]

/** Each work's heap before and after, and its growth. */
export const heap = (H: Loose): ReadonlyArray<string> => [
  "## 9. heap",
  "",
  `Method: probe \`heap\` (${
    H.note ?? ""
  }), read as bench/heap.ts \`held()\`: the work run \`warm\` times, the heap read (least of 3 readings, each a turn of the event loop then Bun.gc(true), bun:jsc heapStats().heapSize), the work run \`times\` times, the heap read again; growth = after - before. Its own Bun process.`,
  "",
  table(
    ["work", "warm + times", "before", "after", "growth", "work time"],
    Array.map(H.rows as ReadonlyArray<Loose>, (r) => [
      r.input,
      `${r.warm} + ${r.times}`,
      `${n(r.beforeBytes / 1e6, 2)} MB`,
      `${n(r.afterBytes / 1e6, 2)} MB`,
      `**${n(r.moreKB, 0)} kB**`,
      ms(r.workMs)
    ])
  ),
  ""
]

/** The bytes and elements shipped, by set, and what went over the ratio, shifted or refit. */
export const elements = (El: Loose): ReadonlyArray<string> => {
  const over = Array.map(El.overRatio as ReadonlyArray<Loose>, (o) => `${o.name} (${o.ratio})`)
  const refits = Array.map(Record.toEntries(El.refits as Record<string, Loose>), ([room, c]) => `${c} at ${room} px`)
  return [
    "## 10. elements",
    "",
    `Method: probe \`elements\` (${
      El.note ?? ""
    }). Bytes are UTF-8 bytes of each HTML string, elements the matches of /<[a-zA-Z]/, as bench/ui/elements.ts counts them, summed over the 8 kace diagrams (board), the 114 Mermaid flowcharts (read, then board) and the 408 other corpus texts (figure on the still board). Noise: none.`,
    "",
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
    `Over the 1.3 ratio: ${over.length === 0 ? "none" : Array.join(over, ", ")}. Shifts: ${El.shifts.length} in ${
      n(El.readings)
    } readings of ${El.boards} boards. Refits (watched): ${
      Array.join(refits, ", ")
    }. Skipped (failed their check): ${El.skipped.length}.`,
    ""
  ]
}

/** A mode's failure, on its first line and at most 120 characters. */
const failure = (m: Loose): string =>
  pipe(Str.split(String(m.error ?? m.reason ?? ""), "\n"), Array.headNonEmpty, Str.slice(0, 120))

/** A first draw's or first board's modes: each net of an empty run, its spread, and its in-process marks. */
export const first = (what: "firstDraw" | "firstBoard", F: Loose): ReadonlyArray<string> => [
  `## ${what === "firstDraw" ? "11. firstDraw" : "12. firstBoard"}`,
  "",
  `Method: ${F.method} Fixture: ${F.fixture}.${
    F.build
      ? ` Built first with the config's build (${F.build.ok ? "ok" : "failed"}, ${n(F.build.seconds, 1)} s).`
      : ""
  }`,
  "",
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
    Array.map(F.modes as ReadonlyArray<Loose>, (m) =>
      m.status !== "ok"
        ? [m.label, `${m.status}: ${failure(m)}`, "", "", "", "", "", "", "", ""]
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
        ])
  ),
  ""
]

/** Each type's first call and warm median on its fixture. */
export const typeDraw = (Td: Loose): ReadonlyArray<string> => [
  "## 13. typeDraw",
  "",
  `Method: probe \`typeDraw\` (${
    Td.note ?? ""
  }): per type, the first call timed alone (cold for that type), then ${Td.warm} warm calls, then the timed runs, median; one Bun process, types in name order. Fixture per type: fixtures/types.json (rule in make-fixtures.ts).`,
  "",
  table(
    ["type", "fixture", "lines", "SVG bytes", "first call", "median", "p25", "p75"],
    Array.map(Td.rows as ReadonlyArray<Loose>, (r) =>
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
        ])
  ),
  ""
]
