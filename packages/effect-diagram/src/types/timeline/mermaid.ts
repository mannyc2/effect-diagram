/**
 * Mermaid `timeline` as a Grammar table: the header and its direction (`timeline TD`), `title`, `section`, and
 * period lines `period : event : event`; a line that starts with a colon adds events to the last period, even across
 * a section line, as in Mermaid. `<br>` is a line break. `config.timeline.disableMulticolor` is read: colours are
 * the look's, one for every period.
 *
 * @since 1.0.0
 */
import type * as Grammar from "../../Grammar.ts"
import * as G from "../../Grammar.ts"
import * as K from "../../internal/order.ts"
import * as Mermaid from "../../Mermaid.ts"
import { Timeline as Type } from "./index.ts"
import type { Period, Timeline } from "./model.ts"

type P = Grammar.Pattern<Timeline>

const header: P = {
  pattern: "timeline{rest:Rest}",
  slots: {},
  read: (m, v, cx) => {
    if (cx.state["head"] === true) return line.read(m, { line: `timeline${v["rest"] ?? ""}` }, cx)
    cx.state["head"] = true
    const d = String(v["rest"] ?? "").trim().toUpperCase()
    if (d !== "" && d !== "LR" && d !== "TD") throw new Error(`timeline takes LR or TD, not ${d}`)
    return d === "" ? m : { ...m, layout: { ...m.layout, direction: d === "TD" ? "TB" : "LR" } }
  }
}

const section = /*#__PURE__*/ K.section<Timeline>()

/** A period line, or a line of events for the last period: each event starts at a colon and a space. */
const line: P = {
  pattern: "{line:Rest}",
  slots: {},
  read: (m, v, cx) => {
    const raw = String(v["line"] ?? "")
    const at = raw.indexOf(":")
    const [head, rest] = at < 0 ? [raw, ""] : [raw.slice(0, at), raw.slice(at)]
    const [first = "", ...events] = rest.split(/:\s+/)
    if (first !== "" || /#/.test(head)) throw new Error(`"${raw.trim().slice(0, 60)}" is no period: write 2004 : event`)
    const own = events.map(K.brs).filter((e) => e !== "")
    if (head.trim() === "") {
      const last = m.periods[m.periods.length - 1]
      if (last === undefined) throw new Error("events need a period before them, such as 2004 : Facebook")
      return { ...m, periods: [...m.periods.slice(0, -1), { ...last, events: [...(last.events ?? []), ...own] }] }
    }
    const p: Period = { name: K.brs(head), ...K.inSection(cx), ...(own.length > 0 ? { events: own } : {}) }
    return { ...m, periods: [...m.periods, p] }
  }
}

/** Sections as Mermaid holds them (`K.sectioned`), each period with its events after colons. */
const rows = (m: Timeline, report: Grammar.Report): ReadonlyArray<Grammar.Row<Timeline>> => {
  const [clean, d] = [K.cleaner(report), m.layout?.direction]
  const events = (p: Period) =>
    (p.events ?? []).map((e) => ` : ${clean(e, /:(?=\s)/g, "colon before a space")}`).join("")
  const row = (p: Period) => ({
    pattern: line,
    values: { line: `${clean(p.name, /[:#]/g, "colon or #")}${events(p)}` }
  })
  const out = K.sectioned(m.periods, m.sections ?? [], [section, row], report)
  return [{ pattern: header, values: { rest: d === "TB" ? " TD" : d === "LR" ? " LR" : "" }, children: out }]
}

const readFront = (m: Timeline, path: string, value: unknown): Timeline | undefined =>
  path === "config.timeline.disableMulticolor" && typeof value === "boolean" ? m : undefined

const writeFront = (m: Timeline) => K.front(m, ["LR", "TB"])

export const grammar = /*#__PURE__*/ (() =>
  G.make<Timeline>({
    keyword: "timeline",
    empty: () => ({ periods: [] }),
    patterns: [header, ...K.titles<Timeline>(), section, line],
    readFront,
    writeFront,
    rows
  }))()

export const mermaid = /*#__PURE__*/ Mermaid.make(Type, grammar)
