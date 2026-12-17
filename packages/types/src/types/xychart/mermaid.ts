/**
 * XY chart, part 4 of 4: the Mermaid grammar and codec. `xychart` or `xychart-beta` with orientation, `title`,
 * `x-axis`, `y-axis`, `bar` and `line` series with optional point labels, and `config.xyChart` front matter.
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as M from "@effect-diagram/core/kit/Model"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Grammar from "@effect-diagram/grammar/Grammar"
import * as Array from "effect/Array"
import * as JsonPointer from "effect/JsonPointer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { XyChart as XyChartType } from "./index.ts"
import type { XyChart } from "./model.ts"

interface Plot {
  readonly kind: "bar" | "line"
  readonly title: string | undefined
  readonly points: ReadonlyArray<{ readonly value: number; readonly note: string }>
  readonly span: Problem.Span
}
const init = () => ({
  ...R.titled(),
  orientation: R.opt<XyChart["orientation"]>(),
  categories: R.opt<Array<string>>(),
  xSpan: R.opt<Problem.Span>(),
  xTitle: R.opt<string>(),
  xRange: R.opt<readonly [number, number]>(),
  yTitle: R.opt<string>(),
  yRange: R.opt<readonly [number, number]>(),
  plots: R.arr<Plot>()
})
type State = ReturnType<typeof init>

const titled = (rest: string): { readonly title: string | undefined; readonly rest: string } => {
  const t = String.trim(rest)
  const q = /^"((?:[^"\\]|\\.)*)"\s*([\s\S]*)$/.exec(t)
  if (q !== null) return { title: R.unescape(q[1] ?? ""), rest: q[2] ?? "" }
  const bare = /^([^["\d\s+-][^["]*?)\s*(\[[\s\S]*|[+-]?\d[\s\S]*)?$/.exec(t)
  if (bare !== null && !/^[+-]?\.?\d/.test(t)) return { title: String.trim(bare[1] ?? ""), rest: bare[2] ?? "" }
  return { title: undefined, rest: t }
}

const NUMBER = "[+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)"
const RANGE = /*#__PURE__*/ new RegExp(`^(${NUMBER})\\s*-->\\s*(${NUMBER})$`)
const POINT = /*#__PURE__*/ new RegExp(`^(${NUMBER})\\s*("(?:[^"\\\\]|\\\\.)*")?$`)
const BARE = /^[A-Za-z0-9_]+$/

const header: Grammar.Pattern<State> = {
  pattern: "xychart{rest:Rest}",
  read: (s, v, cx) => {
    const t = /^(?:-beta)?\s*(horizontal|vertical)?$/.exec(String.trim(globalThis.String(v["rest"] ?? "")))
    if (t === null) return cx.fail(`the xychart header does not read: xychart${Grammar.text(v, "rest")}`)
    if (t[1] === "horizontal" || t[1] === "vertical") s.orientation = t[1]
  }
}

const axis = (name: "x" | "y"): Grammar.Pattern<State> => ({
  pattern: `${name}-axis{rest:Rest}`,
  read: (s, v, cx) => {
    const { title: t, rest } = titled(globalThis.String(v["rest"] ?? ""))
    const r = String.trim(rest)
    if (name === "x") s.xTitle = t
    else s.yTitle = t
    const range = RANGE.exec(r)
    const list = /^\[([\s\S]*)\]$/.exec(r)
    if (range !== null) {
      const at = [globalThis.Number(range[1]), globalThis.Number(range[2])] as const
      if (name === "y") s.yRange = at
      else {
        s.xRange = at
        s.categories = undefined
        s.xSpan = cx.span
      }
    } else if (list !== null && name === "x") {
      s.categories = Array.map(R.splitComma(list[1] ?? ""), (c) => R.unquote(c))
      s.xRange = undefined
      s.xSpan = cx.span
    } else if (r !== "") {
      cx.fail(
        `${name}-axis takes a title, then ${name === "x" ? "[categories] or " : ""}min --> max: ${
          String.slice(r, 0, 60)
        }`
      )
    }
  }
})

const series: Grammar.Pattern<State> = {
  pattern: "{kind:Word}{rest:Rest}",
  slots: { kind: { _tag: "Word", of: ["bar", "line"] } },
  read: (s, v, cx) => {
    const kind = v["kind"] === "line" ? "line" : "bar"
    const { title: t, rest } = titled(globalThis.String(v["rest"] ?? ""))
    const list = /^\[([\s\S]*)\]$/.exec(String.trim(rest))
    if (list === null) return cx.fail(`${kind} takes an optional title, then [values]: ${String.slice(rest, 0, 60)}`)
    const points: Array<{ readonly value: number; readonly note: string }> = []
    for (const it of R.splitComma(list[1] ?? "")) {
      const p = POINT.exec(it)
      if (p === null) return cx.fail(`not a value: ${String.slice(it, 0, 40)}`)
      points.push({ value: globalThis.Number(p[1]), note: p[2] === undefined ? "" : R.unquote(p[2]) })
    }
    s.plots.push({ kind, title: t, points, span: cx.span })
  }
}

const finish = (s: State, cx: Grammar.Context<State>): XyChart => {
  const n = s.categories?.length ??
    Math.max(0, Number.ReducerMax.combineAll(Array.map(s.plots, (p) => p.points.length)))
  const [lo, hi] = s.xRange ?? [0, 0]
  const at = (i: number) => globalThis.String(n <= 1 ? lo : Number.round(lo + ((hi - lo) * i) / (n - 1), 6))
  const labels = s.categories ??
    globalThis.Array.from({ length: n }, (_, i) => (s.xRange === undefined ? globalThis.String(i + 1) : at(i)))
  Array.forEach(s.plots, (p, i) => {
    const name = `${p.kind} ${p.title ?? i + 1}`
    if (p.points.length > n) {
      const past = Array.map(p.points.slice(n), (x) => globalThis.String(x.value))
      R.lossy(
        cx,
        `${name} has ${p.points.length} values for ${n} categories: ${Array.join(past, ", ")} not kept`,
        `/series/${i}`,
        p.span
      )
    }
    if (p.kind === "bar" && Array.some(p.points, (x) => x.note !== "")) {
      R.lossy(cx, `${name}: point labels are kept for lines only`, `/series/${i}`, p.span)
    }
  })
  const noted = Array.some(s.plots, (p) => p.kind === "line" && Array.some(p.points, (x) => x.note !== ""))
  const axisOf = (t: string | undefined, range: readonly [number, number] | undefined) =>
    t === undefined && range === undefined
      ? undefined
      : { ...(t === undefined ? {} : { title: t }), ...(range === undefined ? {} : { min: range[0], max: range[1] }) }
  const x = axisOf(s.xTitle, s.xRange)
  const y = axisOf(s.yTitle, s.yRange)
  const outSeries = Array.map(
    s.plots,
    (p) => p.title === undefined || p.title === "" ? { kind: p.kind } : { kind: p.kind, title: p.title }
  )
  const rows = Array.map(labels, (label, r) => ({
    label,
    values: Array.map(s.plots, (p) => p.points[r]?.value ?? null),
    ...(noted ? { notes: Array.map(s.plots, (p) => (p.kind === "line" ? p.points[r]?.note ?? "" : "")) } : {})
  }))
  R.flushSpans(cx, "series", s.plots, (p) => p.span)
  const rowSpan = s.xSpan ?? s.plots[0]?.span
  if (rowSpan !== undefined) R.flushSpans(cx, "rows", rows, () => rowSpan)
  return {
    ...R.plainFront(s),
    ...(s.orientation === undefined ? {} : { orientation: s.orientation }),
    ...(x === undefined ? {} : { x }),
    ...(y === undefined ? {} : { y }),
    series: outSeries,
    rows
  }
}

const writeAxis = (m: XyChart, name: "x" | "y", w: Grammar.Writer): void => {
  const a = name === "x" ? m.x : m.y
  const head = a?.title === undefined ? "" : ` ${R.chartQuote(a.title)}`
  if (a?.min !== undefined && a.max !== undefined) {
    return w.line(`${name}-axis${head} ${R.written(a.min)} --> ${R.written(a.max)}`)
  }
  if (name === "x" && !Array.every(m.rows, (r, i) => r.label === globalThis.String(i + 1))) {
    const cats = Array.join(Array.map(m.rows, (r) => (BARE.test(r.label) ? r.label : R.chartQuote(r.label))), ", ")
    return w.line(`x-axis${head} [${cats}]`)
  }
  if (head !== "") w.line(`${name}-axis${head}`)
}

/** The XY chart grammar. */
export const grammar: Grammar.Grammar<XyChart> = /*#__PURE__*/ Grammar.make<XyChart, State>({
  keyword: "xychart",
  aliases: ["xychart-beta"],
  init,
  header,
  patterns: [
    /*#__PURE__*/ R.title((t) => R.unquote(String.trim(t))),
    /*#__PURE__*/ R.accTitle(true),
    /*#__PURE__*/ R.accDescr(true),
    /*#__PURE__*/ axis("x"),
    /*#__PURE__*/ axis("y"),
    series
  ],
  finish,
  front: {
    section: "xyChart",
    fields: {
      width: /*#__PURE__*/ R.num("width", /*#__PURE__*/ M.bounds(XyChartType, "width")),
      height: /*#__PURE__*/ R.num("height", /*#__PURE__*/ M.bounds(XyChartType, "height")),
      showDataLabel: /*#__PURE__*/ R.bool("showValues"),
      showDataLabelOutsideBar: { read: (m, v) => (v === true ? m : undefined) },
      showLegend: /*#__PURE__*/ R.bool("legend"),
      chartOrientation: {
        read: (m, v) => (v === "horizontal" || v === "vertical" ? { ...m, orientation: m.orientation ?? v } : undefined)
      }
    },
    write: (m) => R.chartFront(m)
  },
  write: (m, w, report) => {
    w.line(`xychart${m.orientation === undefined ? "" : ` ${m.orientation}`}`)
    R.writeChartMeta(m, w, R.chartQuote)
    writeAxis(m, "x", w)
    writeAxis(m, "y", w)
    Array.forEach(m.series, (s, i) => {
      const key = s.id ?? `#${i}`
      const head = s.title === undefined ? "" : ` ${R.chartQuote(s.title)}`
      const name = `the ${s.kind} series ${s.title ?? key}`
      // Mermaid writes a series up to its first gap; the values after that are lost.
      const gap = Array.findFirstIndex(m.rows, (r) => (r.values[i] ?? null) === null)
      const upTo = Option.getOrElse(gap, () => m.rows.length)
      const left = Array.countBy(m.rows.slice(upTo), (r) => (r.values[i] ?? null) !== null)
      if (Option.exists(gap, (k) => k === 0)) {
        return R.lossy(
          { report },
          `${name} starts with a gap; it is not written`,
          `/series/${JsonPointer.escapeToken(key)}`
        )
      }
      if (s.id !== undefined) {
        R.lossy({ report }, `Mermaid holds no series id: ${s.id} is lost`, `/series/${JsonPointer.escapeToken(key)}/id`)
      }
      if (left > 0) {
        R.lossy(
          { report },
          `${name} has a gap at ${m.rows[upTo]?.label}: the ${left} values after it are not written`,
          `/series/${JsonPointer.escapeToken(key)}`
        )
      }
      const values = Array.map(m.rows.slice(0, upTo), (r) => {
        const note = r.notes?.[i] ?? ""
        if (note !== "" && s.kind !== "line") {
          R.lossy(
            { report },
            `Mermaid keeps point labels on lines only: ${note}`,
            `/rows/${JsonPointer.escapeToken(r.label)}/notes/${i}`
          )
        }
        return `${R.written(r.values[i] ?? 0)}${note === "" || s.kind !== "line" ? "" : ` ${R.chartQuote(note)}`}`
      })
      w.line(`${s.kind}${head} [${Array.join(values, ", ")}]`)
    })
  }
})

/** `xychart` and `xychart-beta` text in and out. */
export const mermaid: Mermaid.Codec<XyChart> = /*#__PURE__*/ Mermaid.make(XyChartType, grammar)
