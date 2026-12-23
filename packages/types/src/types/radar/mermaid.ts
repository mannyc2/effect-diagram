/**
 * Mermaid `radar-beta`: axes, curves with their values in order or by axis, and options.
 *
 * @since 1.0.0
 */
import * as K from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Problem from "@effect-diagram/doc/Problem"
import * as F from "@effect-diagram/grammar/Grammar"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Result from "effect/Result"
import * as String from "effect/String"
import { Radar } from "./index.ts"

const lines = /*#__PURE__*/ F.of(Radar)
/** The names Mermaid reads as axes and curves. */
const AXIS = /^(?!title|(?:axis|curve|max|min|ticks|graticule|showLegend|circle|polygon)$)[A-Za-z_]/
const NAME: F.Names = { re: "\\w(?:[-\\w]*\\w)?", read: (id) => ({ id }), write: globalThis.String }
/** The words shown for an axis or a curve, when they are not its id. */
const label: F.Piece<{ readonly label: string | undefined }> = /*#__PURE__*/ (() => ({
  re: `(${K.QUOTED.re})`,
  read: (to, [raw = ""]) => {
    const said = K.QUOTED.read(raw)
    if (said !== to["id"]) to["label"] = said
  },
  write: ({ label }) => (label === undefined ? undefined : K.QUOTED.write(F.str(label)))
}))()
const number = (v: unknown, { report }: F.Writing) => {
  if (globalThis.Number(v) < 0) report(K.unread(`${F.str(v)} in a radar chart`))
  return F.written(globalThis.Number(v))
}
const bound = <const K extends "min" | "max">(field: K) => ({
  ...F.num(field, `the ${field}`),
  write: (m: F.Fields, out: F.Writing) => (m[field] === undefined ? undefined : number(m[field], out))
})
const ticks: F.Piece<{ readonly ticks: number }> = /*#__PURE__*/ (() => ({
  ...F.num("ticks", "the ticks"),
  read: (to, [raw], cx) => {
    const said = globalThis.Number(raw)
    if (!globalThis.Number.isFinite(said)) return cx.fail(`the ticks are a number: ${raw}`)
    const n = Number.clamp(Math.ceil(said), { minimum: 0, maximum: 32 })
    if (n !== said) cx.report(K.lossy(`ticks ${raw} is ${n}`, "/ticks"))
    to["ticks"] = n
  }
}))()

/** A curve's values, in the axes' order or each after its axis's id. */
const values: F.Piece<{ readonly values: ReadonlyArray<number> }> = {
  re: "([^}]*)",
  read: (to, [raw = ""], cx) => {
    const said = Array.filter(Array.map(String.split(raw, ","), String.trim), (t) => t !== "")
    const all = Array.map(said, (t) => /^(?:(\w(?:[-\w]*\w)?)(?:\s*:\s*|\s+))?([+-]?(?:\d+(?:\.\d+)?|\.\d+))$/.exec(t))
    const [plain, named] = Array.partition(all, (e) => (e?.[1] === undefined ? Result.succeed(e) : Result.fail(e)))
    const what = `the curve ${F.str(to["id"])}`
    const bad = all.indexOf(null)
    if (bad >= 0) return cx.fail(`not a value: ${said[bad]}`)
    if (named.length > 0 && plain.length > 0) return cx.fail(`${what} gives some values by axis and some in order`)
    to["values"] = Array.map(plain, (e) => globalThis.Number(e?.[2]))
    if (named.length === 0) return
    const { id } = to
    cx.later(() => {
      const axes = Array.map(cx.parts("axes"), F.idOf)
      const by = new Map(Array.map(Array.reverse(named), (e) => [e?.[1] ?? "", globalThis.Number(e?.[2])]))
      const missing = Array.filter(axes, (a) => !by.has(a))
      const unknown = Array.filter(Array.map(named, (e) => e?.[1] ?? ""), (a) => !axes.includes(a))
      if (missing.length > 0 || axes.length === 0) {
        const none = axes.length === 0 ? "the chart has no axes" : `none for ${Array.join(missing, ", ")}`
        cx.report(Problem.make("syntax", "", `${what} gives values by axis, ${none}`))
      }
      if (unknown.length > 0) {
        cx.report(K.lossy(`${what} gives values for axes the chart has not: ${Array.join(unknown, ", ")}`))
      }
      Object.assign(cx.find("curves", F.str(id)) ?? {}, { values: Array.map(axes, (a) => by.get(a) ?? 0) })
    })
  },
  write: ({ values }, out) => Array.isArray(values) ? Array.join(Array.map(values, (v) => number(v, out)), ", ") : ""
}

/** Several axes, curves or options on a line, each on its own. */
const split = (text: string): ReadonlyArray<F.Line> =>
  Array.flatMap(K.lines(text), (l) => {
    const [, word = "", rest] =
      /^\s*(?:(axis|curve)\s+|(?=(?:showLegend|ticks|min|max|graticule)\s))(.*)$/s.exec(l.text) ?? []
    if (rest === undefined) return [l]
    const all = [...String.matchAll(rest, /(?:"(?:[^"\\]|\\.)*"|\{[^}]*\}|[^,"{]+)+/g)]
    return Array.map(all, ([text]) => ({ ...l, text: `${word} ${text}` }))
  })

export const grammar: K.Form = /*#__PURE__*/ (() => ({
  keyword: "radar-beta",
  header: { ...F.line`radar-beta${F.opt`:`}`, write: () => undefined },
  titled: true,
  expects: "an axis, a curve such as curve a{1, 2, 3}, or an option (showLegend, ticks, min, max or graticule)",
  lines: split,
  whole: /^/,
  takes: { "axes.id": AXIS, "curves.id": AXIS },
  statements: [
    K.meta("line"),
    lines.add("axes", F.line`axis ${F.name(NAME)}${F.opt`[${label}]`}`),
    lines.add("curves", F.line`curve ${F.name(NAME)}${F.opt`[${label}]`}{${values}}`),
    lines.own(F.line`showLegend ${F.words("legend", [[true, "true"], [false, "false"]])}`),
    lines.own(F.line`ticks ${ticks}`),
    lines.own(F.line`min ${bound("min")}`),
    lines.own(F.line`max ${bound("max")}`),
    lines.own(F.line`graticule ${F.words("graticule", K.same("circle", "polygon"))}`)
  ],
  config: { section: "radar", keys: { width: "width", height: "height" } }
}))()

export const mermaid = /*#__PURE__*/ Mermaid.make(Radar, grammar)
