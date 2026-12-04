/**
 * Which types' readers a text needs, known before any is loaded: the playground loads a type's reader and drawing
 * when the text names it, and reading.ts, given the types named here, reads the text as it would with all 33. Plain
 * functions over what each type's grammar says (its keyword, the aliases `Mermaid.read` also takes, whether case
 * matters) and its diagram name, which the playground's props carry.
 */
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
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
  w.words.some((x) => x === word || (w.ignoreCase && x.toLowerCase() === word.toLowerCase()))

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
  const out = new Set<Key>(type === undefined ? [] : [type])
  const keyOf = (name: string): Key | undefined => isKey(name) ? name : keys.find((k) => table[k].name === name)
  const first = /^[\w-]+/.exec(text.trimStart())?.[0] ?? ""
  if (first !== "") {
    for (const k of keys) if (table[k].words[0]?.toLowerCase() === first.toLowerCase()) out.add(k)
    const named = keyOf(first)
    if (named !== undefined) out.add(named)
  }
  const body = text.slice(FRONT.exec(text)?.[0].length ?? 0)
  const line = body.split("\n").find((l) => l.trim() !== "" && !l.trim().startsWith("%%"))
  const word = /^[\w-]+/.exec(line?.trim() ?? "")?.[0] ?? ""
  const picked = keys.find((k) => takes(table[k], word))
  if (picked !== undefined) out.add(picked)
  const doc = format === undefined || format === "json" ? parseJson(text) : undefined
  if (doc !== undefined && Result.isSuccess(doc)) {
    const v = doc.success
    if (typeof v === "object" && v !== null && "type" in v && typeof v.type === "string") {
      const named = keyOf(v.type)
      if (named !== undefined) out.add(named)
    }
  }
  return keys.filter((k) => out.has(k))
}
