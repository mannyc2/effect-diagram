// A format of your own. The library's reader for a line notation is a form: a list of the lines there are, each
// written once as it looks, with the fields of a part in its places. The same line reads a part and writes it back.
// `Mermaid.make` pairs the form with a type, and the pair is a format: its name is the form's keyword, `Mermaid.read`
// picks it by the text's first word beside Mermaid's own readers, and its codec reads and writes the text. The
// extensions are the page's own: the library reads text, never a file's name.
import * as Grammar from "effect-diagram/Grammar"
import { type Form, lines } from "effect-diagram/kit/Mermaid"
import * as Mermaid from "effect-diagram/Mermaid"
import { Flowchart } from "effect-diagram/types/flowchart"
import type { Model_ } from "effect-diagram/types/flowchart"
import { mermaid as flowchart } from "effect-diagram/types/flowchart/mermaid"
import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { dataJson } from "../../src/files.ts"

/** A node's id, as a line names it. */
const ID: Grammar.Names = { re: "[\\w.-]+", read: (id) => ({ id }), write: (id) => id }
/** The rest of a line, as it is. */
const REST: Grammar.As = { re: ".+", read: String.trim, write: (s) => s }
const { add, on } = Grammar.of(Flowchart)

/** `a -> b`, `a -> b : label` and `a = label`, under a first line that says `arrows`. */
export const grammar: Form = {
  keyword: "arrows",
  expects: "an arrow such as a -> b, or a name such as a = Start",
  lines,
  statements: [
    on("nodes", Grammar.line`${Grammar.name(ID)} = ${Grammar.text("label", REST)}`),
    add(
      "edges",
      Grammar.line`${Grammar.ref("from", ID, "nodes")} -> ${Grammar.ref("to", ID, "nodes")}${Grammar.opt` : ${
        Grammar.text("label", REST)
      }`}`
    )
  ]
}

/** The format: the flowchart type with its own form. */
export const arrows = Mermaid.make(Flowchart, grammar)

/** The page's table of extensions; a name it does not know is read by its first word. */
const byExtension: Readonly<Record<string, Mermaid.Codec<Model_>>> = { ".arrows": arrows, ".mmd": flowchart }

/** Reads a file: the reader its extension names, else whichever takes the text's first word. */
export const readFile = (name: string, text: string) => {
  const codec = byExtension[/\.[^./]+$/.exec(name)?.[0] ?? ""]
  return Mermaid.read(codec === undefined ? [arrows, flowchart] : [codec])(text)
}

const { value } = dataJson("ready.json", Schema.Struct({ at: Schema.String, stages: Schema.Array(Schema.String) }))

/** bench/ready.ts's stages as arrows: each to the next, the last to the question, and its two answers. */
export const file = Array.join([
  "arrows",
  "  passed = Every stage passed?",
  "  merge = The change merges",
  "  fix = Fix it and run again",
  ...Array.map(value.stages.slice(1), (s, i) => `  ${value.stages[i]} -> ${s}`),
  `  ${value.stages[value.stages.length - 1]} -> passed`,
  "  passed -> merge : yes",
  "  passed -> fix : no"
], "\n")
