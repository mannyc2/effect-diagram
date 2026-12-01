/**
 * Mermaid's `ishikawa` text as a fishbone diagram, and a diagram back as Mermaid. Reading takes `ishikawa` or
 * `ishikawa-beta`, then the effect on the first line and every later line as a cause, nested by its indentation
 * from the first cause, so the effect itself may be indented more than the causes. The title comes from the front
 * matter. A line that is blank or a `%%` comment is skipped.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/ishikawa/lexer.ts, parser.ts, db.ts), Copyright (c) 2026
 * kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
 */
import { Result } from "effect"
import * as Reader from "../internal/model/Reader.ts"
import type { Cause, Model } from "../types/Ishikawa.ts"
import { type as ishikawa } from "../types/Ishikawa.ts"
import { unread, stopped } from "../internal/mermaid/Tokenizer.ts"
import { isSpace, isWord } from "../internal/mermaid/Chars.ts"
import { frontMatter, read as readSource } from "./Source.ts"
import * as Grammar from "./Grammar.ts"

const enum T {
  END,
  EOF,
  SPACELINE,
  NL,
  ISHIKAWA,
  SPACELIST,
  TEXT
}

const NAMES = ["the end of the text", "the end of the text", "a blank line", "a line break", "ishikawa", "an indent", "text"]

type Tokens = Readonly<{ types: Array<number>; starts: Array<number>; ends: Array<number> }>

/** `ishikawa-beta`, or failing that `ishikawa`, either one ending at a word boundary. */
const keyword = (src: string, at: number): number => {
  const word = "ishikawa-beta"
  let k = 0
  while (k < 13) {
    const c = src.charCodeAt(at + k)
    const w = word.charCodeAt(k)
    if (c !== w && (c + 32 !== w || c < 65 || c > 90)) break
    k++
  }
  if (k === 13 && !isWord(src.charCodeAt(at + 13))) return 13
  return k >= 8 && !isWord(src.charCodeAt(at + 8)) ? 8 : 0
}

const tokenize = (src: string): Tokens => {
  const types: Array<number> = []
  const starts: Array<number> = []
  const ends: Array<number> = []
  const n = src.length
  let i = 0
  while (i < n) {
    let j = i
    let lastBreak = -1
    while (j < n && isSpace(src.charCodeAt(j))) {
      if (src.charCodeAt(j) === 10) lastBreak = j
      j++
    }
    let type: number
    let end: number
    if (src.charCodeAt(j) === 37 && src.charCodeAt(j + 1) === 37) {
      type = T.SPACELINE
      end = j + 2
      while (end < n) {
        const c = src.charCodeAt(end)
        if (c === 10 || c === 13 || c === 0x2028 || c === 0x2029) break
        end++
      }
    } else if (j === i) {
      const length = keyword(src, i)
      if (length > 0) {
        type = T.ISHIKAWA
        end = i + length
      } else {
        type = T.TEXT
        end = src.indexOf("\n", i)
        if (end === -1) end = n
      }
    } else if (lastBreak > i) {
      type = T.SPACELINE
      end = lastBreak + 1
    } else if (lastBreak === i) {
      type = T.NL
      end = i + 1
    } else {
      type = T.SPACELIST
      end = j
    }
    types.push(type)
    starts.push(i)
    ends.push(end)
    i = end
  }
  types.push(T.EOF, T.END)
  starts.push(n, n)
  ends.push(n, n)
  return { types, starts, ends }
}

type Draft = { text: string; children: Array<Draft> }

const finish = (draft: Draft): Cause => ({ text: draft.text, children: draft.children.map(finish) })

/**
 * Mermaid's `ishikawa` or `ishikawa-beta`, read into the ishikawa diagram's model and written back, with the type it
 * reads into.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const grammar: Grammar.Grammar<Model> = Grammar.make({
  type: ishikawa,
  keywords: [["ishikawa", /^\s*ishikawa(-beta)?\b/i]],
  decode: (text) => {
    const source = readSource(text)
    return stopped(source, "ishikawa-syntax", "Write the effect on the line after `ishikawa-beta`, then each category and cause on a line of its own, indented under the one it belongs to", (whole) => {
      // Pele, like Mermaid, reads the text without the blank space before it and with a line break added.
      const lead = whole.length - whole.trimStart().length
      const src = `${whole.slice(lead)}\n`
      const { types, starts, ends } = tokenize(src)
      let i = 0
      const fail = (expected: string) =>
        Result.fail(unread((starts[i] ?? src.length) + lead, `Expected ${expected} but found ${NAMES[types[i] ?? 0] ?? "something else"}`))
      const STOP = "a blank line, a line break or the end of the text"
      let root: Draft | undefined
      let stack: Array<{ level: number; node: Draft }> = []
      let base: number | undefined
      const add = (raw: number, words: string): void => {
        const node: Draft = { text: words, children: [] }
        if (root === undefined) {
          root = node
          stack = [{ level: 0, node }]
          return
        }
        base ??= raw
        const level = Math.max(raw - base + 1, 1)
        while (stack.length > 1 && (stack[stack.length - 1]?.level ?? 0) >= level) stack.pop()
        stack[stack.length - 1]?.node.children.push(node)
        stack.push({ level, node })
      }
      if (types[i] === T.SPACELINE) {
        i++
        while (types[i] === T.SPACELINE || types[i] === T.NL) i++
        if (types[i] !== T.ISHIKAWA) return fail("a comment, a line break or `ishikawa`")
      } else if (types[i] !== T.ISHIKAWA) return fail("a comment or `ishikawa`")
      i++
      if (types[i] === T.NL) i++
      for (;;) {
        const type = types[i]
        if (type === T.TEXT || (type === T.SPACELIST && types[i + 1] === T.TEXT)) {
          const at = type === T.TEXT ? i : i + 1
          i = at + 1
          if (types[i] !== T.SPACELINE && types[i] !== T.NL && types[i] !== T.EOF) return fail(STOP)
          add(type === T.TEXT ? 0 : (ends[at - 1] ?? 0) - (starts[at - 1] ?? 0), src.slice(starts[at], ends[at]).trim())
        } else if (type === T.SPACELINE || type === T.SPACELIST) {
          i++
          if (types[i] !== T.SPACELINE && types[i] !== T.NL && types[i] !== T.EOF) return fail(type === T.SPACELIST ? `${STOP}, or text` : STOP)
        } else return fail("a blank line, an indent or text")
        i++
        while (types[i] === T.NL || types[i] === T.EOF) i++
        if (types[i] === T.END) break
      }
      return Result.succeed<Model>({ title: source.title ?? "", ...(root === undefined ? {} : { effect: finish(root) }) })
    })
  },
  encode: Reader.always((model) => {
    const lines = [...frontMatter(model.title), "ishikawa-beta"]
    const one = (value: string): string => value.replace(/\s*[\r\n]+\s*/g, " ").trim()
    const visit = (cause: Cause, depth: number): void => {
      lines.push(`${"  ".repeat(depth + 1)}${one(cause.text)}`)
      cause.children.forEach((child) => visit(child, depth + 1))
    }
    if (model.effect !== undefined) visit(model.effect, 0)
    return `${lines.join("\n")}\n`
  })
})
