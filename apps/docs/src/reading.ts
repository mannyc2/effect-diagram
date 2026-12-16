/**
 * Text to a model, the way the docs read it everywhere: Mermaid, the line form (its first word names the type), JSON
 * as `{ "type": ..., "model": ... }` or a model of a given type, and YAML of a given type. Reading never throws: what
 * kept a text from reading comes back as problems.
 *
 * It reads with the codecs at hand: read.ts gives it all 33, the playground only those of the types a text can reach
 * (readers.ts says which), and with those it reads as with all of them.
 */
import * as Data from "effect-diagram/Data"
import type * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import type * as Problem from "effect-diagram/Problem"
import * as Array from "effect/Array"
import * as Yaml from "effect/encoding/Yaml"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import type { Format } from "./Example.ts"
import { isKey, keys } from "./keys.ts"
import type { Key } from "./keys.ts"

export interface Read {
  readonly key: Key
  readonly diagram: Diagram.Any
  /** The model as the text gives it, unchecked: `Diagram.drawUnknown` salvages and draws it. */
  readonly model: unknown
  /** What reading the text found (Mermaid's spans, `lossy` notes). */
  readonly problems: ReadonlyArray<Problem.Problem>
  readonly format: Format
}

export type Outcome = Result.Result<Read, ReadonlyArray<Problem.Problem>>

// oxlint-disable-next-line typescript/no-explicit-any -- one record holds every type's codec
export type Codecs = Readonly<Partial<Record<Key, Mermaid.Codec<any>>>>

const said = (code: Problem.Problem["code"], message: string): Problem.Problem => ({
  code,
  severity: "error",
  at: "",
  message
})

/** The problems inside a failed Mermaid read, or one problem saying why the text did not read. */
const failed = (e: Problem.DiagramError): ReadonlyArray<Problem.Problem> =>
  "problems" in e.reason ? e.reason.problems : [said("syntax", e.message)]

/** JSON text to a value, failing as a Result rather than throwing. */
const parseJson = Schema.decodeUnknownResult(Schema.fromJsonString(Schema.Unknown))

/** Whether YAML `text` fails to parse with exactly `message`. */
const failsAlike = (text: string, message: string): boolean => {
  const r = Yaml.parse(text)
  return Result.isFailure(r) && r.failure.message === message
}

const indentOf = (line: string): number => Option.getOrElse(String.search(line, /[^ ]|$/), () => line.length)

/** A line from its first character past the indentation to its end, as the Mermaid path spans a line. */
const lineSpan = (lines: ReadonlyArray<string>, at: number): Problem.Span | undefined => {
  const line = lines[at]
  return line === undefined
    ? undefined
    : { line: at + 1, column: indentOf(line) + 1, endLine: at + 1, endColumn: line.length + 1 }
}

/**
 * The character a flow collection's error points at. Effect's YAML counts a flow offset from the collection's
 * bracket, each later line a newline and its text past the indentation, comments taken out. The collection is the
 * nearest bracket at or above the error's line whose text, read alone, fails alike.
 */
const flowSpan = (lines: ReadonlyArray<string>, at: number, message: string, offset: number) => {
  const bare = (t: string): string => String.replace(t, /(^|[ \t]+)#.*$/, "")
  const end = (lines[at] ?? "").length + 1
  for (let s = at; s >= 0; s--) {
    const line = lines[s] ?? ""
    for (let c = 0; c < line.length; c++) {
      if (line[c] !== "[" && line[c] !== "{") continue
      const flow = [
        String.slice(line, c),
        ...Array.map(lines.slice(s + 1, at + 1), (l) => String.slice(l, indentOf(l)))
      ]
      if (!failsAlike(Array.join(flow, "\n"), message)) continue
      const before = Array.reduce(flow.slice(0, -1), 0, (n, l, i) => n + bare(l).length + (i === 0 ? 0 : 1))
      const column = s === at ? c + offset + 1 : indentOf(lines[at] ?? "") + Math.max(1, offset - before)
      return column > end ? undefined : { line: at + 1, column, endLine: at + 1, endColumn: Math.min(column + 1, end) }
    }
  }
  return undefined
}

/**
 * Where a YAML text that does not parse fails, and the message without the place it names (Effect's YAML says
 * `at line 3`, or `at flow offset 47` inside a flow collection, or nothing). The line is the one named, else the
 * last of the fewest lines that fail alike; inside a flow collection the column is the character it names.
 */
const yamlAt = (text: string, message: string) => {
  if (!failsAlike(text, message)) return undefined
  const lines = String.split(text, "\n")
  const named = /^([\s\S]*) at (line|flow offset) (\d+)$/.exec(message)
  const said = named?.[1] ?? message
  if (named?.[2] === "line") return { said, span: lineSpan(lines, Number(named[3]) - 1) }
  let lo = 1
  let hi = lines.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (failsAlike(Array.join(lines.slice(0, mid), "\n"), message)) hi = mid
    else lo = mid + 1
  }
  const span = named === null ? undefined : flowSpan(lines, lo - 1, message, Number(named[3]))
  return { said, span: span ?? lineSpan(lines, lo - 1) }
}

/**
 * Reading with `codecs` at hand, in the order of `keys`; `names` gives every type's diagram name (`gitGraph`), at
 * hand or not. A type the text reaches whose codec is not at hand throws: readers.ts must have named it.
 */
export const reading = (codecs: Codecs, names: Readonly<Record<Key, string>>) => {
  // oxlint-disable-next-line typescript/no-explicit-any -- as `Codecs`
  const all: ReadonlyArray<Mermaid.Codec<any>> = Array.flatMap(
    keys,
    (k) => Option.toArray(Option.fromUndefinedOr(codecs[k]))
  )
  const codec = (key: Key) => {
    const c = codecs[key]
    if (c === undefined) throw new Error(`the ${key} reader is not at hand`)
    return c
  }

  /** The key of a type by its diagram name (`gitGraph`, `quadrantChart`, `treeView`) or its folder name. */
  const keyOf = (name: string): Key | undefined =>
    isKey(name) ? name : Option.getOrUndefined(Array.findFirst(keys, (k) => names[k] === name))

  const decoded = (key: Key, format: Exclude<Format, "mermaid">, text: string): Outcome => {
    const diagram = codec(key).diagram
    // Parsed only, not checked: the drawing salvages, and the problems come from `Diagram.problems`.
    const parsed = format === "json"
      ? parseJson(text)
      : Schema.decodeResult(Data.codec(diagram, format))(text)
    if (Result.isSuccess(parsed)) return Result.succeed({ key, diagram, model: parsed.success, problems: [], format })
    const at = format === "yaml" ? yamlAt(text, parsed.failure.message) : undefined
    const why = at?.said ?? globalThis.String(parsed.failure)
    const problem = said(
      "syntax",
      `the ${format === "lines" ? "line form" : String.toUpperCase(format)} does not read: ${why}`
    )
    return Result.fail([at?.span === undefined ? problem : { ...problem, span: at.span }])
  }

  /** Reads `text` in `format`; `key` names the type for a data format whose text does not. */
  const read = (format: Format, text: string, key?: Key): Outcome => {
    if (format === "mermaid") {
      const r = Mermaid.read(all)(text)
      if (Result.isFailure(r)) return Result.fail(failed(r.failure))
      const found = keyOf(r.success.type)
      if (found === undefined) return Result.fail([said("unsupported", `no docs page draws ${r.success.type}`)])
      return Result.succeed({
        key: found,
        diagram: codec(found).diagram,
        model: r.success.model,
        problems: r.success.problems,
        format
      })
    }
    if (format === "json") {
      const doc = parseJson(text)
      if (Result.isFailure(doc)) {
        return Result.fail([said("syntax", `the JSON does not read: ${globalThis.String(doc.failure)}`)])
      }
      const v = doc.success
      if (typeof v === "object" && v !== null && "type" in v && "model" in v && typeof v.type === "string") {
        const named = keyOf(v.type)
        return named === undefined
          ? Result.fail([said("unsupported", `no type is named ${v.type}`)])
          : Result.succeed({ key: named, diagram: codec(named).diagram, model: v.model, problems: [], format })
      }
    }
    const header = /^([\w-]+)/.exec(String.trimStart(text))?.[1]
    const given = format === "lines" ? keyOf(header ?? "") ?? key : key
    if (given === undefined) return Result.fail([said("syntax", `say which type this ${format} is`)])
    return decoded(given, format, text)
  }

  /**
   * The format a text looks like: Mermaid when its first word is a Mermaid keyword, else what `Data.detect` says. A
   * line form header names the type the way a Mermaid keyword may (`pie "Pets"`), so such a text is the line form
   * only when it reads as one and not as Mermaid; a text that reads as neither is Mermaid, so its problems are
   * Mermaid's.
   */
  const detect = (text: string): Format => {
    const [first] = String.split(String.trimStart(text), "\n")
    const word = /^[\w-]+/.exec(first)?.[0] ?? ""
    if (
      word !== "" &&
      Array.some(all, (c) => c.keyword === word || String.toLowerCase(c.keyword) === String.toLowerCase(word))
    ) {
      const key = keyOf(word)
      if (key === undefined || Result.isSuccess(Mermaid.read(all)(text))) return "mermaid"
      return Result.isSuccess(decoded(key, "lines", text)) ? "lines" : "mermaid"
    }
    const d = Data.detect(undefined, text)
    return d === "yaml" || d === "json" || d === "lines" ? d : "json"
  }

  return { keyOf, read, detect }
}
