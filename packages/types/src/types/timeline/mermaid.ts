/**
 * Mermaid `timeline`: `section` lines, and periods as `when : event : event`, or `: event` for one more.
 *
 * @since 1.0.0
 */
import * as K from "@effect-diagram/core/kit/MermaidForm"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as F from "@effect-diagram/grammar/Form"
import * as Array from "effect/Array"
import * as String from "effect/String"
import { Timeline } from "./index.ts"

const lines = /*#__PURE__*/ F.of(Timeline)
const WHEN = /*#__PURE__*/ K.bare(/[:#]/, "[^:#]+?")
const EVENT = /*#__PURE__*/ K.bare(/:(?=\s)/)

/** Each event after a colon and a space. */
const events: F.Piece<{ readonly events: ReadonlyArray<string> | undefined }> = {
  re: "(:\\s.*)?",
  read: (to, [raw = ""]) => {
    const all = Array.filter(Array.map(String.split(raw, /:\s+/), EVENT.read), (e) => e !== "")
    if (all.length > 0) to["events"] = all
  },
  write: ({ events }) =>
    Array.isArray(events) ? Array.join(Array.map(events, (e) => ` : ${EVENT.write(F.str(e))}`), "") : ""
}

const header: F.Piece<unknown> = {
  re: "timeline(?:\\s+(\\S.*))?",
  read: (m, [way], cx) => {
    if (way === undefined) return
    if (!/^(LR|TD)$/i.test(way)) return cx.fail(`timeline takes LR or TD, not ${way}`)
    m["layout"] = { direction: /TD/i.test(way) ? "TB" : "LR" }
  },
  write: (m) => {
    const { direction } = K.layoutOf(m)
    return `timeline${direction === "TB" ? " TD" : direction === "LR" ? " LR" : ""}`
  }
}

export const grammar: K.Form = /*#__PURE__*/ (() => ({
  keyword: "timeline",
  header,
  directed: ["LR", "TB"],
  expects: "a section, or a period such as 2004 : Facebook",
  lines: K.lines,
  statements: [
    K.meta("front"),
    lines.group("sections", K.SECTION, K.SECTIONED),
    {
      line: { re: "(:\\s.*)" },
      read: (got, cx) => {
        const last = Array.fromIterable(cx.parts("periods")).at(-1)
        const said: F.Fields = {}
        events.read(said, got, cx)
        if (last === undefined) return cx.fail("events need a period before them, such as 2004 : Facebook")
        F.merge(last, said)
      }
    },
    lines.add("periods", F.line`${F.text("name", WHEN)}${events}`)
  ],
  config: {
    section: "timeline",
    keys: { disableMulticolor: { read: (m, v) => typeof v === "boolean" ? m : undefined } }
  }
}))()

export const mermaid = /*#__PURE__*/ Mermaid.make(Timeline, grammar)
