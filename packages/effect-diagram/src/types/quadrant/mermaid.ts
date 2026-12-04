/**
 * Quadrant chart, part 4 of 4: the Mermaid grammar and codec. `quadrantChart`, `title`, `accTitle`, `accDescr`,
 * `x-axis` and `y-axis` (`low --> high`; a dangling arrow is kept on the low end's words, as Mermaid writes it),
 * `quadrant-1` to `quadrant-4` (top right, top left, bottom left, bottom right), points (`Name: [x, y]`, a class
 * after `:::`, then `radius`, `color`, `stroke-color` and `stroke-width` styles) and `classDef`. Front matter's
 * `config.quadrantChart` gives the chart's width and height (`chartWidth`, `chartHeight`); the rest of Mermaid's
 * quadrant config and theme (paddings, font sizes, fills) is reported `lossy`: looks set those.
 *
 * What Mermaid's quadrant chart cannot read back is written with an `unsupported` error: words that need quotes and
 * hold a double quote (or start with a backquote, or have spaces at their ends), a class name of other than word
 * characters, a colour not in hex, a radius or stroke width that is not whole, a class with no style, and an axis
 * with a high end and no low one.
 *
 * @since 1.0.0
 */
import * as Grammar from "../../Grammar.ts"
import * as Text from "../../internal/chartText.ts"
import * as Mermaid from "../../Mermaid.ts"
import { QUADRANTS } from "./draw.ts"
import { QuadrantChart as QuadrantType } from "./index.ts"
import type { QuadrantChart, Style } from "./model.ts"

type P = Grammar.Pattern<QuadrantChart>
type Ends = NonNullable<QuadrantChart["xAxis"]>
const HEX = /^#(?:[\dA-Fa-f]{6}|[\dA-Fa-f]{3})$/
/** A point: its name (quoted or bare), a class, the brackets, then styles. */
const POINT = /^("[^"]*"|.*?)(?::::(\w+))?\s*:\s*\[\s*([^,\]]*?)\s*,\s*([^\]]*?)\s*\](.*)$/s
const UNIT = /^(?:\d+(?:\.\d*)?|\.\d+)$/
/** What Mermaid's lexer takes as a keyword wherever a word starts. */
const KEYWORD = /(?:^|[^a-z])(?:title|acc(?:title|descr)|classdef|quadrantchart|quadrant-[1-4]|[xy]-axis)/i

const unquote = (s: string) => /^"`([\s\S]*)`"$/.exec(s)?.[1] ?? /^"([^"]*)"$/.exec(s)?.[1] ?? s
const unsupported = (report: Grammar.Report, message: string) =>
  report({ code: "unsupported", severity: "error", at: "", message: `Mermaid's quadrant chart reads no ${message}` })

/** Words as Mermaid reads them: bare when they are words, else quoted. */
const words = (s: string, report: Grammar.Report) => {
  if (/^[\p{L}\p{N}]+(?:[ -]+[\p{L}\p{N}]+)*$/u.test(s) && !KEYWORD.test(s)) return s
  if (s === "" || /["\n]|^[`\s]|\s$/.test(s)) unsupported(report, Text.quote(s))
  return `"${s}"`
}

/** Mermaid's point styles: `radius: 10, color: #ff3300, stroke-color: #10f0f0, stroke-width: 5px`. */
const styles = (s: string): Style =>
  s.trim() === "" ? {} : s.split(",").reduce((st: Style, kv) => {
    const [, k = "", v = ""] = /^\s*([\w-]+)\s*:\s*(\S*?)\s*$/.exec(kv) ?? []
    const hex = HEX.test(v) || HEX.test(`#${v}`) ? (v.startsWith("#") ? v : `#${v}`) : undefined
    if (k === "radius" && /^\d+$/.test(v)) return { ...st, radius: Number(v) }
    if (k === "color" && hex !== undefined) return { ...st, color: hex }
    if (k === "stroke-color" && hex !== undefined) return { ...st, strokeColor: hex }
    if (k === "stroke-width" && /^\d+px$/.test(v)) return { ...st, strokeWidth: parseInt(v, 10) }
    throw new Error(`not a style: ${kv.trim()}`)
  }, {})

const written = (st: Style, report: Grammar.Report) => {
  const whole = (n: number | undefined, what: string) => {
    if (n !== undefined && !Number.isInteger(n)) unsupported(report, `${what} ${n}; it takes whole px`)
  }
  const hex = (c: string | undefined) => {
    if (c !== undefined && !HEX.test(c)) unsupported(report, `colour ${c}; it takes #hex`)
  }
  whole(st.radius, "radius")
  whole(st.strokeWidth, "stroke width")
  hex(st.color)
  hex(st.strokeColor)
  return [
    ...(st.radius === undefined ? [] : [`radius: ${st.radius}`]),
    ...(st.color === undefined ? [] : [`color: ${st.color}`]),
    ...(st.strokeColor === undefined ? [] : [`stroke-color: ${st.strokeColor}`]),
    ...(st.strokeWidth === undefined ? [] : [`stroke-width: ${st.strokeWidth}px`])
  ].join(", ")
}

const header: P = { pattern: "quadrantChart", slots: {}, read: (m) => m, print: () => [{}] }

const axis: P = {
  pattern: "{axis:Word} {rest:Rest}",
  slots: { axis: { _tag: "Word", of: ["x-axis", "y-axis"] } },
  read: (m, v) => {
    const [low = "", high, more] = String(v["rest"]).split(/\s*--+>\s*/).map((s) => unquote(s.trim()))
    if (more !== undefined) throw new Error(`an axis has two ends: ${v["rest"]}`)
    const ends: Ends = {
      ...(low === "" ? {} : { low: high === "" ? `${low} →` : low }),
      ...(high === undefined || high === "" ? {} : { high })
    }
    return v["axis"] === "x-axis" ? { ...m, xAxis: ends } : { ...m, yAxis: ends }
  },
  print: (m, report) =>
    ([["x-axis", m.xAxis], ["y-axis", m.yAxis]] as const).flatMap(([name, a]) => {
      if (a === undefined || (a.low === undefined && a.high === undefined)) return []
      if (a.low === undefined) unsupported(report, `${name} with a high end and no low one`)
      const low = a.low === undefined ? "\"\"" : words(a.low, report)
      return [{ axis: name, rest: a.high === undefined ? low : `${low} --> ${words(a.high, report)}` }]
    })
}

const quadrant: P = {
  pattern: "quadrant-{n:Word} {rest:Rest}",
  slots: { n: { _tag: "Word", of: ["1", "2", "3", "4"] } },
  read: (m, v) => {
    const name = unquote(String(v["rest"]).trim())
    const q = QUADRANTS[Number(v["n"]) - 1] ?? "topRight"
    return name === "" ? m : { ...m, quadrants: { ...m.quadrants, [q]: name } }
  },
  print: (m, report) =>
    QUADRANTS.flatMap((q, i) => {
      const name = m.quadrants?.[q]
      return name === undefined ? [] : [{ n: String(i + 1), rest: words(name, report) }]
    })
}

const classDef: P = {
  pattern: "classDef {rest:Rest}",
  slots: {},
  read: (m, v) => {
    const [, name = "", rest = ""] = /^(\S+)\s+(.*)$/s.exec(String(v["rest"])) ?? []
    if (rest.trim() === "") throw new Error(`a class needs a name and styles: ${v["rest"]}`)
    return { ...m, classes: { ...m.classes, [name]: styles(rest) } }
  },
  print: (m, report) =>
    Object.entries(m.classes ?? {}).map(([name, st]) => {
      if (!/^\w+$/.test(name)) unsupported(report, `class name ${name}; a point names only word characters`)
      if (Object.keys(st).length === 0) unsupported(report, `class ${name} with no style`)
      return { rest: `${name} ${written(st, report)}` }
    })
}

const point: P = {
  pattern: "{rest:Rest}",
  slots: {},
  read: (m, v) => {
    const [, name = "", cls, x = "", y = "", rest = ""] = POINT.exec(String(v["rest"])) ?? []
    const label = unquote(name.trim())
    if (label === "" || !UNIT.test(x) || !UNIT.test(y) || Number(x) > 1 || Number(y) > 1) {
      throw new Error(`not a point (a name, then [x, y] from 0 to 1): ${String(v["rest"]).slice(0, 60)}`)
    }
    const p = { label, x: Number(x), y: Number(y), ...(cls === undefined ? {} : { class: cls }), ...styles(rest) }
    return { ...m, points: [...m.points, p] }
  },
  print: (m, report) =>
    m.points.map((p) => {
      if (p.class !== undefined && !/^\w+$/.test(p.class)) unsupported(report, `class name ${p.class}`)
      const st = written(p, report)
      const cls = p.class === undefined ? "" : `:::${p.class}`
      return { rest: `${words(p.label, report)}${cls}: [${Text.written(p.x)}, ${Text.written(p.y)}]${st && ` ${st}`}` }
    })
}

/** The quadrant chart grammar. */
export const grammar: Grammar.Grammar<QuadrantChart> = /*#__PURE__*/ Grammar.make<QuadrantChart>({
  keyword: "quadrantChart",
  empty: () => ({ points: [] }),
  // dprint-ignore
  patterns: [header, /*#__PURE__*/ Text.title(), /*#__PURE__*/ Text.accTitle(), /*#__PURE__*/ Text.accDescr(), axis, quadrant, classDef, point],
  readFront: (m, path, value) =>
    (path === "config.quadrantChart.chartWidth" || path === "config.quadrantChart.chartHeight") &&
      typeof value === "number" && value >= 1
      ? path.endsWith("Width") ? { ...m, width: value } : { ...m, height: value }
      : undefined,
  writeFront: (m) => Text.front(m, "quadrantChart", { chartWidth: m.width, chartHeight: m.height })
})

/** `quadrantChart` text in and out. */
export const mermaid: Mermaid.Codec<QuadrantChart> = /*#__PURE__*/ Mermaid.make(QuadrantType, grammar)
