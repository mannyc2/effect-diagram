/**
 * Line forms: one description of a line reads a part and writes it. Nested groups, dividers, blocks with lines of their
 * own, trees, chains and the lines that are none of these; each piece of a line, both ways; and the problems a bad line
 * gets, with their spans.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Grammar from "effect-diagram/Grammar"
import * as Kit from "effect-diagram/kit/Mermaid"
import * as Array from "effect/Array"
import * as String from "effect/String"
import { grammar, ID, QUOTED, REST } from "./toy-mermaid.ts"
import { Toy } from "./toy.ts"

const toy = Grammar.of(Toy)
const id = Grammar.name(ID)
const label = Grammar.text("label", REST)
const form = (statements: ReadonlyArray<Grammar.Statement>, more: Partial<Grammar.Form> = {}): Grammar.Form => ({
  keyword: "toy",
  expects: "a toy",
  lines: Kit.lines,
  statements,
  ...more
})
const readAs = (of: Grammar.Form, body: string) => Grammar.read(Toy, of)(`toy\n${body}`)
const writeAs = (of: Grammar.Form, model: Grammar.Fields) => Grammar.write(Toy, of)(model, () => {})
/** What `body` reads as, after the text it is written back as is checked to be `body` itself. */
const both = (of: Grammar.Form, body: string) => {
  const { model, problems } = readAs(of, body)
  expect(problems).toEqual([])
  expect(writeAs(of, model)).toBe(`toy\n${body}`)
  return model
}
const said = (of: Grammar.Form, body: string) =>
  Array.map(readAs(of, body).problems, (p) => [p.message, p.span?.line, p.span?.column, p.span?.endColumn])

describe("Grammar", () => {
  it("reads groups as blocks that nest, gives each part to the group it is in, and writes them nested", () => {
    const text =
      "  node top\n  group a \"A\"\n    node one\n    group b\n      node two after one, top\n    end\n    node three\n  end"
    expect(both(grammar, text)).toEqual({
      nodes: [
        { id: "top" },
        { id: "one", group: "a" },
        { id: "two", group: "b", after: ["one", "top"] },
        { id: "three", group: "a" }
      ],
      edges: [],
      groups: [{ id: "a", label: "A" }, { id: "b", parent: "a" }]
    })
  })

  it("matches whole words only: opt is not option", () => {
    const WORDS: ReadonlyArray<readonly [string, string]> = [["one", "opt"], ["two", "option"]]
    const words = form([
      toy.add("nodes", Grammar.line`${Grammar.words("label", WORDS)} ${id}`)
    ])
    expect(both(words, "  opt a\n  option b")["nodes"]).toEqual([{ id: "a", label: "one" }, { id: "b", label: "two" }])
    expect(said(words, "options c")).toEqual([["line 2: does not read: options c; expected a toy", 2, 1, 10]])
  })

  it("says what is wrong where it is: a line none reads, a block left open, a stray end, a line outside its group", () => {
    const inGroup = form([
      toy.group("groups", Grammar.line`group ${id}`, { close: "end" }),
      toy.add("nodes", Grammar.line`else ${id}`, {
        divides: true,
        outside: ([name]) => `else ${name ?? ""} is outside the group that takes it`
      })
    ])
    expect(said(inGroup, "  group a\n    else x\n  end\n  A=>B: no")).toEqual([
      ["line 5: does not read: A=>B: no; expected a toy", 5, 3, 11]
    ])
    expect(said(inGroup, "  group a\n    else x")).toEqual([["line 2: the block opened here has no end", 2, 3, 10]])
    expect(said(inGroup, "  end")).toEqual([["line 2: end closes no block", 2, 3, 6]])
    expect(said(inGroup, "  else x")).toEqual([["line 2: else x is outside the group that takes it", 2, 3, 9]])
    // A line that divides its group is written as deep as the group's own.
    expect(both(inGroup, "  group a\n  else x\n  end")["nodes"]).toEqual([{ id: "x", group: "a" }])
  })

  it("takes a form's own lines and case: ; ends a statement, # starts a comment, keywords in any case", () => {
    const semis = (text: string): ReadonlyArray<Grammar.Line> =>
      Array.flatMap(String.split(text, "\n"), (raw, i) => {
        let column = 1
        return Array.map(String.split(String.replace(raw, /#.*$/, ""), ";"), (piece) => {
          const line = { line: i + 1, column, endLine: i + 1, text: piece }
          column += piece.length + 1
          return line
        })
      })
    const lexed = { ...grammar, lines: semis, ignoreCase: true }
    const { model, problems } = Grammar.read(Toy, lexed)(
      "TOY\n  node a; NODE b # not this\n  GROUP x; node c;\n  END\n a --> b"
    )
    expect(problems).toEqual([])
    expect(model).toEqual({
      nodes: [{ id: "a" }, { id: "b" }, { id: "c", group: "x" }],
      edges: [{ from: "a", to: "b" }],
      groups: [{ id: "x" }]
    })
    expect(said(lexed, "  node a; B=>A: two")).toEqual([
      [`line 2: does not read: B=>A: two; expected ${grammar.expects}`, 2, 11, 20]
    ])
  })

  it("keeps escaped quotes and %% inside quotes, and runs a line on while a quote is open", () => {
    const { model, problems } = readAs(
      grammar,
      "node a \"say \\\"hi\\\"\"\n%% a comment\nnode b \"100%% ok\"\nnode c \"path\\\\\"\nnode d \"multi\nline\""
    )
    expect(problems).toEqual([])
    expect(Array.map(Grammar.partsOf(model, "nodes"), (n) => n["label"])).toEqual([
      "say \"hi\"",
      "100%% ok",
      "path\\",
      "multi\nline"
    ])
  })

  it("reads a block's own lines into its part, and the lines of a tree by how deep they are", () => {
    const lines = form([
      toy.part("nodes", Grammar.line`node ${id}`, {
        open: "{",
        close: "}",
        body: [
          Grammar.own(Grammar.line`label: ${label}`),
          Grammar.each("after", Grammar.line`after ${Grammar.text("", REST)}`)
        ]
      })
    ], { lines: Kit.descrLines })
    expect(both(lines, "  node a\n  node b {\n    label: B\n    after a\n    after c\n  }\n  node c")["nodes"]).toEqual(
      [
        { id: "a" },
        { id: "b", label: "B", after: ["a", "c"] },
        { id: "c" }
      ]
    )
    const tree = form([toy.group("groups", id, { tree: true })])
    expect(both(tree, "  a\n    b\n      c\n    d\n  e")["groups"]).toEqual([
      { id: "a" },
      { id: "b", parent: "a" },
      { id: "c", parent: "b" },
      { id: "d", parent: "a" },
      { id: "e" }
    ])
  })

  it("reads sections up to the next one, and writes what no section holds before them", () => {
    const sections = form([
      toy.group("groups", Grammar.line`section ${id}`),
      toy.add("nodes", Grammar.line`node ${id}`)
    ])
    expect(both(sections, "  node a\n  section s\n    node b\n  section t\n    node c")).toMatchObject({
      nodes: [{ id: "a" }, { id: "b", group: "s" }, { id: "c", group: "t" }],
      groups: [{ id: "s" }, { id: "t" }]
    })
  })

  it("reads a chain as links from each part to each of the next, and one more line of a part into it", () => {
    const chains = form([
      toy.on("nodes", Grammar.line`${id} = ${label}`),
      toy.chain("edges", {
        nodes: "nodes",
        node: id,
        ends: ["from", "to"],
        link: Grammar.line`-->${Grammar.opt`|${Grammar.text("label", { ...REST, re: "[^|]*" })}|`}`
      })
    ])
    const { model, problems } = readAs(chains, "a & b --> c -->|go| d\nd = Done")
    expect(problems).toEqual([])
    expect(model).toMatchObject({
      nodes: [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d", label: "Done" }],
      edges: [{ from: "a", to: "c" }, { from: "b", to: "c" }, { from: "c", to: "d", label: "go" }]
    })
    expect(writeAs(chains, model)).toBe("toy\n  d = Done\n  a --> c\n  b --> c\n  c -->|go| d")
    expect(said(chains, "a --> ")).toEqual([["line 2: expected a name, found \"\"", 2, 1, 7]])
  })

  it("gives a part whose line has no id one of its own, past the ones there are", () => {
    const named = form([
      toy.add("nodes", Grammar.line`node ${label}`, { id: ({ label }) => String.toLowerCase(Grammar.str(label)) })
    ])
    expect(readAs(named, "node A\nnode a\nnode A").model["nodes"]).toEqual([
      { id: "a", label: "A" },
      { id: "a_2", label: "a" },
      { id: "a_3", label: "A" }
    ])
  })

  it("reads pieces into fields and writes them back, and says what a wrong word should have been", () => {
    const part: Grammar.Fields = {}
    const failed: Array<string> = []
    const pieceOf = (piece: Grammar.Piece, text: string) => {
      const said = form([{ line: piece, read: (got, cx) => piece.read(part, got, cx) }])
      failed.push(...Array.map(readAs(said, text).problems, (p) => p.message))
      return Grammar.write(
        Toy,
        form([{
          line: piece,
          read: () => {},
          write: (out) => out.line(piece.write(part, out) ?? "nothing")
        }])
      )(part, () => {})
    }
    expect(pieceOf(Grammar.num("size", "a size"), "2.50")).toBe("toy\n  2.5")
    expect(pieceOf(Grammar.num("size", "a size"), "big")).toBe("toy\n  2.5")
    expect(pieceOf(Grammar.list("tags", ",", { ...REST, re: "[^,]*" }), "a,, b ,c")).toBe("toy\n  a, b, c")
    expect(pieceOf(Grammar.choice("side", "a side", ["left", "right"]), "LEFT")).toBe("toy\n  left")
    expect(pieceOf(Grammar.choice("side", "a side", ["left", "right"]), "up")).toBe("toy\n  left")
    expect(pieceOf(Grammar.text("none", QUOTED, "-"), "\"\"")).toBe("toy\n  -")
    expect(pieceOf(Grammar.is({ kind: "x" }), "")).toBe("toy\n  nothing")
    expect(part).toEqual({ size: 2.5, tags: ["a", "b", "c"], side: "left" })
    expect(failed).toEqual(["line 2: a size is a number: big", "line 2: a side is left, right: up"])
    expect(Array.map([1e-7, 1e21, 0.5, -3], Grammar.written)).toEqual([
      "0.0000001",
      "1000000000000000000000",
      "0.5",
      "-3"
    ])
  })

  it("checks a line against the fields its collection has", () => {
    // @ts-expect-error -- a node has no text
    toy.add("nodes", Grammar.line`node ${Grammar.text("text", QUOTED)}`)
    // @ts-expect-error -- the toy has no such collection
    toy.add("tasks", id)
    expect(toy.add("notes", Grammar.line`note ${Grammar.text("text", QUOTED)}`).coll).toBe("notes")
  })
})

describe("Grammar: the block a part is in", () => {
  it("keeps every part whose group is not there, in order, and a group with no id holds none", () => {
    const node = toy.add("nodes", Grammar.line`node ${id}${Grammar.opt` in ${Grammar.ref("group", ID)}`}`)
    const byId = form([node, toy.group("groups", Grammar.line`group ${id}`, { close: "end" })])
    const { model } = readAs(byId, "node a in gone\ngroup g\nnode b\nend\nnode c")
    expect(model["nodes"]).toEqual([{ id: "a", group: "gone" }, { id: "b", group: "g" }, { id: "c" }])
    expect(writeAs(byId, model)).toBe("toy\n  node a in gone\n  node c\n  group g\n    node b in g\n  end")
    const byLabel = form([node, toy.group("groups", Grammar.line`group ${label}`, { close: "end" })])
    expect(writeAs(byLabel, { nodes: [{ id: "a" }], groups: [{ label: "G" }] })).toBe("toy\n  node a\n  group G\n  end")
  })

  it("puts a part named again into the innermost block, unless that holds only what is new in it", () => {
    const groups = form([
      toy.part("nodes", Grammar.line`node ${id}`),
      toy.group("groups", Grammar.line`group ${id}`, { close: "end" }),
      toy.group("groups", Grammar.line`fresh ${id}`, { close: "end", fresh: true })
    ])
    const { model } = readAs(groups, "node a\nnode b\nfresh f\nnode a\nnode c\ngroup g\nnode b\nend\nend")
    expect(model).toEqual({
      nodes: [{ id: "a" }, { id: "c", group: "f" }, { id: "b", group: "g" }],
      edges: [],
      groups: [{ id: "f" }, { id: "g", parent: "f" }]
    })
    // Of two lines that could say a group, the first does.
    expect(writeAs(groups, model)).toBe(
      "toy\n  node a\n  group f\n    node c\n    group g\n      node b\n    end\n  end"
    )
  })

  it("puts what is wrong with a text of no lines at its start", () => {
    const some = form([{ line: id, read: () => {}, done: (cx) => cx.fail("no node") }])
    expect(Array.map(Grammar.read(Toy, some)("").problems, (p) => [p.message, p.span])).toEqual([
      ["line 1: no node", { line: 1, column: 1, endLine: 1, endColumn: 1 }]
    ])
  })
})
