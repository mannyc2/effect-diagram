/**
 * Mermaid `timeline` as a Grammar table: the header and its direction (`timeline TD`), `title`, `section`, and
 * period lines `period : event : event` (or `: event` continuing the last period).
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Grammar from "@effect-diagram/grammar/Grammar"
import type * as Layout from "@effect-diagram/layout/Layout"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { Timeline as Type } from "./index.ts"
import type { Period, Timeline } from "./model.ts"

const header: Grammar.Pattern<Timeline> = {
  pattern: "timeline{rest:Rest}",
  read: (m, v, cx) => {
    const d = String.toUpperCase(String.trim(globalThis.String(v["rest"] ?? "")))
    if (d !== "" && d !== "LR" && d !== "TD") return cx.fail(`timeline takes LR or TD, not ${d}`)
    const layout: Layout.Settings = m.layout ?? {}
    return d === "" ? m : { ...m, layout: { ...layout, direction: d === "TD" ? "TB" : "LR" } }
  }
}

const line: Grammar.Pattern<Timeline> = /*#__PURE__*/ R.stmt((m, raw, cx) => {
  const [head, rest] = Option.match(String.indexOf(raw, ":"), {
    onNone: () => [raw, ""] as const,
    onSome: (at) => [String.slice(raw, 0, at), String.slice(raw, at)] as const
  })
  const [first, ...events] = String.split(rest, /:\s+/)
  if (first !== "" || /#/.test(head)) {
    return cx.fail(`"${String.slice(String.trim(raw), 0, 60)}" is no period: write 2004 : event`)
  }
  const own = Array.filter(Array.map(events, R.brs), (e) => e !== "")
  if (String.trim(head) === "") {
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
      const clean = R.cleaner(report)
      const d = m.layout?.direction
      const head = `timeline${d === "TB" ? " TD" : d === "LR" ? " LR" : ""}`
      w.block(head, () =>
        R.writeSectioned(
          m.periods,
          m.sections ?? [],
          w,
          (p) => {
            const evs = Array.join(
              Array.map(p.events ?? [], (e) => ` : ${clean(e, /:(?=\s)/g, "colon before a space")}`),
              ""
            )
            return `${clean(p.name, /[:#]/g, "colon or #")}${evs}`
          },
          report
        ))
    }
  }))()

export const mermaid = /*#__PURE__*/ Mermaid.make(Type, grammar)
