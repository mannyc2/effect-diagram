/**
 * The audit stage: r11's render audit (bench/audit/audit.ts, in Chrome) over every type's corpus at once, judged by
 * the width and looks rows of budgets.json.
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import type * as PlatformError from "effect/PlatformError"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { loadCorpus } from "../lib/corpus.ts"
import type { Options } from "./options.ts"
import { fmt, judge, type Row } from "./rows.ts"
import { first, readJson, type Result, spawn } from "./script.ts"

/** The widths r11 draws each input at. */
const WIDTHS = [390, 768, 1440] as const

/** The codes that say a drawing gave something up at its width: a word lost with one of them is not silent. */
const SAYS_LOSS = new Set(["omitted", "overflow", "moved-label", "thinned-ticks", "form-changed", "lossy"])

/** What audit.ts left in its folder: its result, the probe's log of each drawing's problems, and the raw metrics. */
export interface Audited {
  readonly out: string
  readonly result: any
  readonly log: ReadonlyArray<any>
  readonly raw: any
}

// The words of a drawing's texts as audit.ts splits them (its `texts` and `words`), each text with its `data-mark`,
// so the width rows can leave out what the budgets row leaves out: a word broken after its hyphen ("mobile-" and
// "first"), a word that differs only in its outer punctuation ("7B:" against "7B"), and, where the drawing reports
// `thinned-ticks`, the labels of the axis ticks it thinned (a tick's mark ends in its index: `axis/top/3`, `axis.3`).
interface Texts {
  readonly mark: string
  readonly words: ReadonlyArray<string>
}

const unescapeXml = (s: string): string => {
  const angles = String.replace(String.replace(s, /&lt;/g, "<"), /&gt;/g, ">")
  return String.replace(String.replace(String.replace(angles, /&quot;/g, "\""), /&#39;/g, "'"), /&amp;/g, "&")
}

const TEXT = /<text\b([^>]*)>([\s\S]*?)<\/text>/g
const TSPAN = /<tspan\b[^>]*>([\s\S]*?)<\/tspan>/g
const TAG = /<[^>]+>/g
const MARK = /\bdata-mark="([^"]*)"/
const TICK_MARK = /^axis(?:[./][^./]+)*[./]\d+$/

/** A text's words, a word broken after its hyphen joined to the next. */
const wordsOf = (parts: ReadonlyArray<string>): ReadonlyArray<string> =>
  Array.reduce(
    Array.filter(String.split(Array.join(parts, " "), /\s+/), String.isNonEmpty),
    Array.empty<string>(),
    (words, w) => {
      const last = Array.last(words)
      return Option.isSome(last) && last.value.length > 1 && String.endsWith(last.value, "-")
        ? Array.append(Array.dropRight(words, 1), last.value + w)
        : Array.append(words, w)
    }
  )

/** An SVG's texts: each text's mark, and its words (its tspans' when it has any). */
const textsIn = (svg: string): ReadonlyArray<Texts> =>
  Array.map(Array.fromIterable(String.matchAll(svg, TEXT)), ([, attrs, t]) => {
    const spans = Array.map(
      Array.fromIterable(String.matchAll(t!, TSPAN)),
      ([, x]) => unescapeXml(String.replace(x!, TAG, ""))
    )
    const parts = Array.isReadonlyArrayNonEmpty(spans) ? spans : [unescapeXml(String.replace(t!, TAG, ""))]
    const mark = Option.getOrElse(Option.flatMap(String.match(attrs!, MARK), (m) => Array.get(m, 1)), () => "")
    return { mark, words: wordsOf(parts) }
  })

/** A drawing's texts, or none when there is no such file. */
const textsOf = Effect.fn("bench/release/audit/textsOf")(function*(file: string) {
  const fs = yield* FileSystem.FileSystem
  return (yield* fs.exists(file)) ? textsIn(yield* fs.readFileString(file)) : Array.empty<Texts>()
})

const bareWord = (w: string): string => String.replace(w, /^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, "")

/** How often each bare word appears in the texts, in the order the words first appear. */
const tally = (texts: ReadonlyArray<Texts>): Map<string, number> =>
  Array.reduce(
    Array.flatMap(texts, (t) => Array.filter(Array.map(t.words, bareWord), String.isNonEmpty)),
    new Map<string, number>(),
    (counts, w) => counts.set(w, (counts.get(w) ?? 0) + 1)
  )

/** The words a room's drawing loses against the plain one, with those three left out. */
const lostLeftOut = Effect.fn("bench/release/audit/lostLeftOut")(
  function*(out: string, name: string, room: number, thinned: boolean) {
    const path = yield* Path.Path
    const plainTexts = yield* textsOf(path.join(out, "draw/default", `${name}.svg`))
    const ticks = new Set<string>(
      thinned
        ? Array.flatMap(
          Array.filter(plainTexts, (t) => TICK_MARK.test(t.mark)),
          (t: Texts) => Array.map(t.words, bareWord)
        )
        : []
    )
    const base = tally(plainTexts)
    const got = tally(yield* textsOf(path.join(out, `draw/room${room}`, `${name}.svg`)))
    const missing = ([w, k]: readonly [string, number]): number => k - (got.get(w) ?? 0)
    const lost = Array.filter(Array.fromIterable(base), (entry) => !ticks.has(entry[0]) && missing(entry) > 0)
    return Array.flatMap(lost, (entry) => Array.replicate(entry[0], missing(entry)))
  }
)

/** The codes of a drawing's problems: the probe logs each as "code: message". */
const codesOf = (problems: ReadonlyArray<unknown>): Set<string> =>
  new Set(
    Array.map(problems, (p) =>
      Predicate.isString(p)
        ? String.slice(p, 0, Option.getOrElse(String.indexOf(p, ":"), () => 0))
        : `${(p as any)?.code}`)
  )

const problemsAt = (log: ReadonlyArray<any>, name: string, width: number): ReadonlyArray<unknown> =>
  first(log, (e) => e.name === name && e.width === width)?.problems ?? []

const typeOf = (name: string): string => String.replace(name, /-\d{3}$/, "")

/** The audit's drawings by type, in the order the types first appear. */
const byTypeOf = (D: Readonly<Record<string, any>>) => Array.groupBy(Record.toEntries(D), ([name]) => typeOf(name))

/** The first six of a list, and how many more. */
const sample = (xs: ReadonlyArray<string>): string | undefined =>
  xs.length === 0
    ? undefined
    : `${Array.join(Array.take(xs, 6), "; ")}${xs.length > 6 ? `; ${xs.length - 6} more` : ""}`

const notes = (...xs: ReadonlyArray<string | undefined>): string | undefined => {
  const joined = Array.join(Array.filter(xs, Predicate.isNotUndefined), "; ")
  return joined === "" ? undefined : joined
}

/** A drawing at a width, with the codes of the problems it reported there. */
interface Cell {
  readonly name: string
  readonly width: number
  readonly at: any
  readonly codes: Set<string>
}

// The width row: no word lost without a problem, every drawing inside its room or saying `scrolls`, no text under
// 12 px; and the clean counts at 390 px the row lists. A word broken after its hyphen or differing only in its outer
// punctuation is not lost (the row's "counting hyphens" and "punctuation left out"; NOTES: flowchart #111, wardley
// #18, xychart's "7B:"); a drawing with no text (gantt-006 has no task) has no text under any size.
const widthRows = Effect.fn("bench/release/audit/widthRows")(function*(B: any, audited: Audited) {
  const cells = Array.flatMap(
    Record.toEntries(audited.result.diagrams as Readonly<Record<string, any>>),
    ([name, d]) =>
      Array.map(WIDTHS, (width): Cell => ({
        name,
        width,
        at: d.widths[width],
        codes: codesOf(problemsAt(audited.log, name, width))
      }))
  )
  const losing = Array.filter(
    cells,
    (c) => c.at.lost > 0 && !Array.some(Array.fromIterable(c.codes), (code) => SAYS_LOSS.has(code))
  )
  const lost = yield* Effect.forEach(
    losing,
    (c) => Effect.map(lostLeftOut(audited.out, c.name, c.width, false), (words) => ({ c, words })),
    { concurrency: 1 }
  )
  const silent = Array.map(
    Array.filter(lost, (l) => l.words.length > 0),
    ({ c, words }) => `${c.name} at ${c.width}: ${Array.join(Array.take(words, 4), " ")}`
  )
  const hyphened = Array.map(
    Array.filter(lost, (l) => l.words.length === 0),
    ({ c }) => `${c.name} at ${c.width} (${Array.join(Array.take(c.at.lostSample as ReadonlyArray<string>, 4), " ")})`
  )
  const unsaid = Array.map(
    Array.filter(cells, (c) => c.at.overflowPx > 0 && !c.codes.has("scrolls")),
    (c) => `${c.name} at ${c.width}: ${fmt(c.at.overflowPx)} px`
  )
  const textless = new Set(Array.map(Array.filter(cells, (c) => Predicate.isNullish(c.at.natTextMin)), (c) => c.name))
  const small = Array.map(
    Array.filter(cells, (c) => !Predicate.isNullish(c.at.natTextMin) && c.at.natTextMin < B.width.textUnderPx),
    (c) => `${c.name} at ${c.width}: ${fmt(c.at.natTextMin)} px`
  )
  const hyphenNote = hyphened.length > 0
    ? `not lost, broken after a hyphen or in punctuation: ${sample(hyphened)}`
    : undefined
  const textlessNote = textless.size > 0
    ? `no text to measure: ${Array.join(Array.fromIterable(textless), ", ")}`
    : undefined
  return [
    judge(
      "width: words lost with no problem saying so (drawings x widths)",
      silent.length,
      "count",
      B.width.silentLosses,
      { note: notes(sample(silent), hyphenNote) }
    ),
    judge("width: wider than the room with no `scrolls` (drawings x widths)", unsaid.length, "count", 0, {
      note: sample(unsaid)
    }),
    judge(`width: text under ${B.width.textUnderPx} px at natural size (drawings x widths)`, small.length, "count", 0, {
      note: notes(sample(small), textlessNote)
    })
  ]
})

/** Whether a drawing is clean at 390 px with what the row leaves out left out. */
const cleanLeftOut = (
  audited: Audited,
  name: string,
  d: any
): Effect.Effect<boolean, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> => {
  const at = d.widths[390]
  const fits = at.overflowPx === 0 && (at.natTextMin === null || at.natTextMin >= 11)
  if (!fits) return Effect.succeed(false)
  const thinned = codesOf(problemsAt(audited.log, name, 390)).has("thinned-ticks")
  return Effect.map(lostLeftOut(audited.out, name, 390, thinned), (lost) => lost.length === 0)
}

/** The width row's clean counts at 390 px, by its key, with the types each counts. */
const LISTED: ReadonlyArray<readonly [string, ReadonlyArray<string>]> = [
  ["flowchart", ["flowchart"]],
  ["sequence", ["sequence"]],
  ["gantt", ["gantt"]],
  ["pie and xychart", ["pie", "xychart"]]
]

// The clean counts at 390 px. The row's figures were counted over the spikes' inputs ("6 of 16" gantt), which are not
// the corpus's (11 gantt today), so a count is held at the row's share of the corpus's drawings; where the row says
// what it leaves out ("16 of 16 with generated tick labels left out, each thinning reported"; "14 of 14 with
// punctuation left out"), that form is the one held, for every drawing, and r11's own count is in the note.
const cleanRow = Effect.fn("bench/release/audit/cleanRow")(
  function*(B: any, quick: boolean, audited: Audited, key: string, types: ReadonlyArray<string>) {
    const text = `${B.width.clean390AtLeast[key] ?? ""}`
    const drawings = Array.filter(
      Record.toEntries(audited.result.diagrams as Readonly<Record<string, any>>),
      ([n]) => Array.contains(types, typeOf(n))
    )
    const r11 = Array.filter(drawings, ([, d]) => d.widths[390].clean).length
    const leftOut = String.match(text, /(\d+) of (\d+) with ([^;(]+?) left out/)
    if (Option.isSome(leftOut)) {
      const missed = yield* Effect.filter(
        drawings,
        ([n, d]) => Effect.map(cleanLeftOut(audited, n, d), (clean) => !clean),
        { concurrency: 1 }
      )
      return judge(
        `width: ${key} clean at 390 px with ${String.trim(leftOut.value[3]!)} left out, of ${drawings.length}`,
        drawings.length - missed.length,
        "count",
        quick ? undefined : drawings.length,
        {
          atLeast: true,
          note: notes(
            missed.length > 0 ? `not clean: ${Array.join(Array.map(missed, ([n]) => n), ", ")}` : undefined,
            `r11's rule ${r11} of ${drawings.length}`,
            `the row: ${text}`
          )
        }
      )
    }
    const strict = Option.getOrUndefined(String.match(text, /^(\d+) of (\d+)/))
    const least = globalThis.Number(strict?.[1])
    const of = globalThis.Number(strict?.[2])
    const share = of === drawings.length ? least : Number.round((least / of) * drawings.length, 2)
    return judge(
      `width: ${key} clean at 390 px (r11's rule), of ${drawings.length}`,
      r11,
      "count",
      quick ? undefined : share,
      {
        atLeast: true,
        note: notes(
          of === drawings.length ? undefined : `held at the row's share, ${least} of ${of}`,
          `the row: ${text}`
        )
      }
    )
  }
)

/** r11's clean count at each width, by type: reported, held by no row. */
const byTypeRow = (D: Readonly<Record<string, any>>): Row => ({
  name: "width: clean at 390 / 768 / 1440 px by type (r11's rule)",
  unit: "",
  verdict: "info",
  note: Array.join(
    Array.map(Record.toEntries(byTypeOf(D)), ([type, drawings]) => {
      const clean = Array.map(WIDTHS, (w) => `${Array.filter(drawings, ([, d]) => d.widths[w]?.clean).length}`)
      return `${type} ${Array.join(clean, "/")} of ${drawings.length}`
    }),
    ", "
  )
})

/** The audit's runs, by the scheme the looks row names. */
const RUN_OF: Readonly<Record<string, string>> = {
  light: "light_geist",
  dark: "dark_geist",
  mismatch: "mismatch_geist",
  darkExplicit: "dark_explicit",
  darkAuto: "dark_auto",
  mismatchAuto: "mismatch_auto"
}

/** A drawing's measures at 1440 px in one run, and whether the drawing reports low contrast itself. */
interface Measured {
  readonly name: string
  readonly m: any
  readonly said: boolean
}

const reports = (log: ReadonlyArray<any>, name: string, code: string): boolean =>
  codesOf(first(log, (e) => e.name === name && e.variant === "default")?.problems ?? []).has(code)

const measuredIn = (audited: Audited, run: string): Array<Measured> =>
  Array.getSomes(
    Array.map(Record.toEntries((audited.raw?.diagrams ?? {}) as Readonly<Record<string, any>>), ([name, runs]) =>
      Option.map(
        Option.fromNullishOr(first(runs[run]?.measures, (x) =>
          x.key === "d1440n")),
        (m): Measured => ({ name, m, said: reports(audited.log, name, "low-contrast") })
      ))
  )

/** The items of a list a drawing reports itself (`said`), or does not. */
const itemsOf = (xs: ReadonlyArray<{ readonly said: boolean; readonly item: string }>, said: boolean) =>
  Array.map(Array.filter(xs, (x) => x.said === said), (x) => x.item)

// The looks row: texts at 4.5:1 and lines at 3:1 in every scheme, at 1440 px. Gridlines are exempt (their paint's
// class names the grid token), and so are casings, strokes in the canvas colour that draw the ground under a line
// (xychart's line over bars): like a gridline, a casing identifies nothing. A pair the drawing reports as
// `low-contrast` (an author's own colours, say) is not silent: it is listed in the note, not counted. Texts are
// measured rows; lines are a target by the row's own kind ("a target for lines"), so a line miss is open. The
// harness judges a line against the paint under its middle and a boundary against the colour it separates (PLAN.md,
// s4-plan-7): a shape's own stroke against the page, a boundary drawn on its own (a slice's rim, a curve's outline
// over its area) against what lies under its shape there.
const schemeRows = (B: any, audited: Audited, scheme: string, run: string): Array<Row> => {
  const measured = measuredIn(audited, run)
  const textsN = Number.sumAll(Array.map(measured, ({ m }) => m.contrast.text.n))
  const linesN = Number.sumAll(Array.map(measured, ({ m }) => m.contrast.lines.n))
  if (textsN === 0 && linesN === 0) return []
  const texts = Array.flatMap(
    measured,
    ({ m, name, said }) =>
      Array.map(
        (m.contrast.text.under4_5Items ?? []) as ReadonlyArray<any>,
        (t) => ({ said, item: `${name} ${t.id} ${t.w}:1` })
      )
  )
  const lines = Array.flatMap(
    measured,
    ({ m, name, said }) =>
      Array.map((m.contrast.lines.under3Items ?? []) as ReadonlyArray<any>, (l) => ({
        said,
        cls: `${l.cls}`,
        item: `${name} ${l.cls} ${l.w}:1`
      }))
  )
  const grid = Array.filter(lines, (l) => /grid/.test(l.cls)).length
  const casings = Array.filter(lines, (l) => !/grid/.test(l.cls) && l.cls === "ed-s-canvas").length
  const held = Array.filter(lines, (l) => !/grid/.test(l.cls) && l.cls !== "ed-s-canvas")
  const textsSaid = itemsOf(texts, true)
  const textsSilent = itemsOf(texts, false)
  const linesSaid = itemsOf(held, true)
  const linesSilent = itemsOf(held, false)
  return [
    judge(
      `looks ${scheme}: texts under 4.5:1 the drawing does not report`,
      textsSilent.length,
      "count",
      B.looks["labelsUnder4.5"],
      {
        note: notes(
          `of ${textsN} texts`,
          textsSaid.length > 0 ? `${textsSaid.length} more reported as low-contrast` : undefined,
          sample(textsSilent)
        )
      }
    ),
    judge(
      `looks ${scheme}: lines under 3:1 the drawing does not report, gridlines exempt`,
      linesSilent.length,
      "count",
      B.looks.identifyingLinesUnder3,
      {
        kind: "target",
        note: notes(
          `of ${linesN} lines, ${grid} gridlines and ${casings} casings exempt`,
          linesSaid.length > 0 ? `${linesSaid.length} more reported as low-contrast` : undefined,
          sample(linesSilent)
        )
      }
    )
  ]
}

/** audit.ts's result, log and metrics against budgets.json: the width rows, the clean counts, and the looks rows. */
export const auditRows = Effect.fn("bench/release/auditRows")(function*(B: any, quick: boolean, audited: Audited) {
  const width = yield* widthRows(B, audited)
  const clean = yield* Effect.forEach(LISTED, ([key, types]) => cleanRow(B, quick, audited, key, types), {
    concurrency: 1
  })
  const looks = Array.flatMap(Record.toEntries(RUN_OF), ([scheme, run]) => schemeRows(B, audited, scheme, run))
  const errors = (audited.result.errors ?? []) as ReadonlyArray<string>
  return [
    ...width,
    ...clean,
    byTypeRow(audited.result.diagrams),
    ...looks,
    judge("audit: drawings Chrome could not measure", errors.length, "count", 0, { note: sample(errors) })
  ]
})

/** Every type's corpus as the audit's inputs, <type>-<index>.mmd; five a type with --quick. */
const writeInputs = Effect.fn("bench/release/audit/writeInputs")(function*(quick: boolean, inputs: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  yield* fs.makeDirectory(inputs, { recursive: true })
  const corpus = yield* loadCorpus()
  const files = Array.flatMap(Record.toEntries(corpus.files), ([file, texts]) => {
    const type = String.replace(file, /-docs\.json$/, "")
    return Array.map(
      Array.take(texts, quick ? 5 : texts.length),
      (text, i) => [path.join(inputs, `${type}-${String.padStart(`${i}`, 3, "0")}.mmd`), text] as const
    )
  })
  yield* Effect.forEach(files, ([file, text]) => fs.writeFileString(file, text), { concurrency: 1, discard: true })
})

/** r11's render audit over every type's corpus at once, judged by the width and looks rows. */
export const audit = Effect.fn("bench/release/audit")(function*(options: Options) {
  const path = yield* Path.Path
  const out = path.join(options.dir, "audit")
  const inputs = path.join(out, "corpus")
  yield* writeInputs(options.quick, inputs)
  const ran = yield* spawn(options, "audit", [
    options.bun,
    // audit.ts draws with the library's source, as `bun run audit` runs it, and refuses the built dist/.
    "--conditions=@effect-diagram/source",
    "bench/audit/audit.ts",
    "--out",
    out,
    "--inputs",
    inputs,
    "--chrome",
    options.chrome
  ])
  const result = yield* readJson(path.join(out, "audit.json"))
  if (result === undefined) {
    return { rows: [], runs: [ran], failed: `audit.ts wrote nothing (exit ${ran.code})` } satisfies Result
  }
  const audited: Audited = {
    out,
    result,
    log: ((yield* readJson(path.join(out, "draw/log.json"))) ?? []) as ReadonlyArray<any>,
    raw: yield* readJson(path.join(out, "metrics-raw.json"))
  }
  const D = result.diagrams as Readonly<Record<string, any>>
  return {
    rows: yield* auditRows(options.budgets, options.quick, audited),
    runs: [ran],
    artifacts: [options.rel(path.join(out, "audit.json"))],
    note: `${Record.size(D)} drawings of ${Record.size(byTypeOf(D))} types; Chrome ${options.chrome}`
  } satisfies Result
})
