/**
 * Quadrant chart, part 4 of 4: the Mermaid grammar and codec. `quadrantChart`, `title`, `accTitle`, `accDescr`,
 * `x-axis`/`y-axis`, `quadrant-1..4`, points (`Name: [x, y]` with `:::class` and styles), `classDef`, and
 * `config.quadrantChart` front matter.
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Grammar from "@effect-diagram/grammar/Grammar"
import * as Array from "effect/Array"
import * as Record from "effect/Record"
import * as String from "effect/String"
import * as Struct from "effect/Struct"
import { QUADRANTS } from "./draw.ts"
import { QuadrantChart as QuadrantType } from "./index.ts"
import type { QuadrantChart, Style } from "./model.ts"

type P = Grammar.Pattern<QuadrantChart>
type Cx = Grammar.Context<QuadrantChart>
type Ends = NonNullable<QuadrantChart["xAxis"]>

const HEX = /^#(?:[\dA-Fa-f]{6}|[\dA-Fa-f]{3})$/
const POINT = /^("[^"]*"|.*?)(?::::(\w+))?\s*:\s*\[\s*([^,\]]*?)\s*,\s*([^\]]*?)\s*\](.*)$/s
const UNIT = /^(?:\d+(?:\.\d*)?|\.\d+)$/
const KEYWORD = /(?:^|[^a-z])(?:title|acc(?:title|descr)|classdef|quadrantchart|quadrant-[1-4]|[xy]-axis)/i

const strip = (s: string) => /^"`([\s\S]*)`"$/.exec(s)?.[1] ?? /^"([^"]*)"$/.exec(s)?.[1] ?? s
const bad = (report: Grammar.Report, message: string) =>
  R.unsupported(report, `Mermaid's quadrant chart reads no ${message}`)

const words = (s: string, report: Grammar.Report) => {
  if (/^[\p{L}\p{N}]+(?:[ -]+[\p{L}\p{N}]+)*$/u.test(s) && !KEYWORD.test(s)) return s
  if (s === "" || /["\n]|^[`\s]|\s$/.test(s)) bad(report, R.chartQuote(s))
  return `"${s}"`
}

const styles = (s: string, cx: Cx): Style | undefined => {
  if (String.trim(s) === "") return {}
  let st: Style = {}
  for (const kv of String.split(s, ",")) {
    const [, k = "", v = ""] = /^\s*([\w-]+)\s*:\s*(\S*?)\s*$/.exec(kv) ?? []
    const hex = HEX.test(v) || HEX.test(`#${v}`) ? (String.startsWith(v, "#") ? v : `#${v}`) : undefined
    if (k === "radius" && /^\d+$/.test(v)) st = { ...st, radius: Number(v) }
    else if (k === "color" && hex !== undefined) st = { ...st, color: hex }
    else if (k === "stroke-color" && hex !== undefined) st = { ...st, strokeColor: hex }
    else if (k === "stroke-width" && /^\d+px$/.test(v)) st = { ...st, strokeWidth: parseInt(v, 10) }
    else {
      cx.fail(`not a style: ${String.trim(kv)}`)
      return undefined
    }
  }
  return st
}

const formatStyle = (st: Style, report: Grammar.Report) => {
  if (st.radius !== undefined && !Number.isInteger(st.radius)) bad(report, `radius ${st.radius}; it takes whole px`)
  if (st.strokeWidth !== undefined && !Number.isInteger(st.strokeWidth)) {
    bad(report, `stroke width ${st.strokeWidth}; it takes whole px`)
  }
  if (st.color !== undefined && !HEX.test(st.color)) bad(report, `colour ${st.color}; it takes #hex`)
  if (st.strokeColor !== undefined && !HEX.test(st.strokeColor)) bad(report, `colour ${st.strokeColor}; it takes #hex`)
  return Array.join([
    ...(st.radius === undefined ? [] : [`radius: ${st.radius}`]),
    ...(st.color === undefined ? [] : [`color: ${st.color}`]),
    ...(st.strokeColor === undefined ? [] : [`stroke-color: ${st.strokeColor}`]),
    ...(st.strokeWidth === undefined ? [] : [`stroke-width: ${st.strokeWidth}px`])
  ], ", ")
}

const axis: P = {
  pattern: "{axis:Word} {rest:Rest}",
  slots: { axis: { _tag: "Word", of: ["x-axis", "y-axis"] } },
  read: (m, v, cx) => {
    const [low, high, more] = Array.map(
      String.split(globalThis.String(v["rest"]), /\s*--+>\s*/),
      (s) => strip(String.trim(s))
    )
    if (more !== undefined) return cx.fail(`an axis has two ends: ${Grammar.text(v, "rest")}`)
    const ends: Ends = {
      ...(low === "" ? {} : { low: high === "" ? `${low} →` : low }),
      ...(high === undefined || high === "" ? {} : { high })
    }
    return v["axis"] === "x-axis" ? { ...m, xAxis: ends } : { ...m, yAxis: ends }
  }
}

const quadrant: P = {
  pattern: "quadrant-{n:Word} {rest:Rest}",
  slots: { n: { _tag: "Word", of: ["1", "2", "3", "4"] } },
  read: (m, v) => {
    const name = strip(String.trim(globalThis.String(v["rest"])))
    const q = QUADRANTS[Number(v["n"]) - 1] ?? "topRight"
    return name === "" ? m : { ...m, quadrants: { ...m.quadrants, [q]: name } }
  }
}

const classDef: P = /*#__PURE__*/ R.rest("classDef", (m, raw, cx) => {
  const [, name = "", rest = ""] = /^(\S+)\s+(.*)$/s.exec(raw) ?? []
  if (String.trim(rest) === "") return cx.fail(`a class needs a name and styles: ${raw}`)
  const st = styles(rest, cx)
  return st === undefined ? undefined : { ...m, classes: { ...m.classes, [name]: st } }
})

const point: P = /*#__PURE__*/ R.stmt((m, raw, cx) => {
  const [, name = "", cls, x = "", y = "", rest = ""] = POINT.exec(raw) ?? []
  const label = strip(String.trim(name))
  if (label === "" || !UNIT.test(x) || !UNIT.test(y) || Number(x) > 1 || Number(y) > 1) {
    return cx.fail(`not a point (a name, then [x, y] from 0 to 1): ${String.slice(raw, 0, 60)}`)
  }
  const st = styles(rest, cx)
  if (st === undefined) return
  return { ...m, points: [...m.points, { label, x: Number(x), y: Number(y), ...(cls && { class: cls }), ...st }] }
})

/** The quadrant chart grammar. */
export const grammar: Grammar.Grammar<QuadrantChart> = /*#__PURE__*/ Grammar.make<QuadrantChart>({
  keyword: "quadrantChart",
  empty: () => ({ points: [] }),
  header: /*#__PURE__*/ R.header("quadrantChart"),
  // dprint-ignore
  patterns: [/*#__PURE__*/ R.title(), /*#__PURE__*/ R.accTitle(true), /*#__PURE__*/ R.accDescr(true), axis, quadrant, classDef, point],
  front: {
    section: "quadrantChart",
    fields: {
      chartWidth: /*#__PURE__*/ R.num("width", { min: 1 }),
      chartHeight: /*#__PURE__*/ R.num("height", { min: 1 })
    },
    write: (m) => R.chartFront(m)
  },
  write: (m, w, report) => {
    w.line("quadrantChart")
    R.writeChartMeta(m, w)
    for (const [name, a] of [["x-axis", m.xAxis], ["y-axis", m.yAxis]] as const) {
      if (a === undefined || (a.low === undefined && a.high === undefined)) continue
      if (a.low === undefined) bad(report, `${name} with a high end and no low one`)
      const low = a.low === undefined ? "\"\"" : words(a.low, report)
      w.line(`${name} ${a.high === undefined ? low : `${low} --> ${words(a.high, report)}`}`)
    }
    Array.forEach(QUADRANTS, (q, i) => {
      const name = m.quadrants?.[q]
      if (name !== undefined) w.line(`quadrant-${i + 1} ${words(name, report)}`)
    })
    for (const [name, st] of Record.toEntries(m.classes ?? {})) {
      if (!/^\w+$/.test(name)) bad(report, `class name ${name}; a point names only word characters`)
      if (Struct.keys(st).length === 0) bad(report, `class ${name} with no style`)
      w.line(`classDef ${name} ${formatStyle(st, report)}`)
    }
    for (const p of m.points) {
      if (p.class !== undefined && !/^\w+$/.test(p.class)) bad(report, `class name ${p.class}`)
      const st = formatStyle(p, report)
      const cls = p.class === undefined ? "" : `:::${p.class}`
      w.line(`${words(p.label, report)}${cls}: [${R.written(p.x)}, ${R.written(p.y)}]${st && ` ${st}`}`)
    }
  }
})

/** `quadrantChart` text in and out. */
export const mermaid: Mermaid.Codec<QuadrantChart> = /*#__PURE__*/ Mermaid.make(QuadrantType, grammar)
