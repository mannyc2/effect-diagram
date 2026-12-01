/**
 * Mermaid's `journey` text as a journey, and a journey back as Mermaid. Reading takes `journey`, a `title`
 * line, `section` lines and tasks as `Make tea: 5: Me, Cat`, the score and then the people. A score that isn't a
 * number is kept as it is read, NaN, and `check` says so. `accTitle` and `accDescr` are read and left out.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/journey/lexer.ts, parser.ts, db.ts), Copyright (c) 2026
 * kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
 */
import { Result } from "effect"
import * as Reader from "../internal/model/Reader.ts"
import type { Group, Model, Task } from "../types/Journey.ts"
import { type as journey } from "../types/Journey.ts"
import { encodeEntities, written } from "../internal/mermaid/Codes.ts"
import { type Edit, inputOffset } from "./Edits.ts"
import { unread, stopped } from "../internal/mermaid/Tokenizer.ts"
import { isSpace, isWord } from "../internal/mermaid/Chars.ts"
import { accessibility, keywordAt, skipTrivia, type Tokens } from "../internal/mermaid/Scan.ts"
import { read as readSource, titled } from "./Source.ts"
import * as Grammar from "./Grammar.ts"

const enum T {
  END,
  EOF,
  INVALID,
  NEWLINE,
  journey,
  title,
  acc_title,
  acc_title_value,
  acc_descr,
  acc_descr_value,
  acc_descr_multiline_value,
  section,
  taskName,
  taskData,
  colon
}

const NAMES = ["the end", "the end of the text", "an unreadable character", "a line break", "journey", "a title", "accTitle", "accTitle text", "accDescr", "accDescr text", "accDescr text", "a section", "a task name", "a task's score", "a colon"]

/** `#`, a line break and `;` end every kind of text; a colon also ends a task name or a section. */
const textEnd = (src: string, from: number, colon: boolean): number => {
  const n = src.length
  let e = from
  for (; e < n; e++) {
    const c = src.charCodeAt(e)
    if (c === 35 || c === 10 || c === 59 || (colon && c === 58)) break
  }
  return e
}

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
    if (keywordAt(src, p, "journey") && !isWord(src.charCodeAt(p + 7))) {
      emit(T.journey, p + 7)
      continue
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
        e = textEnd(src, p + 6, false)
        if (e > p + 6) {
          emit(T.title, e)
          continue
        }
      }
    }
    e = accessibility(src, p, out, T.acc_title)
    if (e !== p) {
      p = e
      continue
    }
    if (keywordAt(src, p, "section") && isSpace(src.charCodeAt(p + 7))) {
      e = textEnd(src, p + 8, true)
      if (e > p + 8) {
        emit(T.section, e)
        continue
      }
    }
    if (c === 58) {
      e = textEnd(src, p + 1, false)
      emit(e > p + 1 ? T.taskData : T.colon, e > p + 1 ? e : p + 1)
    } else if (c === 59) emit(T.INVALID, p + 1)
    else emit(T.taskName, textEnd(src, p + 1, true))
  }
  if (starts.length === 0 || (starts[starts.length - 1] ?? 0) < n) emit(T.EOF, n)
  emit(T.END, n)
  return out
}

type DraftGroup = { section: string | undefined; tasks: Array<Task> }

/**
 * Mermaid's `journey`, read into the user journey's model and written back, with the type it reads into.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const grammar: Grammar.Grammar<Model> = Grammar.make({
  type: journey,
  keywords: [["journey", /^\s*journey/]],
  decode: (text) => {
    const source = readSource(text)
    return stopped(source, "journey-syntax", "Write `journey`, then a `title`, `section` lines and tasks such as `Make tea: 5: Me`, after a line that says `journey`", (body) => {
      // Mermaid hides each code behind characters of its own before it parses, so a code's `#` and `;` end no
      // text. The steps lead a place in the hidden text back to the text as it was written.
      const steps: Array<Array<Edit>> = []
      const src = encodeEntities(body, steps)
      const { types, texts, starts } = tokenize(src)
      const kind = (index: number): number => types[index] ?? T.END
      const fail = (index: number, expected: string) =>
        Result.fail(unread(inputOffset(steps, starts[index] ?? src.length), `Expected ${expected} but found ${NAMES[kind(index)] ?? "something else"}`))
      if (kind(0) !== T.journey) return fail(0, "`journey`")
      let title = source.title ?? ""
      const groups: Array<DraftGroup> = []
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
            groups.push({ section: value.substring(8).trim(), tasks: [] })
            break
          case T.taskName: {
            if (kind(++i) !== T.taskData) return fail(i, "the task's score after a colon, such as `: 5`")
            const pieces = (texts[i] ?? "").substring(1).split(":")
            const people = pieces.length === 1 ? [] : (pieces[1] ?? "").split(",").map((name) => name.trim())
            let group = groups[groups.length - 1]
            if (group === undefined) {
              group = { section: undefined, tasks: [] }
              groups.push(group)
            }
            group.tasks.push({ label: value.trim(), score: Number(pieces[0]), people })
            break
          }
          case T.EOF:
            // A label keeps its codes as the author wrote them, for the drawing to read.
            return Result.succeed<Model>(written({ title, groups: groups.map((group): Group => ({ ...(group.section === undefined ? {} : { section: group.section }), tasks: group.tasks })) }))
          default:
            return fail(i, "a title, a section or a task")
        }
      }
    })
  },
  encode: Reader.always((model) => {
    const title = titled(model.title, /^\s|\s$|[#;]/)
    const lines = [...title.front, "journey"]
    if (title.line !== undefined) lines.push(`  title ${title.line}`)
    for (const group of model.groups) {
      if (group.section !== undefined) lines.push(`  section ${group.section}`)
      for (const task of group.tasks) lines.push(`    ${task.label}: ${task.score}${task.people.length === 0 ? "" : `: ${task.people.join(", ")}`}`)
    }
    return `${lines.join("\n")}\n`
  })
})
