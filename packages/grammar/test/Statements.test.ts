/** The kinds of line: a new part, a part by id, lines inside a part, one more line, the model's own, and chains. */
import * as Grammar from "@effect-diagram/grammar/Grammar"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as String from "effect/String"
import { both, edge, form, group, ID, id, label, model, node, read, REST, said, toy, WORD, write } from "./fixtures.ts"

const titled = Grammar.line`${id}${Grammar.opt` : ${label}`}`

describe("add and part", () => {
  it("make a new part each time, or take a part by its id", () => {
    expect(model(form([toy.add("nodes", titled)]), "a : A\na")["nodes"]).toEqual([{ id: "a", label: "A" }, { id: "a" }])
    expect(model(form([toy.part("nodes", titled)]), "a : A\na : B\na")["nodes"]).toEqual([{ id: "a", label: "B" }])
  })

  it("give a part without an id one of its own, past those there are", () => {
    const named = form([
      node,
      toy.add("nodes", Grammar.line`auto ${label}`, { id: (_, n) => `n${n}` }),
      toy.add("edges", Grammar.line`join ${Grammar.text("from", WORD)} ${Grammar.text("to", WORD)}`)
    ])
    // The second line's part is the second of its collection, so it asks for `n1`, which is taken.
    const nodes = model(named, "node n1\nauto x\nauto y\njoin a b")["nodes"]
    expect(nodes).toEqual([{ id: "n1" }, { id: "n1_2", label: "x" }, { id: "n2", label: "y" }])
  })

  it("number such an id with the separator the line gives", () => {
    const named = form([
      toy.add("nodes", Grammar.line`node ${label}`, { id: ({ label }) => Grammar.str(label), sep: "-" })
    ])
    const ids = Array.map(Grammar.partsOf(model(named, "node a\nnode a\nnode a"), "nodes"), Grammar.idOf)
    expect(ids).toEqual(["a", "a-2", "a-3"])
  })

  it("keep the id a line reads", () => {
    const named = form([toy.add("nodes", titled, { id: () => "made" })])
    expect(model(named, "a")["nodes"]).toEqual([{ id: "a" }])
  })

  it("make no part of a line with a wrong word", () => {
    const sized = form([toy.add("nodes", Grammar.line`${id} ${Grammar.num("size", "a size")}`)])
    expect(read(sized, "a big").model["nodes"]).toEqual([])
    expect(said(sized, "a big")).toEqual([["line 2: a size is a number: big", 2, 1, 6]])
  })

  it("say what the line says of one outside any group", () => {
    const inGroup = form([
      group,
      toy.add("nodes", Grammar.line`else ${id}`, { outside: ([name]) => `else ${name ?? ""} is outside its group` })
    ])
    expect(said(inGroup, "  else x")).toEqual([["line 2: else x is outside its group", 2, 3, 9]])
    expect(read(inGroup, "else x").model["nodes"]).toEqual([])
    expect(model(inGroup, "group g\nelse x\nend")["nodes"]).toEqual([{ id: "x", group: "g" }])
  })

  it("write a line that divides its group as deep as the group's own", () => {
    const divided = form([group, toy.add("nodes", Grammar.line`else ${id}`, { divides: true })])
    expect(both(divided, "  group a\n  else x\n  end")["nodes"]).toEqual([{ id: "x", group: "a" }])
  })
})

describe("the lines in a part's own block", () => {
  const fields = [
    Grammar.own(Grammar.line`label: ${label}`),
    Grammar.each("tags", Grammar.line`tag ${Grammar.text("", REST)}`)
  ]
  const boxed = form([toy.part("nodes", Grammar.line`node ${id}`, { open: "{", close: "}", body: fields })])

  it("give fields and items of the part, and are written back inside it", () => {
    const text = "  node a\n  node b {\n    label: B\n    tag x\n    tag y\n  }\n  node c"
    expect(both(boxed, text)["nodes"]).toEqual([{ id: "a" }, { id: "b", label: "B", tags: ["x", "y"] }, { id: "c" }])
  })

  it("are the only lines such a block reads", () => {
    expect(said(boxed, "node a {\nnode b\n}")).toEqual([["line 3: does not read: node b; expected a toy", 3, 1, 7]])
  })

  it("keep the first of each field, or the last when asked", () => {
    const twice = "node a {\nlabel: x\nlabel: y\n}"
    expect(model(boxed, twice)["nodes"]).toEqual([{ id: "a", label: "x" }])
    const last = form([toy.part("nodes", Grammar.line`node ${id}`, {
      open: "{",
      close: "}",
      body: [Grammar.own(Grammar.line`label: ${label}`, true)]
    })])
    expect(model(last, twice)["nodes"]).toEqual([{ id: "a", label: "y" }])
  })

  it("may hold any number of items each, passing over what is none", () => {
    const many = form([toy.part("nodes", Grammar.line`node ${id}`, {
      open: "{",
      close: "}",
      body: [Grammar.each("tags", Grammar.line`#${Grammar.text("", WORD)}`, true)]
    })])
    expect(model(many, "node a {\n#x #y said \"#no\" `#not` #z\n}")["nodes"]).toEqual([
      { id: "a", tags: ["x", "y", "z"] }
    ])
    expect(said(many, "node a {\nnothing\n}")).toHaveLength(1)
  })

  it("write an item of several fields as its line, and nothing for a field that is no list", () => {
    const piece = Grammar.line`${Grammar.text("from", WORD)} - ${Grammar.text("to", WORD)}`
    const items = form([toy.part("nodes", Grammar.line`node ${id}`, {
      open: "{",
      close: "}",
      body: [Grammar.each("links", piece)]
    })])
    expect(write(items, { nodes: [{ id: "a", links: [{ from: "x", to: "y" }] }, { id: "b", links: "x" }] })).toBe(
      "toy\n  node a {\n    x - y\n  }\n  node b"
    )
  })

  it("leave the block written when empty where a part always has one", () => {
    const always = form([
      toy.part("nodes", Grammar.line`node ${id}`, { open: "{", close: "}", always: true, body: fields })
    ])
    expect(both(always, "  node a {\n  }")["nodes"]).toEqual([{ id: "a" }])
    expect(said(always, "node a")).toEqual([["line 2: does not read: node a; expected a toy", 2, 1, 7]])
  })

  it("are not opened by a part that has no block of its own", () => {
    const leaves = form([
      toy.group("groups", id, { tree: true, leaf: (p) => p["id"] === "leaf" })
    ])
    expect(model(leaves, "root\n  leaf\n    deeper")["groups"]).toEqual([
      { id: "root" },
      { id: "leaf", parent: "root" },
      { id: "deeper", parent: "root" }
    ])
  })
})

describe("on, own, unread and unwritten", () => {
  const more = form([
    node,
    toy.on("nodes", Grammar.line`${id} = ${label}`),
    toy.own(Grammar.line`title ${Grammar.text("title", REST)}`),
    group
  ])

  it("read one more line into the part it names, which it may make", () => {
    expect(model(more, "node a\na = A\nb = B")["nodes"]).toEqual([{ id: "a", label: "A" }, { id: "b", label: "B" }])
  })

  it("write it for each part that has something to say, once, outside the groups", () => {
    const text = write(more, { title: "T", nodes: [{ id: "a", label: "A", group: "g" }], groups: [{ id: "g" }] })
    expect(text).toBe("toy\n  a = A\n  title T\n  group g\n    node a\n  end")
  })

  it("write nothing of a model's field it has not", () => {
    expect(write(more, { nodes: [{ id: "a" }] })).toBe("toy\n  node a")
  })

  it("read a line that another writes, and write one that another reads", () => {
    const quiet = Grammar.unwritten(node)
    const loud = Grammar.unread(toy.add("nodes", Grammar.line`knot ${id}`))
    const split = form([quiet, loud])
    expect(write(split, model(split, "node a"))).toBe("toy\n  knot a")
    expect(said(split, "knot a")).toEqual([["line 2: does not read: knot a; expected a toy", 2, 1, 7]])
  })

  it("write a part by the first of its collection's lines that can", () => {
    const kinds = form([
      toy.add("nodes", Grammar.line`big${Grammar.is({ size: 9 })} ${id}`),
      node
    ])
    expect(both(kinds, "  node a\n  big b")["nodes"]).toEqual([{ id: "a" }, { id: "b", size: 9 }])
  })
})

describe("chain", () => {
  const arrow = Grammar.line`${Grammar.opt`${Grammar.text("id", WORD)}@`}-->${Grammar.opt`|${
    Grammar.text("label", { ...REST, re: "[^|]*" })
  }|`}`
  const chains = form([toy.chain("edges", { nodes: "nodes", node: id, ends: ["from", "to"], link: arrow })])
  const ends = (body: string) =>
    Array.map(Grammar.partsOf(model(chains, body), "edges"), (e) => `${Grammar.str(e["from"])}${Grammar.str(e["to"])}`)

  it("links each part before a link to each after it", () => {
    expect(ends("a & b --> c & d --> e")).toEqual(["ac", "ad", "bc", "bd", "ce", "de"])
  })

  it("makes each node it names, once", () => {
    expect(model(chains, "a --> b\nb --> a")["nodes"]).toEqual([{ id: "a" }, { id: "b" }])
  })

  it("takes a part alone for a node", () => {
    expect(model(chains, "a")).toEqual({ nodes: [{ id: "a" }], edges: [] })
  })

  it("starts again after a ;, with no link across it", () => {
    expect(ends("a --> b; c --> d")).toEqual(["ab", "cd"])
  })

  it("ends at a ; in a form that reads its lines whole", () => {
    const whole = { ...chains, whole: /-->/ }
    expect(Array.map(Grammar.partsOf(model(whole, "a --> b;"), "edges"), Grammar.idOf)).toHaveLength(1)
  })

  it("gives the link's own id to its first edge alone", () => {
    const edges = model(chains, "a & b e1@-->|go| c")["edges"]
    expect(edges).toEqual([
      { id: "e1", from: "a", to: "c", label: "go" },
      { from: "b", to: "c", label: "go" }
    ])
  })

  const bad: ReadonlyArray<readonly [string, string, string]> = [
    ["a link with no part after it", "a -->", "line 2: expected a name, found \"\""],
    ["two parts with no link", "a b", "line 2: expected a link, found \"b\""],
    ["a part that is no name", "a --> ?", "line 2: expected a name, found \"?\""]
  ]
  for (const [name, text, message] of bad) {
    it(`says what it expected for ${name}`, () => {
      expect(Array.map(read(chains, text).problems, (p) => p.message)).toEqual([message])
    })
  }

  it("quotes no more than 80 characters of what it found", () => {
    const [problem] = read(chains, `a ${String.repeat("b", 100)}`).problems
    expect(problem?.message).toBe(`line 2: expected a link, found "${String.repeat("b", 80)}"`)
  })

  it("writes each edge as its own line, after the lines read before it", () => {
    const nodes = form([toy.chain("edges", { nodes: "nodes", node: id, ends: ["from", "to"], link: arrow }), node])
    const fields = model(nodes, "a & b -->|go| c")
    expect(write(nodes, fields)).toBe("toy\n  a -->|go| c\n  b -->|go| c\n  node a\n  node b\n  node c")
  })

  it("is read after the other lines, which may look like it", () => {
    const mixed = form([
      toy.chain("edges", { nodes: "nodes", node: id, ends: ["from", "to"], link: arrow }),
      node,
      edge
    ])
    expect(model(mixed, "node a")["nodes"]).toEqual([{ id: "a" }])
  })
})

describe("partsOf and brief", () => {
  it("give a collection's records, and none for what is no list", () => {
    expect(Grammar.partsOf({ nodes: [{ id: "a" }, 1, null] }, "nodes")).toEqual([{ id: "a" }])
    expect(Grammar.partsOf({ nodes: "a" }, "nodes")).toEqual([])
    expect(Grammar.partsOf({}, "nodes")).toEqual([])
  })

  it("give a text's first line, cut at 80 characters", () => {
    expect(Grammar.brief("ab\ncd")).toBe("ab")
    expect(Grammar.brief(String.repeat("x", 81))).toBe(String.repeat("x", 80))
  })

  it("leave the id's own words alone", () => {
    expect(ID.write("a")).toBe("a")
  })
})
