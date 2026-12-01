/**
 * An XML document read as a tree of elements, as much of XML as an SVG file uses: elements and their attributes,
 * text, character references and the five named ones, CDATA, and comments, processing instructions and a doctype
 * passed over. Not a validating reader: a namespace prefix stays part of a name (`inkscape:label`), and an entity
 * a doctype declares stays as written.
 */
import { Result } from "effect"

/** An element: its name, its attributes by name, what it holds in order, and where it starts in the text. */
export type Element = Readonly<{ name: string; attrs: Readonly<Record<string, string>>; children: ReadonlyArray<Element | string>; at: number }>

/** Why a text isn't XML, and the offset into it where that shows. */
export type Unread = Readonly<{ what: string; at: number }>

const NAMED: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }

/** Text with its character references and the five named ones read. */
export const unescape = (text: string): string =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] !== "#") return NAMED[name] ?? whole
    const code = name[1] === "x" || name[1] === "X" ? Number.parseInt(name.slice(2), 16) : Number.parseInt(name.slice(1), 10)
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
  })

// A comment, CDATA, a processing instruction, a doctype, a closing tag, an opening tag, or text, from where the last stopped.
const TOKEN = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE(?:[^>[]|\[[\s\S]*?\])*>|<\/([^\s>]+)\s*>|<([^\s/>!?]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|[^<]+/y

const ATTRIBUTE = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g

type Open = { name: string; attrs: Record<string, string>; children: Array<Element | string>; at: number }

/** The document's root element, or why the text isn't XML and where. */
export const parse = (text: string): Result.Result<Element, Unread> => {
  const stack: Array<Open> = []
  let root: Element | undefined
  TOKEN.lastIndex = 0
  while (TOKEN.lastIndex < text.length) {
    const at = TOKEN.lastIndex
    const match = TOKEN.exec(text)
    if (match === null) return Result.fail({ what: "A tag isn't closed or isn't written as XML writes one", at })
    const [whole, cdata, closing, opening, attributes, selfClosing] = match
    const parent = stack[stack.length - 1]
    if (closing !== undefined) {
      const open = stack.pop()
      if (open?.name !== closing) return Result.fail({ what: open === undefined ? `</${closing}> closes no element` : `</${closing}> closes <${open.name}>`, at })
      const done: Element = { name: open.name, attrs: open.attrs, children: open.children, at: open.at }
      const above = stack[stack.length - 1]
      if (above === undefined) root = done
      else above.children.push(done)
    } else if (opening !== undefined) {
      const attrs: Record<string, string> = {}
      for (const pair of (attributes ?? "").matchAll(ATTRIBUTE)) attrs[pair[1] ?? ""] = unescape(pair[2] ?? pair[3] ?? "")
      if (parent === undefined && root !== undefined) return Result.fail({ what: "The document has more than one root element", at })
      const open: Open = { name: opening, attrs, children: [], at }
      if (selfClosing === "/") {
        if (parent === undefined) root = open
        else parent.children.push(open)
      } else stack.push(open)
    } else if (cdata !== undefined || !whole.startsWith("<")) {
      const words = cdata ?? unescape(whole)
      if (parent !== undefined) parent.children.push(words)
      else if (words.trim() !== "") return Result.fail({ what: "Text sits outside the root element", at })
    }
  }
  const open = stack[stack.length - 1]
  if (open !== undefined) return Result.fail({ what: `<${open.name}> is never closed`, at: open.at })
  return root === undefined ? Result.fail({ what: "The text has no element", at: 0 }) : Result.succeed(root)
}
