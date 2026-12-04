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
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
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

/**
 * Reading with `codecs` at hand, in the order of `keys`; `names` gives every type's diagram name (`gitGraph`), at
 * hand or not. A type the text reaches whose codec is not at hand throws: readers.ts must have named it.
 */
export const reading = (codecs: Codecs, names: Readonly<Record<Key, string>>) => {
  // oxlint-disable-next-line typescript/no-explicit-any -- as `Codecs`
  const all: ReadonlyArray<Mermaid.Codec<any>> = keys.flatMap((k) => codecs[k] ?? [])
  const codec = (key: Key) => {
    const c = codecs[key]
    if (c === undefined) throw new Error(`the ${key} reader is not at hand`)
    return c
  }

  /** The key of a type by its diagram name (`gitGraph`, `quadrantChart`, `treeView`) or its folder name. */
  const keyOf = (name: string): Key | undefined => isKey(name) ? name : keys.find((k) => names[k] === name)

  const decoded = (key: Key, format: Exclude<Format, "mermaid">, text: string): Outcome => {
    const diagram = codec(key).diagram
    // Parsed only, not checked: the drawing salvages, and the problems come from `Diagram.problems`.
    const parsed = format === "json"
      ? parseJson(text)
      : Schema.decodeResult(Data.codec(diagram, format))(text)
    return Result.isSuccess(parsed)
      ? Result.succeed({ key, diagram, model: parsed.success, problems: [], format })
      : Result.fail([
        said("syntax", `the ${format === "lines" ? "line form" : format} does not read: ${parsed.failure}`)
      ])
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
      if (Result.isFailure(doc)) return Result.fail([said("syntax", `the JSON does not read: ${String(doc.failure)}`)])
      const v = doc.success
      if (typeof v === "object" && v !== null && "type" in v && "model" in v && typeof v.type === "string") {
        const named = keyOf(v.type)
        return named === undefined
          ? Result.fail([said("unsupported", `no type is named ${v.type}`)])
          : Result.succeed({ key: named, diagram: codec(named).diagram, model: v.model, problems: [], format })
      }
    }
    const header = /^([\w-]+)/.exec(text.trimStart())?.[1]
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
    const first = text.trimStart().split("\n", 1)[0] ?? ""
    const word = /^[\w-]+/.exec(first)?.[0] ?? ""
    if (word !== "" && all.some((c) => c.keyword === word || c.keyword.toLowerCase() === word.toLowerCase())) {
      const key = keyOf(word)
      if (key === undefined || Result.isSuccess(Mermaid.read(all)(text))) return "mermaid"
      return Result.isSuccess(decoded(key, "lines", text)) ? "lines" : "mermaid"
    }
    const d = Data.detect(undefined, text)
    return d === "yaml" || d === "json" || d === "lines" ? d : "json"
  }

  return { keyOf, read, detect }
}
