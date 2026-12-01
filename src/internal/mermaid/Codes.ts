/**
 * Mermaid's codes for characters, as its parsers see them. Where a character would end a label or start a
 * comment, an author writes its code, `#quot;` or `#35;`. Mermaid hides each code behind characters of its own
 * before it parses, so that its `#` and `;` aren't read, and a reader reads a code in a label as its character
 * once the label is read, and writes the rest back as the author wrote them. HTML's codes, `&quot;` and
 * `&#35;`, read as characters there too.
 *
 * Portions ported from Pele 1.13.0 (src/preprocess.ts, src/text/entities.ts and src/core.ts), Copyright (c) 2026
 * kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
 */
import { Predicate } from "effect"
import * as Entities from "../text/Entities.ts"
import type { Edit } from "../../mermaid/Edits.ts"

const LINE_END = /[\n\r\u2028\u2029]/g

/** A colon, then a colour's `#` with no blank between them. */
const COLOUR = /:\S*?#/

/**
 * On each line where `keyword` is followed by a colour after a colon, the line's last semicolon goes where it
 * comes after the colour, as Mermaid's `/keyword.*:\S*#.*;/g` takes it before it parses. Mermaid's pattern
 * reads back without bound; this reads each line once. What it takes out is added to `passes`.
 */
const dropColourSemicolons = (text: string, keyword: string, passes: Array<Array<Edit>>): string => {
  const edits: Array<Edit> = []
  passes.push(edits)
  let out = ""
  let last = 0
  for (let from = text.indexOf(keyword); from !== -1;) {
    LINE_END.lastIndex = from
    const end = LINE_END.exec(text)?.index ?? text.length
    const colour = COLOUR.exec(text.slice(from, end))
    const semicolon = text.lastIndexOf(";", end - 1)
    if (colour !== null && semicolon >= from + colour.index + colour[0].length) {
      edits.push([semicolon, semicolon + 1, 0])
      out += text.slice(last, semicolon)
      last = semicolon + 1
    }
    from = end >= text.length ? -1 : text.indexOf(keyword, end + 1)
  }
  return last === 0 ? text : out + text.slice(last)
}

const CODE = /#\w+;/g
const NUMBER = /^\d+$/

/**
 * The text with each code hidden as Mermaid hides it, behind `ﬂ°`, or `ﬂ°°` for a number, and `¶ß`, once the
 * semicolon after a colour on a style or classDef line is gone. Each pass adds to `passes` what it changed.
 */
export const encodeEntities = (text: string, passes: Array<Array<Edit>>): string => {
  if (!text.includes("#")) return text
  const styled = dropColourSemicolons(dropColourSemicolons(text, "style", passes), "classDef", passes)
  const edits: Array<Edit> = []
  passes.push(edits)
  return styled.replace(CODE, (code: string, at: number) => {
    const inner = code.slice(1, -1)
    const hidden = `${NUMBER.test(inner) ? "ﬂ°°" : "ﬂ°"}${inner}¶ß`
    edits.push([at, at + code.length, hidden.length])
    return hidden
  })
}

/**
 * A line a writer wrote, with a `;` after it for each semicolon `encodeEntities` would take from it after a colour,
 * so that it takes those and leaves each code on the line whole: `style a:#35;fff` would read as `style a:#35fff`.
 */
export const guarded = (line: string): string => {
  const taken = line.length - dropColourSemicolons(dropColourSemicolons(line, "style", []), "classDef", []).length
  return line + ";".repeat(taken)
}

const CLOSE = "¶ß"
const HIDDEN = /ﬂ°°?(\w+)¶ß/g

/** The text with each code hidden in it written back as the author wrote it. */
export const writtenCodes = (text: string): string => (text.includes(CLOSE) ? text.replace(HIDDEN, "#$1;") : text)

/** What lies between `ﬂ°`, or `ﬂ°°` for a number, and the next `¶`, where `ß` follows it. */
const PLACEHOLDER = /ﬂ°(°?)([^¶]*)¶ß/g

/** Whether a number stands for a character at all, a control character among them, as Mermaid reads a code. */
const isCharacter = (code: number): boolean => code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff)

const read = Entities.decodeWith(isCharacter)

/**
 * The text with each code, hidden or HTML's, read as its character, and left as written where it names none. A
 * code for a control character is read too, as Mermaid reads it, where a drawing's `Entities.decode` keeps it.
 */
export const decodeEntities = (text: string): string =>
  // Each hidden code as the HTML code Mermaid makes it, `&quot;` or `&#35;`, so that each is read once.
  read(text.replace(PLACEHOLDER, (_whole: string, number: string, inner: string) => `&${number === "" ? "" : "#"}${inner};`))

/**
 * A hidden code as its character, in a text the drawing reads for codes once more. Where the characters would
 * read as a code themselves, as `#35;quot;` gives `#quot;`, the `#` or `&` that starts it stays a code.
 */
export const shown = (text: string): string => {
  const characters = decodeEntities(text)
  return Entities.decode(characters) === characters ? characters : Entities.encode(characters, "")
}

const restored = (value: unknown): unknown =>
  typeof value === "string"
    ? writtenCodes(value)
    : Array.isArray(value)
    ? value.map(restored)
    : Predicate.isObjectOrArray(value)
    ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, restored(item)]))
    : value

const sameKind = <T>(value: unknown, sample: T): value is T =>
  sample === null
    ? value === null
    : Array.isArray(sample)
    ? Array.isArray(value)
    : typeof value === typeof sample

/**
 * A model with each code its reader left hidden written back as the author wrote it. A reader turns the codes
 * in a label into their characters; the rest, in an id or a class's name, would leave the reader hidden, so a
 * reader ends with this.
 */
export const written = <Model>(model: Model): Model => {
  const out = restored(model)
  return sameKind(out, model) ? out : model
}
