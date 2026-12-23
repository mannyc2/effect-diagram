/**
 * Mermaid `xychart`: an orientation, a title, two axes, and `bar` and `line` series whose values, in the order of the
 * categories, are the columns of the model's rows.
 *
 * @since 1.0.0
 */
import * as K from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as F from "@effect-diagram/grammar/Grammar"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { XyChart } from "./index.ts"

const NUMBER = "[+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)"
const QUOTED = "\"(?:[^\"\\\\]|\\\\.)*\""
/** A title: quoted, or words up to a list or a number. */
const TITLE = `(${QUOTED}|[^["\\d\\s+-][^["]*?)`
const POINT = /*#__PURE__*/ new RegExp(`^(${NUMBER})\\s*(${QUOTED})?$`)

/** The items of a list, split at the commas outside quotes. */
const ITEM = /(?<=^|,)(?:[^,"]|"(?:[^"\\]|\\.)*(?:"|$))*/gs
const itemsOf = (list: string) =>
  String.isNonEmpty(String.trim(list)) ? Array.map([...String.matchAll(list, ITEM)], ([item]) => String.trim(item)) : []

interface Point {
  readonly value: number
  readonly note: string
}
const isPoints = (u: unknown): u is ReadonlyArray<Point> => Array.isArray(u)
const pointsOf = ({ points }: F.Fields) => (isPoints(points) ? points : [])
const isNoted = (s: F.Fields) => s["kind"] === "line" && Array.some(pointsOf(s), (p) => p.note !== "")
const numbered = (n: number) => Array.makeBy(n, (i) => F.str(i + 1))

/** Makes the rows once every line is read: a category each, or a step of the axis's range, with each series' value. */
const makeRows = (cx: F.Reading): void => {
  if (cx.parts("rows").length > 0) return
  const { categories, x } = cx.model
  const series = cx.parts("series")
  const most = Math.max(0, Number.ReducerMax.combineAll(Array.map(series, (s) => pointsOf(s).length)))
  const { max, min } = Predicate.isObject(x) ? x : {}
  const lo = globalThis.Number(min)
  const step = most > 1 ? (globalThis.Number(max) - lo) / (most - 1) : 0
  const labels = Array.isArray(categories)
    ? categories
    : min === undefined
    ? numbered(most)
    : most === 0
    ? []
    : Array.makeBy(most, (i) => F.str(Number.round(lo + step * i, 6)))
  const noted = Array.some(series, isNoted)
  Array.forEach(labels, (label, r) => {
    const values = Array.map(series, (s) => pointsOf(s)[r]?.value ?? null)
    const notes = Array.map(series, (s) => (isNoted(s) ? pointsOf(s)[r]?.note ?? "" : ""))
    cx.add("rows", noted ? { label, values, notes } : { label, values })
  })
  Array.forEach(series, (s, i) => {
    const points = pointsOf(s)
    const name = `${F.str(s["kind"])} ${F.str(s["title"] ?? i + 1)}`
    const lossy = (message: string) => cx.report(K.lossy(`${name}${message}`, `/series/${i}`), s)
    const past = Array.map(points.slice(labels.length), (p) => F.str(p.value))
    if (past.length > 0) {
      lossy(` has ${points.length} values for ${labels.length} categories: ${Array.join(past, ", ")} not kept`)
    }
    if (s["kind"] === "bar" && Array.some(points, (p) => p.note !== "")) lossy(": point labels are kept for lines only")
  })
}

const title: F.Statement = {
  line: { re: "title\\s+(.*)" },
  read: ([said = ""], { model }) => void (model["title"] = K.unquote(said)),
  write: ({ line, model }) => {
    if (F.str(model["title"]) !== "") line(`title ${K.chartQuote(F.str(model["title"]))}`)
  }
}

/** `x-axis Month [jan, feb]`, or a title and a range: `y-axis "Sales" 0 --> 100`. */
const axis: F.Statement = {
  line: { re: `([xy])-axis(?:\\s*${TITLE})?(?:\\s*(${NUMBER})\\s*-->\\s*(${NUMBER})|\\s*\\[(.*)\\])?` },
  read: ([name = "", title, min, max, list], cx) => {
    if (list !== undefined && name === "y") return cx.fail("y-axis takes a title, then min --> max, and no categories")
    const said = {
      ...(title === undefined ? {} : { title: K.unquote(String.trim(title)) }),
      ...(min === undefined ? {} : { min: globalThis.Number(min), max: globalThis.Number(max) })
    }
    if (title === undefined && min === undefined) delete cx.model[name]
    else cx.model[name] = said
    if (name === "y") return
    if (list !== undefined) cx.model["categories"] = Array.map(itemsOf(list), (c) => K.unquote(c))
    else if (min !== undefined) delete cx.model["categories"]
    cx.later(() => makeRows(cx))
  },
  write: ({ line, model }) => {
    const labels = Array.map(F.partsOf(model, "rows"), (r) => F.str(r["label"]))
    const named = Array.join(labels, "\n") === Array.join(numbered(labels.length), "\n")
      ? ""
      : ` [${
        Array.join(
          Array.map(
            labels,
            (l) => (/^(?!(?:title|bar|line|horizontal|vertical|xychart)$)\w+$/i.test(l) ? l : K.chartQuote(l))
          ),
          ", "
        )
      }]`
    for (const name of ["x", "y"]) {
      const { max, min, title } = Predicate.isObject(model[name]) ? model[name] : {}
      const head = title === undefined ? "" : ` ${K.chartQuote(F.str(title))}`
      const rest = min !== undefined && max !== undefined
        ? ` ${F.written(globalThis.Number(min))} --> ${F.written(globalThis.Number(max))}`
        : name === "x"
        ? named
        : ""
      if (head + rest !== "") line(`${name}-axis${head}${rest}`)
    }
  }
}

/** `bar "Sales" [5, 6]`, a line's values each with the words by its point. */
const series: F.Statement = {
  line: { re: `(bar|line)(?:\\s*${TITLE})?\\s*\\[(.*)\\]` },
  read: ([kind, title, list = ""], cx) => {
    const items = itemsOf(list)
    const points = Array.flatMap(items, (item): ReadonlyArray<Point> => {
      const [, value, note = ""] = POINT.exec(item) ?? []
      return value === undefined ? [] : [{ value: globalThis.Number(value), note: K.unquote(note) }]
    })
    if (points.length < items.length) {
      return cx.fail(`not a value: ${F.brief(Array.filter(items, (i) => !POINT.test(i))[0] ?? "")}`)
    }
    const name = K.unquote(String.trim(title ?? ""))
    cx.add("series", { kind, ...(name === "" ? {} : { title: name }), points })
    cx.later(() => makeRows(cx))
  },
  write: ({ line, model }) => {
    const rows = F.partsOf(model, "rows")
    const cell = (r: F.Fields, field: string, i: number): unknown => Array.isArray(r[field]) ? r[field][i] : undefined
    Array.forEach(F.partsOf(model, "series"), ({ kind, title }, i) => {
      // Mermaid has no gaps: a series runs to its first.
      const said = Array.takeWhile(rows, (r) => Predicate.isNumber(cell(r, "values", i)))
      const values = Array.map(said, (r) => {
        const note = F.str(cell(r, "notes", i))
        const value = F.written(globalThis.Number(cell(r, "values", i)))
        return note === "" || kind !== "line" ? value : `${value} ${K.chartQuote(note)}`
      })
      const head = title === undefined ? "" : ` ${K.chartQuote(F.str(title))}`
      if (values.length > 0) line(`${F.str(kind)}${head} [${Array.join(values, ", ")}]`)
    })
  },
  done: (cx) => {
    delete cx.model["categories"]
    for (const s of cx.parts("series")) delete s["points"]
  }
}

export const grammar: K.Form = /*#__PURE__*/ (() => ({
  keyword: "xychart",
  aliases: ["xychart-beta"],
  header: F.line`xychart${{ re: "(?:-beta)?", read: () => {}, write: () => "" }}${F
    .opt` ${F.words("orientation", K.same("horizontal", "vertical"))}`}`,
  expects: "a title, an axis such as x-axis [jan, feb] or y-axis \"Sales\" 0 --> 100, or a series such as bar [5, 6]",
  titled: true,
  lines: K.lines,
  takes: Record.fromEntries(
    Array.map(
      ["title", "x.title", "y.title", "series.title", "rows.label", "rows.notes"],
      (at) => [at, /^(?!.*(?:"|%%))/s]
    )
  ),
  statements: [title, K.meta(), axis, series],
  config: {
    section: "xyChart",
    keys: {
      width: "width",
      height: "height",
      showDataLabel: "showValues",
      showDataLabelOutsideBar: { field: "", of: [[true]] },
      showLegend: "legend",
      chartOrientation: { field: "orientation", line: true }
    }
  }
}))()

/** `xychart` and `xychart-beta` text in and out. */
export const mermaid = /*#__PURE__*/ Mermaid.make(XyChart, grammar)
