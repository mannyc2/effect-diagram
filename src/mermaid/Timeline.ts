/**
 * Mermaid's `timeline` text as a timeline, and a timeline back as Mermaid. Reading takes `timeline`, with `LR` or
 * `TD` after it, a `title` line, `section` lines, a period on its own line, and its events after colons, on the
 * period's line or on lines of their own that begin with a colon, which belong to the last period read, even
 * across a section line, as in Mermaid. A period before the first section forms the
 * first group, with no section name. `accTitle` and `accDescr` are read and left out; `disableMulticolor`
 * comes from the config.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/timeline/lexer.ts, parser.ts, db.ts), Copyright (c) 2026
 * kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
 */
import { Result, Schema } from "effect"
import * as Reader from "../internal/model/Reader.ts"
import type { Group, Model, Period } from "../types/Timeline.ts"
import { type as timeline } from "../types/Timeline.ts"
import { unread, stopped } from "../internal/mermaid/Tokenizer.ts"
import { isSpace, isWord } from "../internal/mermaid/Chars.ts"
import { accessibility, keywordAt, lineEnd, skipTrivia, type Tokens } from "../internal/mermaid/Scan.ts"
import { read as readSource, titled } from "./Source.ts"
import * as ConfigSection from "./ConfigSection.ts"
import * as Grammar from "./Grammar.ts"

/** The timeline's section of the config. */
const TIMELINE = /* @__PURE__ */ ConfigSection.make("timeline", { disableMulticolor: Schema.Boolean })

const enum T {
  END,
  EOF,
  INVALID,
  NEWLINE,
  timeline,
  timeline_lr,
  timeline_td,
  title,
  acc_title,
  acc_title_value,
  acc_descr,
  acc_descr_value,
  acc_descr_multiline_value,
  section,
  period,
  event
}

const NAMES = ["the end", "the end of the text", "an unreadable character", "a line break", "timeline", "timeline LR", "timeline TD", "a title", "accTitle", "accTitle text", "accDescr", "accDescr text", "accDescr text", "a section", "a period", "an event"]

const tokenize = (src: string): Tokens => {
  const n = src.length
  const types: number[] = []
  const texts: string[] = []
  const starts: number[] = []
  const out: Tokens = { types, texts, starts }
  let p = 0
  const emit = (type: number, e: number): void => {
    types.push(type)
    texts.push(src.slice(p, e))
    starts.push(p)
    p = e
  }
  for (;;) {
    p = skipTrivia(src, p)
    if (p >= n) break
    const c = src.charCodeAt(p)
    let e = p + 1
    if (c === 10) {
      while (src.charCodeAt(e) === 10) e++
      emit(T.NEWLINE, e)
      continue
    }
    if (keywordAt(src, p, "timeline")) {
      e = p + 8
      while (src.charCodeAt(e) === 32 || src.charCodeAt(e) === 9) e++
      const lr = keywordAt(src, e, "lr")
      if (e > p + 8 && (lr || keywordAt(src, e, "td")) && !isWord(src.charCodeAt(e + 2))) {
        emit(lr ? T.timeline_lr : T.timeline_td, e + 2)
        continue
      }
      if (!isWord(src.charCodeAt(p + 8))) {
        emit(T.timeline, p + 8)
        continue
      }
    }
    if (keywordAt(src, p, "title")) {
      e = p + 5
      while (src.charCodeAt(e) !== 10 && isSpace(src.charCodeAt(e))) e++
      if (e === n || src.charCodeAt(e) === 10) {
        p = e
        continue
      }
      const sep = src.charCodeAt(p + 5)
      if (sep !== 13 && isSpace(sep)) {
        emit(T.title, lineEnd(src, p + 6))
        continue
      }
    }
    e = accessibility(src, p, out, T.acc_title)
    if (e !== p) {
      p = e
      continue
    }
    if (keywordAt(src, p, "section") && isSpace(src.charCodeAt(p + 7))) {
      e = p + 8
      while (e < n && src.charCodeAt(e) !== 58 && src.charCodeAt(e) !== 10) e++
      if (e > p + 8) {
        emit(T.section, e)
        continue
      }
    }
    if (c !== 58) {
      e = p + 1
      for (let k = src.charCodeAt(e); e < n && k !== 35 && k !== 58 && k !== 10; k = src.charCodeAt(++e));
      emit(T.period, e)
      continue
    }
    if (isSpace(src.charCodeAt(p + 1))) {
      e = p + 2
      for (; e < n; e++) {
        const k = src.charCodeAt(e)
        if (k === 10 || (k === 58 && isSpace(src.charCodeAt(e + 1)))) break
      }
      if (e > p + 2) {
        emit(T.event, e)
        continue
      }
    }
    emit(T.INVALID, p + 1)
  }
  if (starts.length === 0 || (starts[starts.length - 1] ?? 0) < n) emit(T.EOF, n)
  emit(T.END, n)
  return out
}

type DraftGroup = { section: string | undefined; periods: Array<{ label: string; events: Array<string> }> }

/**
 * Mermaid's `timeline`, read into the timeline's model and written back, with the type it reads into.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const grammar: Grammar.Grammar<Model> = Grammar.make({
  type: timeline,
  keywords: [["timeline", /^\s*timeline/]],
  decode: (text) => {
    const source = readSource(text)
    return stopped(source, "timeline-syntax", "Write `timeline`, then a `title`, `section` lines and periods, each period followed by its events after colons, such as `2004 : Facebook`", (src) => {
      const { types, texts, starts } = tokenize(src)
      const kind = (index: number): number => types[index] ?? T.END
      const fail = (index: number, expected: string) =>
        Result.fail(unread(starts[index] ?? src.length, `Expected ${expected} but found ${NAMES[kind(index)] ?? "something else"}`))
      const head = kind(0)
      if (head !== T.timeline && head !== T.timeline_lr && head !== T.timeline_td) return fail(0, "`timeline`, `timeline LR` or `timeline TD`")
      const direction = head === T.timeline_td ? "TD" : "LR"
      let title = source.title ?? ""
      const groups: Array<DraftGroup> = []
      const group = (): DraftGroup => {
        const last = groups[groups.length - 1]
        if (last !== undefined) return last
        const first: DraftGroup = { section: undefined, periods: [] }
        groups.push(first)
        return first
      }
      for (let i = 1; ; i++) {
        const value = texts[i] ?? ""
        switch (kind(i)) {
          case T.NEWLINE:
            break
          case T.title:
            title = value.substring(6).trim()
            break
          case T.acc_title:
          case T.acc_descr:
            i++
            break
          case T.acc_descr_multiline_value:
            break
          case T.section:
            groups.push({ section: value.substring(8).trim(), periods: [] })
            break
          case T.period:
            group().periods.push({ label: value.trim(), events: [] })
            break
          case T.event: {
            // As in Mermaid, an event belongs to the last period read, even across a section line.
            const last = groups.flatMap((item) => item.periods).at(-1)
            if (last === undefined) return Result.fail(unread(starts[i] ?? 0, "An event needs a period before it, such as `2004 : Facebook`"))
            last.events.push(value.substring(2).trim())
            break
          }
          case T.EOF: {
            return Result.succeed<Model>({
              title,
              direction,
              multicolor: TIMELINE(source.config).disableMulticolor !== true,
              groups: groups.map((item): Group => ({ ...(item.section === undefined ? {} : { section: item.section }), periods: item.periods.map((period): Period => period) }))
            })
          }
          default:
            return fail(i, "a title, a section, a period or an event")
        }
      }
    })
  },
  encode: Reader.always((model) => {
    const title = titled(model.title, /^\s|\s$/, model.multicolor ? [] : ["config:", "  timeline:", "    disableMulticolor: true"])
    const lines = [...title.front, model.direction === "TD" ? "timeline TD" : "timeline"]
    if (title.line !== undefined) lines.push(`  title ${title.line}`)
    for (const group of model.groups) {
      if (group.section !== undefined) lines.push(`  section ${group.section}`)
      for (const period of group.periods) {
        lines.push(`    ${period.label}${period.events.length === 0 ? "" : ` : ${period.events.join(" : ")}`}`)
      }
    }
    return `${lines.join("\n")}\n`
  })
})
