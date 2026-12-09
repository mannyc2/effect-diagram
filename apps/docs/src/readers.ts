/**
 * Which types' readers a text needs, known before any is loaded: the playground loads a type's reader and drawing
 * when the text names it, and reading.ts, given the types named here, reads the text as it would with all 33. Plain
 * functions over what each type's grammar says (its keyword, the aliases `Mermaid.read` also takes, whether case
 * matters) and its diagram name, which the playground's props carry.
 */
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import type { Format } from "./Example.ts"
import { isKey, keys } from "./keys.ts"
import type { Key } from "./keys.ts"

/** A type as a text can name it. */
export interface Words {
  /** The words that start its Mermaid: the grammar's keyword, then its aliases. */
  readonly words: ReadonlyArray<string>
  readonly ignoreCase: boolean
  /** Its diagram name (`gitGraph`), which a JSON text's `type` and a line form's header may give. */
  readonly name: string
}

/** JSON text to a value, as reading.ts parses it. */
const parseJson = Schema.decodeUnknownResult(Schema.fromJsonString(Schema.Unknown))

/** Front matter, as `Mermaid.read` finds it. */
const FRONT = /^\s*---[ \t]*\r?\n[\s\S]*?\r?\n[ \t]*---[ \t]*(?:\r?\n|$)/

const takes = (w: Words, word: string): boolean =>
  Array.some(w.words, (x) => x === word || (w.ignoreCase && String.toLowerCase(x) === String.toLowerCase(word)))

/** The type a name names: its key, or its diagram name (`gitGraph`). */
const keyOf = (table: Readonly<Record<Key, Words>>, name: string): Option.Option<Key> =>
  isKey(name) ? Option.some(name) : Array.findFirst(keys, (k) => table[k].name === name)

/** The types the text's first word names: each whose keyword it is, in any case, and the one it names as a header. */
const firstWordNames = (text: string, table: Readonly<Record<Key, Words>>): ReadonlyArray<Key> => {
  const first = /^[\w-]+/.exec(String.trimStart(text))?.[0] ?? ""
  if (first === "") return []
  const keyword = (k: Key): boolean => {
    const w = table[k].words[0]
    return w !== undefined && String.toLowerCase(w) === String.toLowerCase(first)
  }
  return [...Array.filter(keys, keyword), ...Option.toArray(keyOf(table, first))]
}

/** The type `Mermaid.read` picks: by the first word of the first line after front matter and `%%` comments. */
const picked = (text: string, table: Readonly<Record<Key, Words>>): Option.Option<Key> => {
  const body = String.slice(text, FRONT.exec(text)?.[0].length ?? 0)
  const line = Array.findFirst(
    String.split(body, "\n"),
    (l) => String.trim(l) !== "" && !String.startsWith(String.trim(l), "%%")
  )
  const word = /^[\w-]+/.exec(String.trim(Option.getOrElse(line, () => "")))?.[0] ?? ""
  return Array.findFirst(keys, (k) => takes(table[k], word))
}

/** The type a JSON text names in its `type`, when the text may be JSON. */
const jsonNames = (
  text: string,
  format: Format | undefined,
  table: Readonly<Record<Key, Words>>
): Option.Option<Key> => {
  if (format !== undefined && format !== "json") return Option.none()
  const doc = parseJson(text)
  if (Result.isFailure(doc)) return Option.none()
  const v = doc.success
  return typeof v === "object" && v !== null && "type" in v && typeof v.type === "string"
    ? keyOf(table, v.type)
    : Option.none()
}

/**
 * The types whose readers reading `text` may reach, in the order of `keys`: the given type; the one `Mermaid.read`
 * picks by the first word after front matter and comments; each whose keyword detection matches the text's first
 * word in any case; the type that word names as a line form's header; and the type a JSON text names.
 */
export const wanted = (
  text: string,
  format: Format | undefined,
  type: Key | undefined,
  table: Readonly<Record<Key, Words>>
): ReadonlyArray<Key> => {
  const out = new Set<Key>([
    ...(type === undefined ? [] : [type]),
    ...firstWordNames(text, table),
    ...Option.toArray(picked(text, table)),
    ...Option.toArray(jsonNames(text, format, table))
  ])
  return Array.filter(keys, (k) => out.has(k))
}
