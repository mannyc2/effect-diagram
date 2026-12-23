/**
 * The 33 types the docs draw, from the library's registry (`effect-diagram/Types`): each by its Mermaid codec, which
 * carries the type itself (`codec.diagram`). The build and the tests read any of them; the playground loads each when
 * a text names it, and a page that draws one type imports only that type.
 */
import * as Types from "effect-diagram/Types"
import * as Array from "effect/Array"
import * as Record from "effect/Record"
import { keys } from "./keys.ts"
import type { Key } from "./keys.ts"
import type { Words } from "./readers.ts"

export { isKey, keys, names } from "./keys.ts"
export type { Key } from "./keys.ts"

/** Each type's Mermaid codec, by key. */
export const codecs = Record.fromEntries(Array.map(keys, (k) => [k, Types.byFolder[k].mermaid])) as Readonly<
  Record<Key, Types.Entry["mermaid"]>
>

/** Every type's codec, in key order. */
export const all = Types.all

/** Each type's Mermaid grammar: its keyword, the aliases `Mermaid.read` also takes, and whether their case matters. */
export const grammars = Record.fromEntries(
  Array.map(keys, (k): readonly [string, Types.Entry["grammar"]] => [k, Types.byFolder[k].grammar])
) as Readonly<
  Record<Key, Types.Entry["grammar"]>
>

/** Each type's diagram name, as its codec gives it (`gitGraph`). */
export const typeNames = Record.fromEntries(Array.map(keys, (k) => [k, codecs[k].diagram.name])) as Readonly<
  Record<Key, string>
>

/** How a text names each type, for the playground to know before it loads one (readers.ts). */
export const words = Record.fromEntries(Array.map(keys, (k): readonly [Key, Words] => {
  const g = grammars[k]
  return [k, { words: [g.keyword, ...(g.aliases ?? [])], ignoreCase: g.ignoreCase === true, name: typeNames[k] }]
})) as Readonly<Record<Key, Words>>
