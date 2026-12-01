/**
 * Mermaid text before any type reads it: its front matter and `%%{init}%%` directives read as config, its
 * title, its `%%` comments, and which type of diagram its first line names. Unlike Mermaid, nothing is cut
 * out: front matter, directives and comments become blank lines and spaces, so a line a reader reports is
 * the line the author wrote. A tag's attributes are requoted as Mermaid requotes them, each where it was.
 *
 * Portions ported from Pele 1.13.0 (src/detect.ts, src/preprocess.ts), Copyright (c) 2026 kepano, MIT
 * License; the licence's text is in test/corpus/LICENSE-pele.
 */
import { Option, Predicate, Result } from "effect"
import { type At, atLine } from "../model/Problem.ts"
import type { Name } from "../types/index.ts"
import { parseYaml } from "../internal/mermaid/Yaml.ts"
import { KEYWORDS } from "./Keywords.ts"

/**
 * Mermaid's config by key, from a text's front matter and its `%%{init}%%` directives.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Config = { [key: string]: unknown }

/**
 * A Mermaid text before any type reads it: the text with its front matter, directives and comments blanked, the text
 * as written, its title, its config, and its first line after the front matter.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Source = Readonly<{
  /** The text with front matter, directives and comments blanked, every line where it was. */
  text: string
  /** The text as the author wrote it, its line breaks made `\n`. */
  original: string
  title: string | undefined
  config: Config
  /** The first line after the front matter, counting from 1. */
  firstLine: number
}>

const UNSAFE = new Set(["__proto__", "constructor", "prototype"])

const isRecord = (value: unknown): value is Config => Predicate.isObject(value)

const merge = (target: Config, source: Config): Config => {
  for (const key of Object.keys(source)) {
    if (UNSAFE.has(key)) continue
    const value = source[key]
    const current = target[key]
    if (isRecord(value) && isRecord(current)) merge(current, value)
    else if (isRecord(value)) target[key] = merge({}, value)
    else target[key] = value
  }
  return target
}

/** The text with each character but line breaks made a space. */
const blank = (text: string): string => text.replace(/[^\n]/g, " ")

const RE_TAG = /<(\w+)([^>]*)>/g
const RE_ATTRIBUTE = /="([^"]*)"/g

/**
 * A tag's attributes between single quotes where the author wrote double ones, as Mermaid writes them before it
 * reads a text of any type: a label between double quotes can then hold `<b class="x">`. The same length.
 */
export const tagsQuoted = (text: string): string => {
  // A tag needs a closing bracket, so nothing after the last one can be one.
  const last = text.includes("<") ? text.lastIndexOf(">") : -1
  if (last <= 0) return text
  return text.slice(0, last + 1).replace(RE_TAG, (_, tag: string, attributes: string) => `<${tag}${attributes.replace(RE_ATTRIBUTE, "='$1'")}>`) + text.slice(last + 1)
}

const RE_FRONT = /^([ \t]*)---[ \t]*\n([\s\S]*?)\n\1---[ \t]*(?:\n|$)/
const RE_DIRECTIVE = /%{2}{\s*(?:(\w+)\s*:|(\w+))\s*(?:(\w+)|((?:(?!}%{2}).|\r?\n)*))?\s*(?:}%{2})?/gi
const RE_COMMENT = /^[ \t]*%%(?!{)[^\n]*$/gm

/** The top-level `key: value` lines of front matter YAML can't read, such as a quoted string over several lines. */
const plainKeys = (body: string): Config => {
  const out: Config = {}
  for (const line of body.split("\n")) {
    const match = /^([A-Za-z][\w-]*):[ \t]+(.+?)[ \t]*(?:#.*)?$/.exec(line)
    if (match === null) continue
    const value = (match[2] ?? "").replace(/^(["'])(.*)\1$/, "$2")
    if (match[1] !== undefined && !UNSAFE.has(match[1])) out[match[1]] = value
  }
  return out
}

/**
 * The front matter with each double-quoted value that runs over several lines made one line, which Mermaid's
 * YAML reader accepts and the strict one refuses, as in a `themeCSS` written with line breaks inside its quotes.
 */
const foldQuoted = (body: string): string => {
  const lines = body.split("\n")
  const out: Array<string> = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? ""
    const open = /^(\s*[^\s#"'][^"']*?:\s+)"((?:[^"\\]|\\.)*)$/.exec(line)
    if (open === null) {
      out.push(line)
      continue
    }
    let text = open[2] ?? ""
    let closed = false
    let j = i
    while (!closed && j + 1 < lines.length) {
      j++
      text += ` ${(lines[j] ?? "").trim()}`
      closed = /^(?:[^"\\]|\\.)*"\s*$/.test(lines[j] ?? "")
    }
    if (!closed) {
      out.push(line)
      continue
    }
    out.push(`${open[1] ?? ""}${JSON.stringify(text.replace(/"\s*$/, "").replace(/\\./g, " "))}`)
    i = j
  }
  return out.join("\n")
}

/**
 * Reads front matter, directives and comments, and keeps every line where it was.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const read = (source: string): Source => {
  const original = source.replace(/\r\n?/g, "\n")
  let text = tagsQuoted(original)
  const config: Config = {}
  let title: string | undefined
  let firstLine = 1
  const front = RE_FRONT.exec(text)
  if (front !== null) {
    const indent = front[1] ?? ""
    const body = (front[2] ?? "")
      .split("\n")
      .map((line) => (line.startsWith(indent) ? line.slice(indent.length) : line))
      .join("\n")
    // Where effect's YAML refuses, such as a key written twice, Mermaid's own reader may not.
    const parsed = Result.getOrElse(
      Result.orElse(parseYaml(body), () => parseYaml(foldQuoted(body))),
      () => plainKeys(body)
    )
    if (isRecord(parsed)) {
      if (parsed["title"] !== undefined && parsed["title"] !== null) title = String(parsed["title"])
      if (isRecord(parsed["config"])) merge(config, parsed["config"])
      if (parsed["displayMode"] !== undefined) {
        const gantt = isRecord(config["gantt"]) ? config["gantt"] : (config["gantt"] = {})
        if (isRecord(gantt)) gantt["displayMode"] = String(parsed["displayMode"])
      }
    }
    firstLine = front[0].split("\n").length - (front[0].endsWith("\n") ? 1 : 0) + 1
    text = blank(front[0]) + text.slice(front[0].length)
  }
  if (text.includes("%%{")) {
    text = text.replace(RE_DIRECTIVE, (match, a: string | undefined, b: string | undefined, _c: string | undefined, args: string | undefined) => {
      const kind = a ?? b
      if (kind === "wrap") config["wrap"] = true
      else if ((kind === "init" || kind === "initialize") && args !== undefined) {
        try {
          const value: unknown = JSON.parse(args.trim().replace(/'/g, '"'))
          if (isRecord(value)) merge(config, value)
        } catch {
          // Mermaid ignores an init directive whose body isn't JSON.
        }
      }
      return blank(match)
    })
  }
  if (text.includes("%%")) text = text.replace(RE_COMMENT, (match) => blank(match))
  return { text, original, title, config, firstLine }
}

/**
 * The front matter a writer puts above a diagram: its title and any lines of config, or no lines where there
 * is neither. The title goes between double quotes, since YAML reads a bare `Stack #1` as `Stack`, `1.0` as a
 * number and `null` as nothing.
 */
export const frontMatter = (title: string | undefined, config: ReadonlyArray<string> = []): ReadonlyArray<string> => {
  const lines = [...(title === undefined || title === "" ? [] : [`title: ${JSON.stringify(title)}`]), ...config]
  return lines.length === 0 ? [] : ["---", ...lines, "---"]
}

/**
 * What the `title` line of a type Mermaid reads with Langium can't say, beside what no line can: two blanks
 * together, which it reads as one, and a space at either end, which it drops.
 */
export const LANGIUM_TITLE = /^\s|\s$|[\t ]{2}/

/**
 * A title where a writer can say it. A type's own line says most titles, and such a title stays on it, as
 * `line`. A title that line can't say goes in front matter above the diagram, with any lines of config: front
 * matter says every title. No line says a line break, or `%%`, which starts a comment or a directive. `unsaid`
 * matches what else the type's line can't say.
 */
export const titled = (title: string | undefined, unsaid?: RegExp, config: ReadonlyArray<string> = []): Readonly<{ front: ReadonlyArray<string>; line: string | undefined }> => {
  const line = title === undefined || title === "" || /[\n\r]|%%/.test(title) || unsaid?.test(title) === true ? undefined : title
  return { front: frontMatter(line === undefined ? title : undefined, config), line }
}

/**
 * The type the text's first line names, or none where that line names no type.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const detect = (text: string): Option.Option<Readonly<{ type: Name }>> => {
  let source: Source
  try {
    source = read(text)
  } catch {
    return Option.none()
  }
  const first = source.text.replace(/^\s+/, "")
  for (const [type, , pattern] of KEYWORDS) if (pattern.test(first)) return Option.some({ type })
  return Option.none()
}

/** The lines of the text with their numbers, counting from 1, leaving out blank ones. */
export const lines = (source: Source): ReadonlyArray<Readonly<{ line: number; text: string }>> =>
  source.text.split("\n").flatMap((text, index) => (text.trim() === "" ? [] : [{ line: index + 1, text }]))

/** Where a line of the source is, for a problem. */
export const at = (source: Source, line: number): At => atLine(source.original, line)
