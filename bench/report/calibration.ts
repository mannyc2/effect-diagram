/** The report's calibration: the probes' numbers against today's own benches on the same tree. */
import * as Array from "effect/Array"
import * as Record from "effect/Record"
import * as Str from "effect/String"
import { type Loose, ms, n, table } from "./format.ts"

/** The columns of a timed row: each tool's runs and median, their difference, the noise, and whether they agree. */
const head = ["row", "bench runs", "probe runs", "bench median", "probe median", "difference", "noise", "within noise"]

/** A timed row of bench runs against probe runs, written in `unit`. */
const row = (label: string, a: Loose, unit: (v: number) => string): ReadonlyArray<string> => [
  label,
  Array.join(Array.map(a.bench as ReadonlyArray<number>, unit), ", "),
  Array.join(Array.map(a.probe as ReadonlyArray<number>, unit), ", "),
  unit(a.benchMedian),
  unit(a.probeMedian),
  `${a.diff >= 0 ? "+" : ""}${unit(a.diff)}${Number.isFinite(a.diffPct) ? ` (${a.diffPct}%)` : " (bench printed 0)"}`,
  unit(a.noise),
  a.withinNoise ? "yes" : "**no**"
]

/** A figure in kilobytes. */
const kb = (v: number): string => `${n(v, 0)} kB`

/** The drag rows each input has. */
const dragRows = ["start", "prepared", "step", "frame"]

/** Each input's candidates as the bench and the probe saw them, each value once. */
const candidates = (drag: Record<string, Loose>): string =>
  Array.join(
    Array.map(
      Record.toEntries(drag),
      ([input, r]) =>
        `${input}: bench ${Array.join(Array.dedupe(r.candidates.bench as ReadonlyArray<string>), "/")}, probe ${
          Array.join(Array.dedupe((r.candidates.probe ?? []) as ReadonlyArray<string>), "/")
        }`
    ),
    "; "
  )

/** The bytes, elements, layout, drag and heap of today's benches against the probes', and how near they come. */
export const calibration = (cal: Loose): ReadonlyArray<string> => [
  "## Calibration against today's own benches",
  "",
  `${cal.note} Run ${cal.when} on ${Str.slice(cal.sha, 0, 8)}, ${cal.pairs} alternated pairs, load average ${
    Array.join(cal.loadAverageStart, ", ")
  } at the start and ${
    Array.join(cal.loadAverageEnd, ", ")
  } at the end. A timed row agrees when |median(probe runs) - median(bench runs)| <= the larger of the two tools' run-to-run ranges and the bench's printed precision. ${cal.precision}`,
  "",
  `bytes (\`bun run bytes --json\` against measure.ts): **${
    Array.filter(cal.bytes as ReadonlyArray<Loose>, (r) => r.equal).length
  } of ${cal.bytes.length} rows equal** byte for byte.`,
  "",
  table(
    ["entry", "bun run bytes gzipped", "measure.ts gzipped", "bun run bytes minified", "measure.ts minified", "equal"],
    Array.map(cal.bytes as ReadonlyArray<Loose>, (r) => [
      r.entry,
      n(r.bench.gzipped),
      n(r.measure?.gzipped),
      n(r.bench.minified),
      n(r.measure?.minified),
      r.equal ? "yes" : "**no**"
    ])
  ),
  "",
  `elements (\`bun run elements\` against the probe): **${cal.elements.equal ? "equal" : "DIFFERENT"}**: ${
    n(cal.elements.bench.bytes)
  } B and ${n(cal.elements.bench.elements)} elements vs ${n(cal.elements.probe.bytes)} B and ${
    n(cal.elements.probe.elements)
  }; one form ${n(cal.elements.bench.formBytes)} vs ${
    n(cal.elements.probe.formBytes)
  }; shifts ${cal.elements.bench.shifts} vs ${cal.elements.probe.shifts} in ${cal.elements.bench.readings} vs ${cal.elements.probe.readings} readings.`,
  "",
  "layout (`bun run bench --only time` against the probe's layout runner):",
  "",
  table(head, Array.map(Record.toEntries(cal.layout as Record<string, Loose>), ([k, a]) => row(`${k} nodes`, a, ms))),
  "",
  "drag (`bun bench/drag.ts` against the probe's drag runner):",
  "",
  table(
    head,
    Array.flatMap(
      Record.toEntries(cal.drag as Record<string, Loose>),
      ([input, r]) => Array.map(dragRows, (k) => row(`${input}: ${k}`, r[k], ms))
    )
  ),
  "",
  "The step and frame rows agree only to the bench's printed precision: bench/drag.ts prints a step to 0.001 ms and a frame to 0.01 ms (every frame printed 0.00), so for them the probe's own run-to-run range is the better noise figure.",
  "",
  `Candidates probed: ${candidates(cal.drag)}.`,
  "",
  "heap (`bun bench/heap.ts --json` against the probe's heap runner):",
  "",
  table(head, Array.map(Record.toEntries(cal.heap as Record<string, Loose>), ([k, a]) => row(k, a, kb))),
  ""
]
