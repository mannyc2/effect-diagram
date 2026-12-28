/** `Grammar.write`: the order of the lines, the groups round them, and what a model without groups' parts keeps. */
import * as Problem from "@effect-diagram/doc/Problem"
import * as Grammar from "@effect-diagram/grammar/Grammar"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import { both, edge, form, group, id, label, model, node, said, Toy, toy, write } from "./fixtures.ts"

const plain = form([node, edge, group])

describe("the lines of a model", () => {
  it("are its header alone when it is empty", () => {
    expect(write(plain, {})).toBe("toy")
  })

  it("follow the form's statements, a group's lines inside it", () => {
    const text = "  node top\n  top --> one\n  group a\n    node one\n    group b\n      node two\n    end\n  end"
    both(plain, text)
  })

  it("are written under the header the form writes", () => {
    const titled = form([node], {
      header: Grammar.line`toy${Grammar.opt` ${Grammar.text("title", { re: ".*", read: (s) => s, write: (s) => s })}`}`
    })
    expect(write(titled, { title: "T", nodes: [] })).toBe("toy T")
  })

  it("end in no spaces", () => {
    const trailing = form([toy.add("nodes", Grammar.line`node ${id} ${label}`)])
    expect(write(trailing, { nodes: [{ id: "a", label: "" }] })).toBe("toy\n  node a")
  })

  it("hold what no group of the model does at the top", () => {
    const got = write(plain, { nodes: [{ id: "a", group: "gone" }, { id: "b", group: "g" }], groups: [{ id: "g" }] })
    expect(got).toBe("toy\n  node a\n  group g\n    node b\n  end")
  })

  it("hold every part where no line of the form opens a group", () => {
    const flat = form([node, toy.add("groups", Grammar.line`group ${id}`)])
    expect(write(flat, { nodes: [{ id: "a", group: "g" }], groups: [{ id: "g" }] })).toBe("toy\n  node a\n  group g")
  })

  it("keep the order of the statements round a tree, which is no section", () => {
    const tree = form([toy.group("groups", Grammar.line`g ${id}`, { tree: true }), node])
    expect(write(tree, { nodes: [{ id: "a" }], groups: [{ id: "x" }] })).toBe("toy\n  g x\n  node a")
  })

  it("give a group with no id none of the parts", () => {
    const byLabel = form([node, toy.group("groups", Grammar.line`group ${label}`, { close: "end" })])
    expect(write(byLabel, { nodes: [{ id: "a" }], groups: [{ label: "G" }] })).toBe(
      "toy\n  node a\n  group G\n  end"
    )
  })

  it("write what no section holds before the first of the sections", () => {
    const sections = form([toy.group("groups", Grammar.line`section ${id}`), node])
    both(sections, "  node a\n  section s\n    node b\n  section t\n    node c")
  })

  it("write a tree as deep as it is", () => {
    const tree = form([toy.group("groups", id, { tree: true })])
    both(tree, "  a\n    b\n      c\n    d\n  e")
  })

  it("leave out a part no line can say, with all it holds", () => {
    const only = form([toy.add("nodes", Grammar.line`node ${id}${label}`)])
    expect(write(only, { nodes: [{ id: "a" }, { id: "b", label: "B" }] })).toBe("toy\n  node bB")
  })

  it("pass on what a line says it can not keep", () => {
    const heard: Array<string> = []
    const warns = form([{
      ...node,
      write: (out) => out.report(Problem.make("syntax", "", "only this reader takes it"))
    }])
    Grammar.write(Toy, warns)({}, (p) => heard.push(p.message))
    expect(heard).toEqual(["only this reader takes it"])
  })

  it("tell a statement which parts are written so far", () => {
    const counted = form([node, {
      line: Grammar.line`count`,
      read: () => {},
      write: (out, within) => {
        if (within === undefined) out.line(`${out.parts("nodes").length} of ${out.parts("edges").length}`)
      }
    }])
    expect(write(counted, { nodes: [{ id: "a" }, { id: "b" }] })).toBe("toy\n  node a\n  node b\n  2 of 0")
  })
})

describe("parts that keep the order they are read in", () => {
  const mixed = form([
    toy.add("nodes", Grammar.line`node ${id}`, { asRead: true }),
    toy.group("groups", Grammar.line`group ${id}`, { close: "end", asRead: true })
  ])

  it("have each group written where its first part comes", () => {
    const text = "  node a\n  group g\n    node b\n    group h\n      node c\n    end\n    node d\n  end\n  node e"
    expect(Array.map(Grammar.partsOf(both(mixed, text), "nodes"), Grammar.idOf)).toEqual(["a", "b", "c", "d", "e"])
  })

  it("count a group's first part among those of the groups in it", () => {
    both(mixed, "  group g\n    group h\n      node a\n    end\n  end\n  node b")
  })

  it("keep a group with no part where the lines ahead of it end", () => {
    expect(write(mixed, { nodes: [{ id: "a" }], groups: [{ id: "g" }] })).toBe(
      "toy\n  group g\n  end\n  node a"
    )
  })
})

describe("parts a line mentions", () => {
  const mentioned = form([
    toy.add("nodes", Grammar.line`node ${id}`, { mention: (p) => `see ${Grammar.idOf(p)}` }),
    toy.part("nodes", Grammar.line`see ${id}`),
    group
  ])

  it("are written first, in their order, and only named in their groups", () => {
    const fields = { nodes: [{ id: "b", group: "g" }, { id: "a" }], groups: [{ id: "g" }] }
    expect(write(mentioned, fields)).toBe("toy\n  node b\n  node a\n  group g\n    see b\n  end")
  })

  it("keep the order they were read in", () => {
    expect(model(mentioned, "node b\nnode a\ngroup g\nsee b\nend")["nodes"]).toEqual([
      { id: "b", group: "g" },
      { id: "a" }
    ])
  })
})

describe("a model read in another order than it is written", () => {
  it("is put in the order of its lines: what no group holds, then by group", () => {
    const got = model(plain, "group g\nnode a\nend\ngroup h\nnode b\nend\nnode c")
    expect(Array.map(Grammar.partsOf(got, "nodes"), Grammar.idOf)).toEqual(["c", "a", "b"])
    expect(write(plain, got)).toBe("toy\n  node c\n  group g\n    node a\n  end\n  group h\n    node b\n  end")
  })

  it("keeps each group that has no id once", () => {
    const byLabel = form([toy.group("groups", Grammar.line`group ${label}`, { close: "end" })])
    expect(model(byLabel, "group A\nend\ngroup B\nend")["groups"]).toEqual([{ label: "A" }, { label: "B" }])
  })

  it("keeps every part where a group of one is not there", () => {
    const named = form([
      toy.add(
        "nodes",
        Grammar.line`node ${id}${Grammar.opt` in ${
          Grammar.ref("group", { re: "\\w+", read: (s) => ({ id: s }), write: (s) => s })
        }`}`
      ),
      group
    ])
    const got = model(named, "node a in gone\ngroup g\nnode b\nend\nnode c")
    expect(got["nodes"]).toEqual([{ id: "a", group: "gone" }, { id: "b", group: "g" }, { id: "c" }])
    expect(said(named, "node a in gone")).toEqual([])
  })
})
