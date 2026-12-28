/** `Grammar.read`: which lines a text has, the groups they stand in, and the problems a bad one gets, with places. */
import * as Problem from "@effect-diagram/doc/Problem"
import * as Grammar from "@effect-diagram/grammar/Grammar"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as String from "effect/String"
import { edge, form, group, ID, id, label, model, node, read, REST, said, Toy, toy } from "./fixtures.ts"

const plain = form([node, edge, group])
const noted = form([toy.add("notes", Grammar.line`note ${id} ${Grammar.text("text", REST)}`)])
/** The note a line leaves. */
const note = (of: Grammar.Form, line: string) => Grammar.partsOf(model(of, line), "notes")[0]?.["text"]
const none = (of: Grammar.Form, line: string, column: number, end: number) =>
  expect(said(of, line)).toEqual([[`line 2: does not read: ${String.trim(line)}; expected a toy`, 2, column, end]])

describe("the header", () => {
  const headed = form([node], { aliases: ["toy-beta"] })
  const problems = (text: string) => Array.map(Grammar.read(Toy, headed)(text).problems, (p) => p.message)

  it("is the keyword or an alias, before the first line", () => {
    expect([problems("toy\nnode a"), problems("\n%% c\ntoy-beta\nnode a"), problems("toy;\nnode a")]).toEqual([
      [],
      [],
      []
    ])
  })

  it("may be missing: the first line is then read as any other", () => {
    expect(Grammar.read(Toy, headed)("node a").model["nodes"]).toEqual([{ id: "a" }])
  })

  it("is read once only", () => {
    expect(problems("toy\ntoy")).toEqual(["line 2: does not read: toy; expected a toy"])
  })

  it("may read fields of the model", () => {
    const way = form([node], {
      header: Grammar.line`toy${Grammar.opt` ${Grammar.text("title", REST)}`}`
    })
    expect(Grammar.read(Toy, way)("toy My toy %% c\nnode a").model["title"]).toBe("My toy")
  })
})

describe("what is no line of the diagram", () => {
  it("is passed over: blank lines, comments and bare ;", () => {
    expect(model(plain, "\n   \n%% note\n  %% more\n;\n ; ; \nnode a")["nodes"]).toEqual([{ id: "a" }])
  })

  const endings = ["node a;", "node a ;", "node a; ;", "; node a", "node a %% why", "node a; %% why"]
  for (const line of endings) {
    it(`reads ${JSON.stringify(line)} as its statement`, () => {
      expect(model(plain, line)["nodes"]).toEqual([{ id: "a" }])
    })
  }

  const texts: ReadonlyArray<readonly [string, string, string]> = [
    ["a ; that ends a line", "note n done;", "done"],
    ["the ; of a character's code", "note n tag #35;", "tag #35;"],
    ["the ; of an entity", "note n a &amp;", "a &amp;"],
    ["no ; of a colour", "note n fill:#333;", "fill:#333"],
    ["one ; of a code with several", "note n #35;;", "#35;"],
    ["no ; after a code that has none", "note n tag #35", "tag #35"],
    ["a comment that its own words take", "note n all %% of it", "all %% of it"]
  ]
  for (const [name, line, text] of texts) {
    it(`keeps in a text ${name} apart`, () => {
      expect(note(noted, line)).toBe(text)
    })
  }

  it("takes a comment off every line of a form that says so, but not one in quotes", () => {
    const commented = { ...noted, comments: true }
    expect(note(commented, "note n some %% gone")).toBe("some")
    expect(note(commented, "note n \"a %% b\"")).toBe("\"a %% b\"")
  })

  it("keeps the ; of a line the form reads whole", () => {
    expect(note({ ...noted, whole: /^note/ }, "note n a;")).toBe("a;")
  })

  it("keeps the ; of a statement that reads whole", () => {
    const whole = form([{ ...toy.add("notes", Grammar.line`note ${id} ${Grammar.text("text", REST)}`), whole: true }])
    expect(note(whole, "note n a;")).toBe("a;")
  })

  it("reads keywords in any case where the form says so", () => {
    const loose = { ...plain, ignoreCase: true }
    expect(Grammar.read(Toy, loose)("TOY\nGROUP g\nNode a\nEND").model).toEqual({
      nodes: [{ id: "a", group: "g" }],
      edges: [],
      groups: [{ id: "g" }]
    })
    expect(read(plain, "Node a").problems).toHaveLength(1)
  })
})

describe("a line that does not read", () => {
  it("is quoted, with what the form expects, at its place", () => {
    none(plain, "  A=>B: no", 3, 11)
  })

  it("quotes only the start of a long one", () => {
    const [problem] = read(plain, String.repeat("?", 100)).problems
    expect(problem?.message).toBe(`line 2: does not read: ${String.repeat("?", 80)}; expected a toy`)
  })

  it("is quoted as it was written", () => {
    expect(said(plain, "?;")).toEqual([["line 2: does not read: ?;; expected a toy", 2, 1, 3]])
  })

  it("is placed where its form's lines say it stands", () => {
    const at = form([node], {
      lines: (text) =>
        Array.map(String.split(text, "\n"), (t, i) => ({ line: i + 1, column: 5, endLine: i + 3, text: t }))
    })
    expect(read(at, " ?").problems[0]?.span).toEqual({ line: 2, column: 6, endLine: 4, endColumn: 7 })
  })

  it("ends where the last of its own lines does", () => {
    const joined = form([node], {
      lines: () => [{ line: 1, endLine: 1, text: "toy" }, { line: 2, endLine: 3, text: "ab\ncdef" }]
    })
    expect(read(joined, "").problems[0]?.span).toEqual({ line: 2, column: 1, endLine: 3, endColumn: 5 })
  })

  it("leaves the lines round it read", () => {
    expect(read(plain, "node a\n?\nnode b").model["nodes"]).toEqual([{ id: "a" }, { id: "b" }])
  })
})

describe("the blocks a line stands in", () => {
  it("nest, and each part is of the innermost", () => {
    const got = model(plain, "node top\ngroup a\nnode one\ngroup b\nnode two\nend\nnode three\nend\nnode last")
    expect(got["groups"]).toEqual([{ id: "a" }, { id: "b", parent: "a" }])
    expect(Array.map(Grammar.partsOf(got, "nodes"), (n) => [n["id"], n["group"]])).toEqual([
      ["top", undefined],
      ["last", undefined],
      ["one", "a"],
      ["three", "a"],
      ["two", "b"]
    ])
  })

  it("say where one was opened that is never closed", () => {
    expect(said(plain, "  group a\n    node x")).toEqual([["line 2: the block opened here has no end", 2, 3, 10]])
    expect(model(plain, "group a\nnode x\nend")["nodes"]).toEqual([{ id: "x", group: "a" }])
  })

  it("say that an end closes none", () => {
    expect(said(plain, "  end")).toEqual([["line 2: end closes no block", 2, 3, 6]])
  })

  const sections = form([
    group,
    toy.group("groups", Grammar.line`section ${id}`),
    node
  ])

  it("end a section at the next one", () => {
    expect(model(sections, "node a\nsection s\nnode b\nsection t\nnode c")).toMatchObject({
      nodes: [{ id: "a" }, { id: "b", group: "s" }, { id: "c", group: "t" }],
      groups: [{ id: "s" }, { id: "t" }]
    })
  })

  it("end the sections in a block with the block", () => {
    const got = model(sections, "group g\nsection s\nnode a\nend\nnode b")
    expect(got["nodes"]).toEqual([{ id: "b" }, { id: "a", group: "s" }])
    expect(got["groups"]).toEqual([{ id: "g" }, { id: "s", parent: "g" }])
  })

  it("follow the depth of a tree's lines", () => {
    const tree = form([toy.group("groups", id, { tree: true })])
    expect(model(tree, "  a\n    b\n      c\n    d\n  e")["groups"]).toEqual([
      { id: "a" },
      { id: "b", parent: "a" },
      { id: "c", parent: "b" },
      { id: "d", parent: "a" },
      { id: "e" }
    ])
  })

  it("take a part named again, unless the block holds only what is new in it", () => {
    const named = form([
      toy.part("nodes", Grammar.line`node ${id}`),
      group,
      toy.group("groups", Grammar.line`fresh ${id}`, { close: "end", fresh: true })
    ])
    const got = model(named, "node a\nnode b\nfresh f\nnode a\nnode c\ngroup g\nnode b\nend\nend")
    expect(got["nodes"]).toEqual([{ id: "a" }, { id: "c", group: "f" }, { id: "b", group: "g" }])
  })

  it("leave a part in the first group that holds it", () => {
    const named = form([toy.part("nodes", Grammar.line`node ${id}`), group])
    const got = model(named, "group f\nnode a\nend\ngroup g\nnode a\nend")
    expect(got["nodes"]).toEqual([{ id: "a", group: "f" }])
  })

  it("take no name that turns out to be a group's for a part of its own", () => {
    const linked = form([
      toy.add("edges", Grammar.line`${Grammar.ref("from", ID, "nodes")} --> ${Grammar.ref("to", ID, "nodes")}`),
      group
    ])
    const got = model(linked, "a --> g\ngroup g\nend")
    expect([got["nodes"], got["edges"]]).toEqual([[{ id: "a" }], [{ from: "a", to: "g" }]])
  })

  it("make the part a reference names, in the first of its collections that has none", () => {
    const linked = form([
      toy.add("notes", Grammar.line`note ${id}`),
      toy.add("edges", Grammar.line`${Grammar.ref("from", ID, "nodes", "notes")} -- ${Grammar.ref("to", ID)}`)
    ])
    const got = model(linked, "note n\nn -- x\nm -- n")
    expect([got["nodes"], got["notes"]]).toEqual([[{ id: "m" }], [{ id: "n" }]])
  })
})

describe("the model read", () => {
  it("has the collections its Schema requires even when empty, and no other empty one", () => {
    expect(model(plain, "")).toStrictEqual({ nodes: [], edges: [] })
  })

  it("has each part's place, in the model's order", () => {
    const got = read(plain, "group g\n  node in\nend\nnode out\nout --> in")
    expect(Array.map(got.spans.get("nodes") ?? [], (s) => [s.line, s.column])).toEqual([[5, 1], [3, 3]])
    expect(Array.map(got.spans.get("edges") ?? [], (s) => s.line)).toEqual([6])
    expect(got.spans.get("notes")).toEqual([])
  })

  it("is given what the front of the text said", () => {
    const fronted = form([{
      line: Grammar.line`front`,
      read: (_, cx) => void (cx.model["title"] = cx.front["title"])
    }])
    expect(Grammar.read(Toy, fronted)("front", { title: "F" }).model["title"]).toBe("F")
  })
})

/** A form of one line, `x`, that does `run`. */
const does = (run: Grammar.Statement["read"]) => form([node, { line: Grammar.line`x`, read: run }])

describe("what a statement is given", () => {
  it("is where the line starts and the part it stands in", () => {
    const seen: Array<unknown> = []
    const spy = form([group, {
      line: Grammar.line`x`,
      read: (_, cx) => void seen.push(cx.column(), cx.inside()?.["id"])
    }])
    model(spy, "  x\ngroup g\n    x\nend")
    expect(seen).toEqual([3, undefined, 5, "g"])
  })

  it("is a run of what waits until every line is read, placed where it was asked for", () => {
    const late = does((_, cx) => cx.later(() => cx.fail(`${cx.parts("nodes").length} nodes`)))
    expect(said(late, "  x\nnode a\nnode b")).toEqual([["line 2: 2 nodes", 2, 3, 4]])
  })

  it("is a run of each statement's last word once the parts are in order", () => {
    const after = form([node, { line: Grammar.line`x`, read: () => {}, done: (cx) => cx.fail("done") }])
    expect(Array.map(read(after, "node a").problems, (p) => p.message)).toEqual(["line 2: done"])
  })

  it("puts what is wrong with a text of no lines at its start", () => {
    const some = form([{ line: id, read: () => {}, done: (cx) => cx.fail("none") }])
    expect(Grammar.read(Toy, some)("").problems[0]?.span).toEqual({ line: 1, column: 1, endLine: 1, endColumn: 1 })
  })

  it("places a problem of a part at the line that made it, and keeps a place it has", () => {
    const span = { line: 9, column: 9, endLine: 9, endColumn: 9 }
    const told = does((_, cx) => {
      cx.report(Problem.make("syntax", "", "of a"), cx.find("nodes", "a"))
      cx.report(Problem.make("syntax", "", "placed", { span }), cx.find("nodes", "a"))
      cx.report(Problem.make("syntax", "", "here"))
    })
    expect(Array.map(read(told, "node a\nx").problems, (p) => p.span?.line)).toEqual([2, 9, 3])
  })

  it("counts the lines that failed", () => {
    const counted = does((_, cx) => {
      cx.fail("one")
      cx.report(Problem.make("syntax", "", `${cx.failed()} failed`))
    })
    expect(Array.map(read(counted, "x").problems, (p) => p.message)).toEqual(["line 2: one", "1 failed"])
  })

  it("finds an edge without an id by its ends, and no part once dropped", () => {
    const seen: Array<unknown> = []
    const spy = does((_, cx) => {
      seen.push(cx.find("edges", "a->b")?.["from"])
      cx.drop("nodes", (p) => p["id"] === "a")
      seen.push(cx.find("nodes", "a"), Array.map(cx.parts("nodes"), Grammar.idOf))
      cx.add("nodes", { id: "a", label: "new" })
      seen.push(cx.find("nodes", "a")?.["label"])
    })
    model({ ...spy, statements: [edge, ...spy.statements] }, "node a\nnode b\na --> b\nx")
    expect(seen).toEqual(["a", undefined, ["b"], "new"])
  })

  it("leaves a line to the statements after it when it answers false", () => {
    const first: Grammar.Statement = { line: Grammar.line`node ${label}`, read: () => false }
    expect(model(form([first, node]), "node a")["nodes"]).toEqual([{ id: "a" }])
  })
})
