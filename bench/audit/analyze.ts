/**
 * The audit's verdicts (s4's analyze-s4.py), from metrics-raw.json and the drawings: per drawing, whether each room's
 * drawing fits its width clean (no overflow, no label under 11 px, no word lost against the plain drawing), the
 * contrast per page and OS scheme, and the labels overflowing with other faces forced; then the sums over every
 * drawing, written to audit.json and printed.
 */
import * as Array from "effect/Array"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import { pipe } from "effect/Function"
import * as Number from "effect/Number"
import * as Path from "effect/Path"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Str from "effect/String"
import * as Json from "../lib/json.ts"
import { oneSpace } from "./json.ts"

// metrics-raw.json, as harness.js measured it: read field by field.
type Loose = any

const WIDTHS = [390, 768, 1440] as const
/** Each contrast verdict: its label, the run it reads and the box. */
const CONTRASTS = [
  ["light", "light_geist", "d1440n"],
  ["dark", "dark_geist", "d1440n"],
  ["mismatch", "mismatch_geist", "d1440n"],
  ["darkExplicit", "dark_explicit", "d1440n"],
  ["darkAuto", "dark_auto", "d1440n"],
  ["mismatchAuto", "mismatch_auto", "d1440n"]
] as const
const FACE_RUNS = ["light_systemui", "light_arial", "light_verdana", "light_times"]
const FACES = ["verdana", "arial", "systemui", "times"]
const NUM = /^[-+]?[\d.,]+[%kKMB]?$/

/** Text from an SVG: its tags dropped and its entities read. */
const plain = (s: string): string =>
  pipe(
    Str.replace(s, /<[^>]+>/g, ""),
    Str.replace(/&lt;/g, "<"),
    Str.replace(/&gt;/g, ">"),
    Str.replace(/&quot;/g, "\""),
    Str.replace(/&#39;/g, "'"),
    Str.replace(/&amp;/g, "&")
  )

/** Each <text> of an SVG as its lines: its tspans, or its own text when it has none. */
const textsOf = (svg: string): ReadonlyArray<ReadonlyArray<string>> =>
  Array.map(Array.fromIterable(Str.matchAll(svg, /<text\b[^>]*>([\s\S]*?)<\/text>/g)), ([, t]) => {
    const spans = Array.map(
      Array.fromIterable(Str.matchAll(t!, /<tspan\b[^>]*>([\s\S]*?)<\/tspan>/g)),
      ([, x]) => plain(x!)
    )
    return spans.length > 0 ? spans : [plain(t!)]
  })

/** A drawing's texts, or none when it was not drawn. */
const texts = Effect.fn("bench/audit/texts")(function*(file: string) {
  const fs = yield* FileSystem.FileSystem
  return (yield* fs.exists(file)) ? textsOf(yield* fs.readFileString(file)) : []
})

/** How many times each word appears, in the order the words first do. */
const words = (tx: ReadonlyArray<ReadonlyArray<string>>): ReadonlyMap<string, number> =>
  Array.reduce(
    Array.flatMap(tx, (parts) => Array.filter(Str.split(Array.join(parts, " "), /\s+/), Str.isNonEmpty)),
    new Map<string, number>(),
    (m, w) => m.set(w, (m.get(w) ?? 0) + 1)
  )

/** The words the drawing for a room lost against the plain drawing, how many are numbers, and the first 12. */
const lossOf = Effect.fn("bench/audit/lossOf")(function*(out: string, name: string, room: number) {
  const path = yield* Path.Path
  const base = words(yield* texts(path.join(out, "draw/default", `${name}.svg`)))
  const got = words(yield* texts(path.join(out, `draw/room${room}`, `${name}.svg`)))
  const lost = Array.flatMap(Array.fromIterable(base), ([w, k]) => {
    const missing = k - (got.get(w) ?? 0)
    return missing > 0 ? Array.replicate(w, missing) : []
  })
  return {
    lost: lost.length,
    lostNumbers: Array.filter(lost, (w) => NUM.test(w)).length,
    lostSample: Array.take(lost, 12)
  }
})

/** A run's measures by box. */
const byKey = (ms: ReadonlyArray<Loose>): Record<string, Loose> => Record.fromEntries(Array.map(ms, (m) => [m.key, m]))

const contrastOf = (m: Loose) => ({
  texts: m.contrast.text.n,
  textUnder4_5: m.contrast.text.under4_5,
  textMin: m.contrast.text.wcag.min,
  lines: m.contrast.lines.n,
  linesUnder3: m.contrast.lines.under3
})

/** One drawing's verdicts: per room width, per contrast run, per forced face, and Geist's at 1440 px. */
const verdicts = Effect.fn("bench/audit/verdicts")(function*(out: string, name: string, runs: Loose) {
  const g = byKey(runs.light_geist.measures)
  const widths = yield* Effect.forEach(WIDTHS, (w) =>
    Effect.map(lossOf(out, name, w), (L) => {
      const rn = g[`r${w}n`]
      const over = Math.max(0, rn.scrollWidth - w)
      const verdict = {
        overflowPx: over,
        natTextMin: rn.size.min,
        lost: L.lost,
        lostNumbers: L.lostNumbers,
        lostSample: L.lostSample,
        clean: over === 0 && rn.size.min >= 11 && L.lost === 0
      }
      return [`${w}`, verdict] as const
    }), { concurrency: 1 })
  const contrast = Array.flatMap(
    CONTRASTS,
    ([label, run, key]) => runs[run] === undefined ? [] : [[label, contrastOf(byKey(runs[run].measures)[key])] as const]
  )
  const faces = Array.map(FACE_RUNS, (run) => {
    const m = runs[run].measures[0]
    const face = {
      widthRatio: m.widthRatio,
      overflow: m.overflow.count,
      overlap: m.overlap.count,
      clipped: m.clipped.count
    }
    return [Str.split(run, "_")[1]!, face] as const
  })
  const G = g.d1440n
  return {
    widths: Record.fromEntries(widths),
    contrast: Record.fromEntries(contrast),
    faces: Record.fromEntries(faces),
    geist: { overflow: G.overflow.count, overlap: G.overlap.count, clipped: G.clipped.count }
  }
})

type Verdicts = Effect.Success<ReturnType<typeof verdicts>>

const sum = <A>(as: ReadonlyArray<A>, f: (a: A) => number): number => Array.reduce(as, 0, (s, a) => s + f(a))
const count = <A>(as: ReadonlyArray<A>, f: (a: A) => boolean): number => Array.filter(as, f).length

/** A contrast's sums over the drawings that have its run. */
const contrastSum = (cs: Array.NonEmptyReadonlyArray<Loose>) => ({
  textUnder4_5: sum(cs, (c) => c.textUnder4_5),
  texts: sum(cs, (c) => c.texts),
  linesUnder3: sum(cs, (c) => c.linesUnder3),
  lines: sum(cs, (c) => c.lines),
  // A drawing without texts has no minimum (null in metrics-raw.json), which counts as 0, as Math.min counted it.
  minText: Array.min(Array.map(cs, (c) => c.textMin ?? 0), Number.Order)
})

/** The sums over every drawing: clean widths, contrast per run, faces, and Geist's own. */
const summaryOf = (all: ReadonlyArray<Verdicts>, errors: number) => ({
  diagrams: all.length,
  errors,
  ...Record.fromEntries(Array.flatMap(WIDTHS, (w) => [
    [`clean${w}`, count(all, (d) => d.widths[w]!.clean)],
    [`wider${w}`, count(all, (d) => d.widths[w]!.overflowPx > 0)],
    [`under11_${w}`, count(all, (d) => d.widths[w]!.natTextMin < 11)],
    [`lostWords${w}`, sum(all, (d) => d.widths[w]!.lost)]
  ])),
  ...Record.fromEntries(Array.flatMap(CONTRASTS, ([label]) => {
    const cs: ReadonlyArray<Loose> = Array.filter(Array.map(all, (d) => d.contrast[label]), Predicate.isNotUndefined)
    return Array.isReadonlyArrayNonEmpty(cs) ? [[`contrast_${label}`, contrastSum(cs)] as const] : []
  })),
  ...Record.fromEntries(Array.map(FACES, (face) => {
    const sums = {
      overflowLabels: sum(all, (d) => d.faces[face]!.overflow),
      overflowDrawings: count(all, (d) => d.faces[face]!.overflow > 0),
      overlapPairs: sum(all, (d) => d.faces[face]!.overlap)
    }
    return [`face_${face}`, sums] as const
  })),
  geist: {
    overflow: sum(all, (d) => d.geist.overflow),
    overlap: sum(all, (d) => d.geist.overlap),
    clipped: sum(all, (d) => d.geist.clipped)
  }
})

/** The runs Chrome failed on, for a drawing. */
const failedRuns = (runs: Record<string, Loose>): ReadonlyArray<string> =>
  Array.map(Array.filter(Record.toEntries(runs), ([, v]) => v.error !== undefined), ([k]) => k)

/** metrics-raw.json and the drawings in `out` judged: audit.json written, the summary printed. */
export const analyze = Effect.fn("bench/audit/analyze")(function*(out: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const raw: Loose = yield* Json.read(path.join(out, "metrics-raw.json"))
  const entries = Record.toEntries(raw.diagrams as Record<string, Record<string, Loose>>)
  const errors = Array.flatMap(entries, ([name, runs]) => {
    const bad = failedRuns(runs)
    return bad.length > 0 ? [`${name}: ${Array.join(bad, ", ")}`] : []
  })
  const judged = yield* Effect.forEach(
    Array.filter(entries, ([, runs]) => failedRuns(runs).length === 0),
    ([name, runs]) => Effect.map(verdicts(out, name, runs), (d) => [name, d] as const),
    { concurrency: 1 }
  )
  const D = Record.fromEntries(judged)
  const summary = summaryOf(Record.values(D), errors.length)
  const audit = { load: raw.load, measuredAt: raw.measuredAt, ms: raw.ms, errors, summary, diagrams: D }
  yield* fs.writeFileString(path.join(out, "audit.json"), `${yield* oneSpace(audit)}\n`)
  yield* Console.log(yield* oneSpace(summary))
})
