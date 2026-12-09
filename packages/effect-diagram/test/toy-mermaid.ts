/**
 * A toy Mermaid grammar for the toy type, test-only: the step-6 corpus law runs on it through `Mermaid.read`
 * dispatch. Groups are blocks that nest; the rest are lines, using zero-throw `cx.fail` and direct `Writer`.
 */
import * as Grammar from "effect-diagram/Grammar"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Array from "effect/Array"
import * as String from "effect/String"
import { type Model, Toy } from "./toy.ts"

type P = Grammar.Pattern<Model>
type Cx = Grammar.Context<Model>

const ID = "[\\p{L}\\p{N}_.][\\p{L}\\p{N}_.\\-]*"
const QUOTED = "\"((?:[^\"\\\\]|\\\\.)*)\""
const KEYWORDS = ["toy", "toy-beta", "title", "group", "end", "node", "note", "link"]
const unquote = (s: string) => String.replace(s, /\\(.)/g, "$1")
const quote = (s: string | undefined) => (s === undefined ? "" : ` "${String.replace(s, /[\\"]/g, "\\$&")}"`)
const word = (...of: Array<string>): Grammar.Slot => ({ _tag: "Word", of })

/** A rich statement's tail, or `cx.fail` reporting `syntax` at the line without throwing. */
const tail = (re: RegExp, rest: unknown, what: string, cx: Cx): RegExpExecArray | undefined => {
  const m = re.exec(globalThis.String(rest))
  if (m === null) {
    cx.fail(`${what} does not read: ${String.trim(globalThis.String(rest))}`)
    return undefined
  }
  return m
}

const header: P = { pattern: "{kw}", slots: { kw: word("toy", "toy-beta") }, read: () => {} }
const title: P = { pattern: "title {text:Rest}", read: (m, v) => ({ ...m, title: globalThis.String(v["text"]) }) }

const NODE = new RegExp(
  `^(?:\\s*${QUOTED})?(?:\\s*in\\s+(${ID}))?(?:\\s*after\\s+(${ID}(?:\\s*,\\s*${ID})*))?\\s*$`,
  "u"
)
const node: P = {
  pattern: "node {id:Id}{rest:Rest}",
  read: (m, v, cx) => {
    const hit = tail(NODE, v["rest"], `node ${globalThis.String(v["id"])}`, cx)
    if (hit === undefined) return
    const [, label, group, after] = hit
    const around = cx.blocks.at(-1)?.values["id"]
    const inGroup = group ?? (typeof around === "string" ? around : undefined)
    return {
      ...m,
      nodes: [...m.nodes, {
        id: globalThis.String(v["id"]),
        ...(label === undefined ? {} : { label: unquote(label) }),
        ...(inGroup === undefined ? {} : { group: inGroup }),
        ...(after === undefined ? {} : { after: Array.map(String.split(after, ","), (s) => String.trim(s)) })
      }]
    }
  }
}

const EDGE = new RegExp(`^(?:\\s*as\\s+(${ID}))?(?:\\s*:\\s*(.*))?$`, "u")
const edge: P = {
  pattern: "{from:Id} --> {to:Id}{rest:Rest}",
  read: (m, v, cx) => {
    const hit = tail(EDGE, v["rest"], "an edge", cx)
    if (hit === undefined) return
    const [, id, label] = hit
    const ends = { from: globalThis.String(v["from"]), to: globalThis.String(v["to"]) }
    return {
      ...m,
      edges: [...m.edges, { ...(id === undefined ? {} : { id }), ...ends, ...(label === undefined ? {} : { label }) }]
    }
  }
}

const ON = new RegExp(`^(?:\\s*on\\s+(${ID}))?\\s*$`, "u")
const note: P = {
  pattern: "note {id:Id} {text:Label}{rest:Rest}",
  read: (m, v, cx) => {
    const hit = tail(ON, v["rest"], "a note", cx)
    if (hit === undefined) return
    const [, on] = hit
    const text = { type: "text" as const, id: globalThis.String(v["id"]), text: globalThis.String(v["text"]) }
    return { ...m, notes: [...(m.notes ?? []), { ...text, ...(on === undefined ? {} : { on }) }] }
  }
}
const link: P = {
  pattern: "link {id:Id} {href:Label} on {on:Id}",
  read: (m, v) => ({
    ...m,
    notes: [...(m.notes ?? []), {
      type: "link",
      id: globalThis.String(v["id"]),
      href: globalThis.String(v["href"]),
      on: globalThis.String(v["on"])
    }]
  })
}

const GROUP = new RegExp(`^(?:\\s*${QUOTED})?\\s*$`, "u")
const group: P = {
  pattern: "group {id:Id}{rest:Rest}",
  read: (m, v, cx) => {
    const hit = tail(GROUP, v["rest"], `group ${globalThis.String(v["id"])}`, cx)
    if (hit === undefined) return
    const [, label] = hit
    const parent = cx.blocks.at(-2)?.values["id"]
    return {
      ...m,
      groups: [...(m.groups ?? []), {
        id: globalThis.String(v["id"]),
        ...(label === undefined ? {} : { label: unquote(label) }),
        ...(typeof parent === "string" ? { parent } : {})
      }]
    }
  }
}

const write = (m: Model, w: Grammar.Writer, report: Grammar.Report): void =>
  w.block("toy", () => {
    if (m.title !== undefined) w.line(`title ${m.title}`)
    const groups = m.groups ?? []
    const order: Array<string> = []
    const tree = (parent: string | undefined): void => {
      for (const g of groups) {
        if (g.parent !== parent) continue
        order.push(g.id)
        w.block(`group ${g.id}${quote(g.label)}`, () => tree(g.id), "end")
      }
    }
    tree(undefined)
    if (Array.join(order, " ") !== Array.join(Array.map(groups, (g) => g.id), " ")) {
      report({ code: "lossy", severity: "info", at: "", message: "groups are written as a tree, in its order" })
    }
    for (const n of m.nodes) {
      const after = n.after === undefined || n.after.length === 0 ? "" : ` after ${Array.join(n.after, ", ")}`
      w.line(`node ${n.id}${quote(n.label)}${n.group === undefined ? "" : ` in ${n.group}`}${after}`)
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
      w.line(
        `${e.from} --> ${e.to}${e.id === undefined ? "" : ` as ${e.id}`}${e.label === undefined ? "" : ` : ${e.label}`}`
      )
    }
    for (const n of m.notes ?? []) {
      w.line(
        n.type === "text"
          ? `note ${n.id} ${String.trim(quote(n.text))}${n.on === undefined ? "" : ` on ${n.on}`}`
          : `link ${n.id} ${String.trim(quote(n.href))} on ${n.on}`
      )
    }
  })

export const grammar = Grammar.make<Model>({
  keyword: "toy",
  aliases: ["toy-beta"],
  empty: () => ({ nodes: [], edges: [] }),
  header,
  patterns: [title, node, note, link, edge],
  blocks: [{ open: group, close: "end" }],
  write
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
