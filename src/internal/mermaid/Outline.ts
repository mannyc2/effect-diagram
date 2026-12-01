/**
 * The indented outline text Mermaid's mindmap and kanban share: one node to a line, its depth its indent,
 * `id[text]` or any of the other brackets around its words, `::icon(name)` and `:::classes` under it, and, for a
 * kanban, `@{ ... }` data after it. `parse` tells its `Nodes` what it finds, in order, and stops with an
 * `Unread` at the place Mermaid's own parser would.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/common/outline.ts), Copyright (c) 2026 kepano, MIT License;
 * the licence's text is in test/corpus/LICENSE-pele.
 */
import { Result } from "effect"
import { isWord } from "./Chars.ts"
import { type Unread, unread } from "./Tokenizer.ts"

const enum T {
  END,
  ERROR,
  SPACELINE,
  NL,
  EOF,
  KEYWORD,
  SPACELIST,
  ICON,
  CLASS,
  NODE_DSTART,
  NODE_ID,
  NODE_DESCR,
  NODE_DEND,
  SHAPE_DATA
}

const NAMES = ["the end of the text", "an unreadable character", "a comment line", "a line break", "the end of a line", "", "an indent", "an icon", "a class", "a bracket", "an id", "text", "a closing bracket", "data"]

/** The shape a node's brackets give it: none when it has none. */
export type Brackets = "none" | "rounded" | "square" | "circle" | "cloud" | "bang" | "hexagon"

/** Mermaid's reading of brackets: any opening one pairs with any closing one. */
export const brackets = (start: string, end: string): Brackets => {
  switch (start) {
    case "[":
      return "square"
    case "(":
      return end === ")" ? "rounded" : "cloud"
    case "((":
      return "circle"
    case ")":
      return "cloud"
    case "))":
      return "bang"
    case "{{":
      return "hexagon"
    default:
      return "none"
  }
}

export interface Nodes {
  node(at: number, level: number, id: string, text: string, shape: Brackets, data: string | undefined): Unread | undefined
  icon(at: number, name: string): void
  classes(at: number, names: string): void
}

type Tokens = Readonly<{ types: number[]; texts: string[]; starts: number[] }>

const RE_SPACE = /\s+/y
const RE_LINE = /.+/y
const RE_ID = /[^([\n){}]+/y
const RE_ID_KANBAN = /[^([\n){}@]+/y
const RE_DESCR = /[^)\](}]+/y
const RE_MD = /[^`"]+/y
const RE_DATA = /[^}^"]+/y
const RE_BR = /\n\s*/g

/** Jison's case-insensitive flag folds ASCII letters only. */
const letters = (src: string, p: number, word: string): boolean => {
  for (let k = 0; k < word.length; k++) if ((src.charCodeAt(p + k) | 32) !== word.charCodeAt(k)) return false
  return true
}

const enum S {
  INITIAL,
  CLASS,
  ICON,
  NODE,
  NSTR,
  NSTR2,
  DATA,
  DATA_STR
}

const tokenize = (src: string, kanban: boolean): Tokens => {
  const n = src.length
  const types: number[] = []
  const texts: string[] = []
  const starts: number[] = []
  const keyword = kanban ? "kanban" : "mindmap"
  const reId = kanban ? RE_ID_KANBAN : RE_ID
  let state: number = S.INITIAL
  let p = 0
  let nextBreak = -1
  const put = (type: number, text: string, end: number): void => {
    types.push(type)
    texts.push(text)
    starts.push(p)
    p = end
  }
  const emit = (type: number, end: number, next: number): void => {
    put(type, src.slice(p, end), end)
    state = next
  }
  const at = (re: RegExp, from: number): number => {
    re.lastIndex = from
    return re.test(src) ? re.lastIndex : -1
  }
  const upTo = (ch: string): number => {
    const e = src.indexOf(ch, p)
    return e === -1 ? n : e
  }
  while (p < n) {
    const c = src.charCodeAt(p)
    const d = src.charCodeAt(p + 1)
    let e: number
    if (state === S.INITIAL) {
      const w = c <= 32 || c >= 160 ? Math.max(at(RE_SPACE, p), p) : p
      if (kanban && c === 64 && d === 123) {
        put(T.SHAPE_DATA, "", p + 2)
        state = S.DATA
      } else if (src.charCodeAt(w) === 37 && src.charCodeAt(w + 1) === 37) {
        emit(T.SPACELINE, at(RE_LINE, w), S.INITIAL)
      } else if (w > p) {
        if (nextBreak < p) nextBreak = upTo("\n")
        if (nextBreak >= w) emit(T.SPACELIST, w, S.INITIAL)
        else if ((e = src.lastIndexOf("\n", w - 1)) > p) emit(T.SPACELINE, e + 1, S.INITIAL)
        else emit(T.NL, p + 1, S.INITIAL)
      } else if (letters(src, p, keyword) && !isWord(src.charCodeAt(p + keyword.length))) {
        emit(T.KEYWORD, p + keyword.length, S.INITIAL)
      } else if (c === 58 && d === 58 && src.charCodeAt(p + 2) === 58) {
        p += 3
        state = S.CLASS
      } else if (c === 58 && d === 58 && letters(src, p + 2, "icon") && src.charCodeAt(p + 6) === 40) {
        p += 7
        state = S.ICON
      } else if ((c === 45 && d === 41) || (c === 40 && (d === 45 || d === 40)) || ((c === 41 || c === 123) && d === c)) {
        emit(T.NODE_DSTART, p + 2, S.NODE)
      } else if (c === 41 || c === 40 || c === 91) {
        emit(T.NODE_DSTART, p + 1, S.NODE)
      } else if ((e = at(reId, p)) !== -1) {
        emit(T.NODE_ID, e, S.INITIAL)
      } else break
    } else if (state === S.NODE) {
      if (c === 34) {
        state = d === 96 ? S.NSTR2 : S.NSTR
        p += d === 96 ? 2 : 1
      } else if (c === 41 || c === 40) {
        emit(T.NODE_DEND, d === c || (c === 40 && d === 45) ? p + 2 : p + 1, S.INITIAL)
      } else if (c === 93) {
        emit(T.NODE_DEND, p + 1, S.INITIAL)
      } else if ((c === 125 && d === 125) || (c === 45 && d === 41)) {
        emit(T.NODE_DEND, p + 2, S.INITIAL)
      } else {
        emit(T.NODE_DESCR, at(c === 125 ? RE_LINE : RE_DESCR, p), S.NODE)
      }
    } else if (state === S.NSTR) {
      if (c === 34) {
        p++
        state = S.NODE
      } else emit(T.NODE_DESCR, upTo("\""), S.NSTR)
    } else if (state === S.NSTR2) {
      if (c === 96 && d === 34) {
        p += 2
        state = S.NODE
      } else if ((e = at(RE_MD, p)) !== -1) emit(T.NODE_DESCR, e, S.NSTR2)
      else break
    } else if (state === S.CLASS) {
      if ((e = at(RE_LINE, p)) !== -1) emit(T.CLASS, e, S.INITIAL)
      else if (c === 10) {
        p++
        state = S.INITIAL
      } else break
    } else if (state === S.ICON) {
      if (c === 41) {
        p++
        state = S.INITIAL
      } else emit(T.ICON, upTo(")"), S.ICON)
    } else if (state === S.DATA) {
      if (c === 34) emit(T.SHAPE_DATA, p + 1, S.DATA_STR)
      else if (c === 125) {
        p++
        state = S.INITIAL
      } else if ((e = at(RE_DATA, p)) !== -1) emit(T.SHAPE_DATA, e, S.DATA)
      else break
    } else if (c === 34) emit(T.SHAPE_DATA, p + 1, S.DATA)
    else {
      e = upTo("\"")
      put(T.SHAPE_DATA, src.slice(p, e).replace(RE_BR, "<br/>"), e)
    }
  }
  if (p < n) put(T.ERROR, "", p)
  else {
    if (state === S.INITIAL) put(T.EOF, "", n)
    put(T.END, "", n)
  }
  return { types, texts, starts }
}

const STOP = "a line break or the end of the line"
const START = new Uint8Array(T.SHAPE_DATA + 1)
for (const t of [T.SPACELINE, T.SPACELIST, T.ICON, T.CLASS, T.NODE_DSTART, T.NODE_ID]) START[t] = 1

const isStop = (type: number | undefined): boolean => type === T.SPACELINE || type === T.NL || type === T.EOF

/** Reads the outline, telling `nodes` what it holds in order. */
export const parse = (src: string, nodes: Nodes, kanban: boolean): Result.Result<void, Unread> => {
  // Pele, like Mermaid, reads the text without the blank space before it and with a line break added, which makes
  // `mindmap` and a line break alone a map.
  const lead = src.length - src.trimStart().length
  const { types, texts, starts } = tokenize(`${src.slice(lead)}\n`, kanban)
  for (let k = 0; k < starts.length; k++) starts[k] = (starts[k] ?? 0) + lead
  const data = kanban ? " or data" : ""
  let i = 0
  const type = (index = i): number => types[index] ?? T.END
  const text = (index = i): string => texts[index] ?? ""
  const fail = (expected: string): Result.Result<never, Unread> => {
    if (type() === T.ERROR) return Result.fail(unread(starts[i] ?? src.length, `The character \`${src[starts[i] ?? 0] ?? ""}\` can't be read here`))
    return Result.fail(unread(starts[i] ?? src.length, `Expected ${expected} but found ${NAMES[type()] ?? "something else"}`))
  }
  const word = kanban ? "kanban" : "mindmap"
  if (type() === T.SPACELINE) {
    i++
    while (type() === T.SPACELINE || type() === T.NL) i++
    if (type() !== T.KEYWORD) return fail(`a comment, a line break or \`${word}\``)
  } else if (type() !== T.KEYWORD) return fail(`a comment or \`${word}\``)
  i++
  let first = "a comment, a line break, an indent, an icon, a class, a bracket or an id"
  if (type() === T.NL) {
    i++
    first = "a comment, an indent, an icon, a class, a bracket or an id"
  }
  for (;;) {
    let t = type()
    let level = 0
    const indented = t === T.SPACELIST
    const lineAt = starts[i] ?? src.length
    if (indented) {
      level = text(i++).length
      t = type()
    }
    if (t === T.NODE_ID || t === T.NODE_DSTART) {
      let id: string | undefined
      let descr: string
      let shape: Brackets = "none"
      if (t === T.NODE_ID) id = text(i++)
      if (type() === T.NODE_DSTART) {
        const start = text(i++)
        if (type() !== T.NODE_DESCR) return fail("text in the brackets")
        descr = text(i++)
        if (type() !== T.NODE_DEND) return fail("a closing bracket")
        const end = text(i++)
        if (!isStop(type()) && type() !== T.SHAPE_DATA) return fail(STOP + data)
        shape = brackets(start, end)
      } else {
        if (!isStop(type()) && type() !== T.SHAPE_DATA) return fail(`${STOP}, or a bracket${data}`)
        descr = id ?? ""
      }
      let shapeData: string | undefined
      if (type() === T.SHAPE_DATA) {
        shapeData = text(i++)
        while (type() === T.SHAPE_DATA) shapeData += text(i++)
        if (!isStop(type())) return fail(STOP + data)
      }
      const err = nodes.node(lineAt, level, id ?? descr, descr, shape, shapeData)
      if (err !== undefined) return Result.fail(err)
    } else if (t === T.ICON || t === T.CLASS) {
      const value = text(i++)
      if (!isStop(type())) return fail(STOP)
      if (t === T.ICON) nodes.icon(lineAt, value)
      else nodes.classes(lineAt, value)
    } else if (indented) {
      if (!isStop(t)) return fail(`${STOP}, an icon, a class, a bracket or an id`)
    } else if (t === T.SPACELINE) {
      i++
      if (!isStop(type())) return fail(STOP)
    } else return fail(first)
    i++
    while (type() === T.NL || type() === T.EOF) i++
    if (type() === T.END) return Result.succeed(undefined)
    if (START[type()] === 0) return fail(`${STOP}, an indent, an icon, a class, a bracket or an id`)
  }
}
