/**
 * What the playground's island is rendered with (islands/Play.ts `render`), at build time: how a text names each
 * type and each type's guide example to start from, so its first load carries no type; and the text it starts with,
 * the flowchart's guide example, read and drawn here, its forms and problems riding in the props.
 */
import * as Mermaid from "effect-diagram/Mermaid"
import * as Array from "effect/Array"
import * as Record from "effect/Record"
import { forms, prepare } from "./draw.ts"
import { shown } from "./islands/PlayRead.ts"
import { detect } from "./read.ts"
import { codecs, type Key, keys, words } from "./types.ts"

/** A type's guide example in Mermaid: the text "Start from a type's example" puts in the field. */
export const startOf = (key: Key): string => Mermaid.write(codecs[key])(codecs[key].diagram.guide.example).text

export const playProps = () => {
  const text = startOf("flowchart")
  const format = detect(text)
  const first = prepare(format, text)
  return {
    types: Record.fromEntries(Array.map(keys, (k) => [k, { ...words[k], start: startOf(k) }])) as Record<
      Key,
      (typeof words)[Key] & { readonly start: string }
    >,
    first: { text, format, problems: Array.map(first.found, shown), forms: forms(first) }
  }
}
