/**
 * A toy Mermaid grammar for the toy type, test-only: the step-6 corpus law runs on it through `Mermaid.read`
 * dispatch. Groups are blocks that nest; the rest are lines, two of them rich statements read from a `Rest` slot:
 *
 *   toy
 *     title Review
 *     group work "Work"
 *       group inner
 *       end
 *     end
 *     node draft "Draft" in work after a, b
 *     draft --> review : submit
 *     work --> done as ship
 *     note n1 "two steps" on draft
 *     link n2 "https://example.com" on done
 *
 * A node inside a group block is in it. The writer prints groups as a tree and everything else in model order, and
 * reports what the text cannot hold: groups out of tree order (`lossy`), an edge from a keyword (`unsupported`).
 */
import * as Grammar from "effect-diagram/Grammar"
import * as Mermaid from "effect-diagram/Mermaid"
import type * as Problem from "effect-diagram/Problem"
import { type Model, Toy } from "./toy.ts"

type P = Grammar.Pattern<Model>
type Row = Grammar.Row<Model>

const ID = "[\\p{L}\\p{N}_.][\\p{L}\\p{N}_.\\-]*"
const QUOTED = "\"((?:[^\"\\\\]|\\\\.)*)\""
const KEYWORDS = ["toy", "toy-beta", "title", "group", "end", "node", "note", "link"]
const unquote = (s: string) => s.replace(/\\(.)/g, "$1")
const quote = (s: string | undefined) => (s === undefined ? "" : ` "${s.replace(/[\\"]/g, "\\$&")}"`)
const word = (...of: Array<string>): Grammar.Slot => ({ _tag: "Word", of })

/** A rich statement's tail, or a throw the grammar reports as `syntax` at the line. */
const tail = (re: RegExp, rest: unknown, what: string): RegExpExecArray => {
  const m = re.exec(String(rest))
  if (m === null) throw new Error(`${what} does not read: ${String(rest).trim()}`)
  return m
}

const header: P = { pattern: "{kw}", slots: { kw: word("toy", "toy-beta") }, read: (m) => m }
const title: P = { pattern: "title {text:Rest}", slots: {}, read: (m, v) => ({ ...m, title: String(v["text"]) }) }

const NODE = new RegExp(
  `^(?:\\s*${QUOTED})?(?:\\s*in\\s+(${ID}))?(?:\\s*after\\s+(${ID}(?:\\s*,\\s*${ID})*))?\\s*$`,
  "u"
)
const node: P = {
  pattern: "node {id:Id}{rest:Rest}",
  slots: {},
  read: (m, v, cx) => {
    const [, label, group, after] = tail(NODE, v["rest"], `node ${String(v["id"])}`)
    const around = cx.blocks.at(-1)?.values["id"]
    const inGroup = group ?? (typeof around === "string" ? around : undefined)
    return {
      ...m,
      nodes: [...m.nodes, {
        id: String(v["id"]),
        ...(label === undefined ? {} : { label: unquote(label) }),
        ...(inGroup === undefined ? {} : { group: inGroup }),
        ...(after === undefined ? {} : { after: after.split(",").map((s) => s.trim()) })
      }]
    }
  }
}

const EDGE = new RegExp(`^(?:\\s*as\\s+(${ID}))?(?:\\s*:\\s*(.*))?$`, "u")
const edge: P = {
  pattern: "{from:Id} --> {to:Id}{rest:Rest}",
  slots: {},
  read: (m, v) => {
    const [, id, label] = tail(EDGE, v["rest"], "an edge")
    const ends = { from: String(v["from"]), to: String(v["to"]) }
    return {
      ...m,
      edges: [...m.edges, { ...(id === undefined ? {} : { id }), ...ends, ...(label === undefined ? {} : { label }) }]
    }
  }
}

const ON = new RegExp(`^(?:\\s*on\\s+(${ID}))?\\s*$`, "u")
const note: P = {
  pattern: "note {id:Id} {text:Label}{rest:Rest}",
  slots: {},
  read: (m, v) => {
    const [, on] = tail(ON, v["rest"], "a note")
    const text = { type: "text" as const, id: String(v["id"]), text: String(v["text"]) }
    return { ...m, notes: [...(m.notes ?? []), { ...text, ...(on === undefined ? {} : { on }) }] }
  }
}
const link: P = {
  pattern: "link {id:Id} {href:Label} on {on:Id}",
  slots: {},
  read: (m, v) => ({
    ...m,
    notes: [...(m.notes ?? []), { type: "link", id: String(v["id"]), href: String(v["href"]), on: String(v["on"]) }]
  })
}

const GROUP = new RegExp(`^(?:\\s*${QUOTED})?\\s*$`, "u")
const group: P = {
  pattern: "group {id:Id}{rest:Rest}",
  slots: {},
  read: (m, v, cx) => {
    const [, label] = tail(GROUP, v["rest"], `group ${String(v["id"])}`)
    const parent = cx.blocks.at(-2)?.values["id"]
    return {
      ...m,
      groups: [...(m.groups ?? []), {
        id: String(v["id"]),
        ...(label === undefined ? {} : { label: unquote(label) }),
        ...(typeof parent === "string" ? { parent } : {})
      }]
    }
  }
}

const rows = (m: Model, report: Grammar.Report): Array<Row> => {
  const lossy = (message: string): Problem.Problem => ({ code: "lossy", severity: "info", at: "", message })
  const groups = m.groups ?? []
  const order: Array<string> = []
  const tree = (parent: string | undefined): Array<Row> =>
    groups.filter((g) => g.parent === parent).map((g) => {
      order.push(g.id)
      return { pattern: group, values: { id: g.id, rest: quote(g.label) }, children: tree(g.id) }
    })
  const body: Array<Row> = m.title === undefined ? [] : [{ pattern: title, values: { text: m.title } }]
  body.push(...tree(undefined))
  if (order.join(" ") !== groups.map((g) => g.id).join(" ")) report(lossy("groups are written as a tree, in its order"))
  for (const n of m.nodes) {
    const rest = `${quote(n.label)}${n.group === undefined ? "" : ` in ${n.group}`}${
      n.after === undefined || n.after.length === 0 ? "" : ` after ${n.after.join(", ")}`
    }`
    body.push({ pattern: node, values: { id: n.id, rest } })
  }
  for (const e of m.edges) {
    if (KEYWORDS.includes(e.from)) {
      report({
        code: "unsupported",
        severity: "error",
        at: "",
        message: `an edge from ${e.from} reads as a ${e.from} line`
      })
    }
    const rest = `${e.id === undefined ? "" : ` as ${e.id}`}${e.label === undefined ? "" : ` : ${e.label}`}`
    body.push({ pattern: edge, values: { from: e.from, to: e.to, rest } })
  }
  for (const n of m.notes ?? []) {
    body.push(
      n.type === "text"
        ? {
          pattern: note,
          values: { id: n.id, text: quote(n.text).trim(), rest: n.on === undefined ? "" : ` on ${n.on}` }
        }
        : { pattern: link, values: { id: n.id, href: quote(n.href).trim(), on: n.on } }
    )
  }
  return [{ pattern: header, values: { kw: "toy" }, children: body }]
}

export const grammar = Grammar.make<Model>({
  keyword: "toy",
  aliases: ["toy-beta"],
  empty: () => ({ nodes: [], edges: [] }),
  patterns: [header, title, node, note, link, edge],
  blocks: [{ open: group, close: "end" }],
  rows
})

export const mermaid = Mermaid.make(Toy, grammar)

/** The toy corpus: every line the grammar reads, front matter and directives, and the problems a read keeps. */
export const examples: ReadonlyArray<{ readonly name: string; readonly text: string }> = [
  {
    name: "the guide example",
    text:
      "toy\n  title Review\n  group work \"Work\"\n  end\n  node draft \"Draft\" in work\n  node review \"Review\" in work after draft\n  node done\n  draft --> review : submit\n  work --> done as ship\n  note n1 \"two steps\" on draft"
  },
  {
    name: "nested groups and nodes inside them",
    text:
      "toy\n  group outer \"Outer\"\n    group inner\n      node a \"A\"\n    end\n    node b\n  end\n  node c after a, b\n  a --> b\n  b --> c : on to \"c\"\n  inner --> c as i2c"
  },
  {
    name: "front matter title and config",
    text:
      "---\ntitle: From front\nconfig:\n  theme: dark\n  toy:\n    compact: true\n---\ntoy\n  node a\n  node b\n  a --> b"
  },
  { name: "the text's own title wins", text: "---\ntitle: Ignored\n---\ntoy\n  title Kept\n  node a\n  a --> a" },
  {
    name: "directives and comments",
    text:
      "%%{init: {'theme': 'forest', 'toy': {'wrap': true}}}%%\n%% a comment\ntoy\n  %% another\n  node x \"X \\\"quoted\\\"\"\n  node y\n  x --> y : yes\n  link l1 \"https://example.com/a\" on y"
  },
  { name: "an alias keyword", text: "toy-beta\n  node a\n  node b\n  b --> a" },
  {
    name: "a quoted multi-line front matter value (s3-5)",
    text: "---\ntitle: \"A title that\nruns on\"\n---\ntoy\n  node a\n  a --> a"
  },
  {
    name: "notes, links and labels with spaces",
    text:
      "toy\n  title Notes and links\n  node start \"Start here\"\n  node end2 \"The end\"\n  start --> end2 : go on\n  note n1 \"first, then\" on start\n  note n2 \"floating\"\n  link n3 \"https://example.com\" on end2"
  }
]
