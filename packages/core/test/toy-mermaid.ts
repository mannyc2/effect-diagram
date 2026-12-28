/**
 * A toy Mermaid form for the toy type, test-only: the step-6 corpus law runs on it through `Mermaid.read` dispatch.
 * Groups are blocks that nest and hold their nodes; the rest are lines.
 */
import * as Kit from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Grammar from "@effect-diagram/grammar/Grammar"
import * as String from "effect/String"
import { Toy } from "./toy.ts"

const toy = Grammar.of(Toy)
export const ID: Grammar.Names = {
  re: "[\\p{L}\\p{N}_.][\\p{L}\\p{N}_.\\-]*",
  read: (id) => ({ id }),
  write: (id) => id
}
/** An id as a text of its own. */
const WORD: Grammar.As = { re: ID.re, read: (s) => s, write: (s) => s }
export const REST: Grammar.As = { re: ".*?", read: (s) => s, write: (s) => s }
export const QUOTED: Grammar.As = {
  re: "\"(?:[^\"\\\\]|\\\\.)*\"",
  read: (s) => String.replace(String.slice(s, 1, -1), /\\(.)/g, "$1"),
  write: (s) => `"${String.replace(s, /[\\"]/g, "\\$&")}"`
}
/** The group a node says it is in: read only, for a node is written inside its group. */
const within: Grammar.Piece<unknown> = {
  re: `(${ID.re})`,
  read: (to, [group]) => void (to["group"] = group),
  write: () => undefined
}

export const statements: ReadonlyArray<Grammar.Statement> = [
  Kit.meta("line"),
  toy.add(
    "nodes",
    Grammar.line`node ${Grammar.name(ID)}${Grammar.opt` ${Grammar.text("label", QUOTED)}`}${Grammar
      .opt` in ${within}`}${Grammar.opt` after ${Grammar.list("after", ",", WORD)}`}`,
    { asRead: true }
  ),
  toy.group("groups", Grammar.line`group ${Grammar.name(ID)}${Grammar.opt` ${Grammar.text("label", QUOTED)}`}`, {
    close: "end",
    asRead: true
  }),
  toy.add(
    "notes",
    Grammar.line`note${Grammar.is({ type: "text" })} ${Grammar.name(ID)} ${Grammar.text("text", QUOTED)}${Grammar
      .opt` on ${Grammar.ref("on", ID)}`}`
  ),
  toy.add(
    "notes",
    Grammar.line`link${Grammar.is({ type: "link" })} ${Grammar.name(ID)} ${Grammar.text("href", QUOTED)} on ${
      Grammar.ref("on", ID)
    }`
  ),
  toy.add(
    "edges",
    Grammar.line`${Grammar.ref("from", ID)} --> ${Grammar.ref("to", ID)}${Grammar.opt` as ${
      Grammar.text("id", WORD)
    }`}${Grammar.opt` : ${Grammar.text("label", REST)}`}`
  )
]

export const grammar: Kit.Form = {
  keyword: "toy",
  aliases: ["toy-beta"],
  titled: true,
  expects: "a group, a node, an edge a --> b, a note or a link",
  lines: Kit.lines,
  statements
}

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
