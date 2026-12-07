/**
 * Mermaid `timeline` as a Grammar table: the header and its direction (`timeline TD`), `title`, `section`, and
 * period lines `period : event : event` (or `: event` continuing the last period).
 *
 * @since 1.0.0
 */
import * as Grammar from "../../Grammar.ts"
import * as R from "../../internal/formats/mermaid/index.ts"
import * as Mermaid from "../../Mermaid.ts"
import { Timeline as Type } from "./index.ts"
import type { Period, Timeline } from "./model.ts"

const header: Grammar.Pattern<Timeline> = {
  pattern: "timeline{rest:Rest}",
  read: (m, v, cx) => {
    const d = String(v["rest"] ?? "").trim().toUpperCase()
    if (d !== "" && d !== "LR" && d !== "TD") return cx.fail(`timeline takes LR or TD, not ${d}`)
    return d === "" ? m : { ...m, layout: { ...m.layout, direction: d === "TD" ? "TB" : "LR" } }
  }
}

const line: Grammar.Pattern<Timeline> = /*#__PURE__*/ R.stmt((m, raw, cx) => {
  const at = raw.indexOf(":")
  const [head, rest] = at < 0 ? [raw, ""] : [raw.slice(0, at), raw.slice(at)]
  const [first = "", ...events] = rest.split(/:\s+/)
  if (first !== "" || /#/.test(head)) return cx.fail(`"${raw.trim().slice(0, 60)}" is no period: write 2004 : event`)
  const own = events.map(R.brs).filter((e) => e !== "")
  if (head.trim() === "") {
    const last = m.periods.at(-1)
    if (last === undefined) return cx.fail("events need a period before them, such as 2004 : Facebook")
    return { ...m, periods: [...m.periods.slice(0, -1), { ...last, events: [...(last.events ?? []), ...own] }] }
  }
  const p: Period = { name: R.brs(head), ...R.inSection(cx), ...(own.length > 0 ? { events: own } : {}) }
  return { ...m, periods: [...m.periods, p] }
})

export const grammar: Grammar.Grammar<Timeline> = /*#__PURE__*/ (() =>
  Grammar.make<Timeline>({
    keyword: "timeline",
    empty: () => ({ periods: [] }),
    header,
    patterns: [...R.titles<Timeline>(), R.section<Timeline>(), line],
    front: {
      section: "timeline",
      fields: { disableMulticolor: { read: (m, v) => (typeof v === "boolean" ? m : undefined) } },
      write: (m) => R.orderFront(m, ["LR", "TB"])
    },
    write: (m, w, report) => {
      const [clean, d] = [R.cleaner(report), m.layout?.direction]
      const head = `timeline${d === "TB" ? " TD" : d === "LR" ? " LR" : ""}`
      w.block(head, () =>
        R.writeSectioned(
          m.periods,
          m.sections ?? [],
          w,
          (p) => {
            const evs = (p.events ?? []).map((e) => ` : ${clean(e, /:(?=\s)/g, "colon before a space")}`).join("")
            return `${clean(p.name, /[:#]/g, "colon or #")}${evs}`
          },
          report
        ))
    }
  }))()

export const mermaid = /*#__PURE__*/ Mermaid.make(Type, grammar)
