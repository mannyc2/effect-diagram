// A format of your own. The library's reader for a line notation is a grammar: a table of line patterns with typed
// slots, each saying how a matched line changes the model and how a part prints back. `Mermaid.make` pairs it with a
// type, and the pair is a format: its name is the grammar's keyword, `Mermaid.read` picks it by the text's first
// word beside Mermaid's own readers, and its codec reads and writes the text. The extensions are the page's own: the
// library reads text, never a file's name.
import * as Grammar from "effect-diagram/Grammar"
import * as Mermaid from "effect-diagram/Mermaid"
import { Flowchart } from "effect-diagram/types/flowchart"
import type { Model_ } from "effect-diagram/types/flowchart"
import { mermaid as flowchart } from "effect-diagram/types/flowchart/mermaid"
import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { dataJson } from "../../src/files.ts"

type Pattern = Grammar.Pattern<Model_>

/** A slot's value, as text. */
const slot = (v: Grammar.Values, name: string): string => globalThis.String(v[name])

const node = (
  m: Model_,
  id: string
): Model_ => (Array.some(m.nodes, (n) => n.id === id) ? m : { ...m, nodes: [...m.nodes, { id }] })
const edge = (m: Model_, from: string, to: string, label?: string): Model_ => {
  const both = node(node(m, from), to)
  return { ...both, edges: [...both.edges, label === undefined ? { from, to } : { from, to, label }] }
}

const header: Pattern = { pattern: "arrows", slots: {}, read: (m) => m }
const named: Pattern = {
  pattern: "{id:Id} = {label:Rest}",
  slots: {},
  read: (m, v) => {
    const id = slot(v, "id")
    const label = String.trim(slot(v, "label"))
    const known = node(m, id)
    return { ...known, nodes: Array.map(known.nodes, (n) => (n.id === id ? { ...n, label } : n)) }
  }
}
const labelled: Pattern = {
  pattern: "{from:Id} -> {to:Id} : {label:Rest}",
  slots: {},
  read: (m, v) => edge(m, slot(v, "from"), slot(v, "to"), String.trim(slot(v, "label")))
}
const arrow: Pattern = {
  pattern: "{from:Id} -> {to:Id}",
  slots: {},
  read: (m, v) => edge(m, slot(v, "from"), slot(v, "to"))
}

/** `a -> b`, `a -> b : label` and `a = label`, under a first line that says `arrows`. */
export const grammar = Grammar.make<Model_>({
  keyword: "arrows",
  empty: () => ({ nodes: [], edges: [] }),
  patterns: [header, named, labelled, arrow],
  write: (m, w) => {
    w.line("arrows")
    for (const n of m.nodes) if (n.label !== undefined) w.line(`${n.id} = ${n.label}`)
    for (const e of m.edges) {
      w.line(e.label === undefined ? `${e.from} -> ${e.to}` : `${e.from} -> ${e.to} : ${e.label}`)
    }
  }
})

/** The format: the flowchart type with its own grammar. */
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
  "passed = Every stage passed?",
  "merge = The change merges",
  "fix = Fix it and run again",
  ...Array.map(value.stages.slice(1), (s, i) => `${value.stages[i]} -> ${s}`),
  `${value.stages[value.stages.length - 1]} -> passed`,
  "passed -> merge : yes",
  "passed -> fix : no"
], "\n")
