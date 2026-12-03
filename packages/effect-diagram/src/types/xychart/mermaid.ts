/**
 * XY chart, part 4 of 4: the Mermaid grammar and codec. `xychart` or `xychart-beta` with an orientation, `title`,
 * `x-axis` (a title, then categories in brackets or a `min --> max` range), `y-axis` (a title and a range), `bar` and
 * `line` series with optional titles and point labels, `accTitle`, `accDescr`, and `config.xyChart` front matter.
 * Mermaid's series become the model's rows: values past the last category have nowhere to go and are reported
 * `lossy`, never cut silently; a series shorter than the categories leaves gaps (`null`). Theme colours are Mermaid's
 * theme and are reported `lossy`: looks set colours.
 *
 * @since 1.0.0
 */
import * as Grammar from "../../Grammar.ts"
import * as Text from "../../internal/chartText.ts"
import * as Mermaid from "../../Mermaid.ts"
import type * as Problem from "../../Problem.ts"
import { XyChart as XyChartType } from "./index.ts"
import type { XyChart } from "./model.ts"

type P = Grammar.Pattern<XyChart>
interface Plot {
  readonly kind: "bar" | "line"
  readonly title: string | undefined
  readonly points: ReadonlyArray<{ readonly value: number; readonly note: string }>
  readonly span: Problem.Span
}
interface State {
  categories?: Array<string> | undefined
  xTitle?: string | undefined
  xRange?: readonly [number, number] | undefined
  yTitle?: string | undefined
  yRange?: readonly [number, number] | undefined
  plots: Array<Plot>
}

/** Each read's scratch, by the read's state record. */
const STATES = /*#__PURE__*/ new WeakMap<object, State>()
const stateOf = (state: Record<string, unknown>): State => {
  let s = STATES.get(state)
  if (s === undefined) STATES.set(state, s = { plots: [] })
  return s
}

/** Splits `a, "b, c", d` at commas outside quotes. */
const items = (inside: string): Array<string> => {
  const out: Array<string> = []
  let [cur, quoted] = ["", false]
  for (const c of inside) {
    if (c === "\"") quoted = !quoted
    if (c === "," && !quoted) [out[out.length], cur] = [cur.trim(), ""]
    else cur += c
  }
  if (cur.trim() !== "" || out.length > 0) out.push(cur.trim())
  return out
}

const UNESCAPE = /\\(.)/g
const unquote = (s: string): string =>
  s.length >= 2 && s.startsWith("\"") && s.endsWith("\"") ? s.slice(1, -1).replace(UNESCAPE, "$1") : s

/** A leading title (quoted, or bare words before a `[` or a number), then the rest. */
const titled = (rest: string): { readonly title: string | undefined; readonly rest: string } => {
  const t = rest.trim()
  const q = /^"((?:[^"\\]|\\.)*)"\s*([\s\S]*)$/.exec(t)
  if (q !== null) return { title: (q[1] ?? "").replace(UNESCAPE, "$1"), rest: q[2] ?? "" }
  const bare = /^([^["\d\s+-][^["]*?)\s*(\[[\s\S]*|[+-]?\d[\s\S]*)?$/.exec(t)
  if (bare !== null && !/^[+-]?\.?\d/.test(t)) return { title: (bare[1] ?? "").trim(), rest: bare[2] ?? "" }
  return { title: undefined, rest: t }
}

const NUMBER = "[+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)"
const RANGE = /*#__PURE__*/ new RegExp(`^(${NUMBER})\\s*-->\\s*(${NUMBER})$`)
const POINT = /*#__PURE__*/ new RegExp(`^(${NUMBER})\\s*("(?:[^"\\\\]|\\\\.)*")?$`)
const BARE = /^[A-Za-z0-9_]+$/

const header: P = {
  pattern: "xychart{rest:Rest}",
  slots: {},
  read: (m, v) => {
    const t = /^(?:-beta)?\s*(horizontal|vertical)?$/.exec(String(v["rest"] ?? "").trim())
    if (t === null) throw new Error(`the xychart header does not read: xychart${v["rest"]}`)
    return t[1] === "horizontal" || t[1] === "vertical" ? { ...m, orientation: t[1] } : m
  },
  print: (m) => [{ rest: m.orientation === undefined ? "" : ` ${m.orientation}` }]
}

const title: P = {
  pattern: "title {t:Rest}",
  slots: {},
  read: (m, v) => ({ ...m, title: unquote(String(v["t"]).trim()) }),
  print: (m) => (m.title === undefined || m.title === "" || m.title.includes("\n") ? [] : [{ t: Text.quote(m.title) }])
}

const axis = (name: "x" | "y"): P => ({
  pattern: `${name}-axis{rest:Rest}`,
  slots: {},
  read: (m, v, cx) => {
    const s = stateOf(cx.state)
    const { title: t, rest } = titled(String(v["rest"] ?? ""))
    const r = rest.trim()
    if (name === "x") s.xTitle = t
    else s.yTitle = t
    const [range, list] = [RANGE.exec(r), /^\[([\s\S]*)\]$/.exec(r)]
    if (range !== null) {
      const at = [Number(range[1]), Number(range[2])] as const
      if (name === "x") [s.xRange, s.categories] = [at, undefined]
      else s.yRange = at
    } else if (list !== null && name === "x") {
      ;[s.categories, s.xRange] = [items(list[1] ?? "").map(unquote), undefined]
    } else if (r !== "") {
      throw new Error(
        `${name}-axis takes a title, then ${name === "x" ? "[categories] or " : ""}min --> max: ${r.slice(0, 60)}`
      )
    }
    return m
  },
  print: (m) => {
    const a = name === "x" ? m.x : m.y
    const head = a?.title === undefined ? "" : ` ${Text.quote(a.title)}`
    if (a?.min !== undefined && a.max !== undefined) {
      return [{ rest: `${head} ${Text.written(a.min)} --> ${Text.written(a.max)}` }]
    }
    if (name === "x" && !m.rows.every((r, i) => r.label === String(i + 1))) {
      return [{
        rest: `${head} [${m.rows.map((r) => (BARE.test(r.label) ? r.label : Text.quote(r.label))).join(", ")}]`
      }]
    }
    return head === "" ? [] : [{ rest: head }]
  }
})

/** `bar` and `line` lines, in the model's series order (Mermaid lists them in one order across both kinds). */
const series: P = {
  pattern: "{kind:Word}{rest:Rest}",
  slots: { kind: { _tag: "Word", of: ["bar", "line"] } },
  read: (m, v, cx) => {
    const kind = v["kind"] === "line" ? "line" : "bar"
    const { title: t, rest } = titled(String(v["rest"] ?? ""))
    const list = /^\[([\s\S]*)\]$/.exec(rest.trim())
    if (list === null) throw new Error(`${kind} takes an optional title, then [values]: ${rest.slice(0, 60)}`)
    const points = items(list[1] ?? "").map((it) => {
      const p = POINT.exec(it)
      if (p === null) throw new Error(`not a value: ${it.slice(0, 40)}`)
      return { value: Number(p[1]), note: p[2] === undefined ? "" : unquote(p[2]) }
    })
    stateOf(cx.state).plots.push({ kind, title: t, points, span: cx.span })
    return m
  },
  print: (m, report) =>
    m.series.map((s, i) => {
      const head = s.title === undefined ? "" : ` ${Text.quote(s.title)}`
      // Mermaid has no gap: trailing gaps are left off, and one before a value is written 0 and said.
      let last = m.rows.length
      while (last > 0 && (m.rows[last - 1]?.values[i] ?? null) === null) last--
      const values = m.rows.slice(0, last).map((r) => {
        const v = r.values[i] ?? null
        if (v === null) {
          report({
            code: "lossy",
            severity: "info",
            at: "",
            message: `${r.label} has a gap in series ${i + 1}, written 0`
          })
        }
        const note = r.notes?.[i] ?? ""
        return `${Text.written(v ?? 0)}${note === "" || s.kind !== "line" ? "" : ` ${Text.quote(note)}`}`
      })
      return { kind: s.kind, rest: `${head} [${values.join(", ")}]` }
    })
}

const finish = (model: XyChart, cx: Grammar.Context<XyChart>): XyChart => {
  const s = stateOf(cx.state)
  const n = s.categories?.length ?? Math.max(0, ...s.plots.map((p) => p.points.length))
  const [lo, hi] = s.xRange ?? [0, 0]
  const at = (i: number) => String(n <= 1 ? lo : Math.round((lo + ((hi - lo) * i) / (n - 1)) * 1e6) / 1e6)
  const labels = s.categories ?? Array.from({ length: n }, (_, i) => (s.xRange === undefined ? String(i + 1) : at(i)))
  s.plots.forEach((p, i) => {
    const name = `${p.kind} ${p.title ?? i + 1}`
    if (p.points.length > n) {
      const past = p.points.slice(n).map((x) => x.value)
      const message = `${name} has ${p.points.length} values for ${n} categories: ${past.join(", ")} not kept`
      cx.report({ code: "lossy", severity: "warning", at: `/series/${i}`, message, span: p.span })
    }
    if (p.kind === "bar" && p.points.some((x) => x.note !== "")) {
      cx.report({
        code: "lossy",
        severity: "info",
        at: `/series/${i}`,
        message: `${name}: point labels are kept for lines only`,
        span: p.span
      })
    }
  })
  const noted = s.plots.some((p) => p.kind === "line" && p.points.some((x) => x.note !== ""))
  const axisOf = (t: string | undefined, range: readonly [number, number] | undefined) =>
    t === undefined && range === undefined
      ? undefined
      : { ...(t === undefined ? {} : { title: t }), ...(range === undefined ? {} : { min: range[0], max: range[1] }) }
  const [x, y] = [axisOf(s.xTitle, s.xRange), axisOf(s.yTitle, s.yRange)]
  return {
    ...model,
    ...(x === undefined ? {} : { x }),
    ...(y === undefined ? {} : { y }),
    series: s.plots.map((
      p
    ) => (p.title === undefined || p.title === "" ? { kind: p.kind } : { kind: p.kind, title: p.title })),
    rows: labels.map((label, r) => ({
      label,
      values: s.plots.map((p) => p.points[r]?.value ?? null),
      ...(noted ? { notes: s.plots.map((p) => (p.kind === "line" ? p.points[r]?.note ?? "" : "")) } : {})
    }))
  }
}

/** The XY chart grammar. */
export const grammar: Grammar.Grammar<XyChart> = /*#__PURE__*/ Grammar.make<XyChart>({
  keyword: "xychart",
  aliases: ["xychart-beta"],
  empty: () => ({ series: [], rows: [] }),
  // dprint-ignore
  patterns: [header, title, /*#__PURE__*/ Text.accTitle(), /*#__PURE__*/ Text.accDescr(), /*#__PURE__*/ axis("x"), /*#__PURE__*/ axis("y"), series],
  finish,
  readFront: (m, path, value) => {
    const key = path.startsWith("config.xyChart.") ? path.slice(15) : ""
    if ((key === "width" || key === "height") && typeof value === "number" && value >= 1) return { ...m, [key]: value }
    if (key === "showDataLabel" && typeof value === "boolean") return { ...m, showValues: value }
    if (key === "showDataLabelOutsideBar" && value === true) return m
    if (key === "showLegend" && typeof value === "boolean") return { ...m, legend: value }
    if (key === "chartOrientation" && (value === "horizontal" || value === "vertical")) {
      return { ...m, orientation: m.orientation ?? value }
    }
    return undefined
  },
  writeFront: (m) =>
    Text.front(m, "xyChart", { width: m.width, height: m.height, showDataLabel: m.showValues, showLegend: m.legend })
})

/** `xychart` and `xychart-beta` text in and out. */
export const mermaid: Mermaid.Codec<XyChart> = /*#__PURE__*/ Mermaid.make(XyChartType, grammar)
