/**
 * What `kit/Mermaid` gives a type's form: CSS as look rules and back, the lines all types share (titles, directions,
 * classes), how a text is cut into lines, and what front matter carries. Each line is read and written on `parts.ts`'s
 * small type, by a form of the statements the test is about.
 */
import * as K from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Grammar from "@effect-diagram/grammar/Grammar"
import type * as Look from "@effect-diagram/scene/Look"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Result from "effect/Result"
import * as String from "effect/String"
import { type Model, NAME, Parts, styled } from "./parts.ts"

const parts = Grammar.of(Parts)
const node = parts.part("nodes", Grammar.line`node ${Grammar.name(NAME)}`)
const group = parts.group("groups", Grammar.line`group ${Grammar.name(NAME)}`, { close: "end" })

/** A form of these statements, read and written: a model or messages, and the lines under the first word. */
const formOf = (statements: ReadonlyArray<Grammar.Statement>, more: Partial<K.Form> = {}) => {
  const codec = Mermaid.make(Parts, { keyword: "parts", expects: "a part", lines: K.lines, statements, ...more })
  const messages = (ps: ReadonlyArray<Problem.Problem>) => Array.map(ps, (p) => p.message)
  return {
    read: (...lines: ReadonlyArray<string>): readonly [unknown, ...ReadonlyArray<string>] =>
      Result.match(codec.parseBody(Array.join(lines, "\n")), {
        onSuccess: ({ model, problems }) => [model, ...messages(problems)] as const,
        onFailure: ({ problems }) => [undefined, ...messages(problems)] as const
      }),
    write: (model: Model) => codec.printBody(model).text
  }
}

describe("CSS as a look style", () => {
  it.each([
    ["each property", "fill:#f9f, stroke: red,stroke-width:4.5px,color :blue,opacity:.5", {
      fill: "#f9f",
      stroke: "red",
      strokeWidth: 4.5,
      color: "blue",
      opacity: 0.5
    }],
    ["a comma in brackets as no end", "fill:rgb(1, 2,3),stroke:red", { fill: "rgb(1, 2,3)", stroke: "red" }],
    ["dashes with spaces, or with an escaped comma", "stroke-dasharray: 5 3", { dash: [5, 3] }],
    ["an escaped comma", "stroke-dasharray:6\\,2,fill:red", { dash: [6, 2], fill: "red" }],
    ["bold", "font-weight:bold", { weight: 700 }],
    ["a weight of 550 as bold", "font-weight:550", { weight: 700 }],
    ["a weight under it as plain", "font-weight:549", { weight: 400 }],
    ["a weight in words as plain", "font-weight:normal", { weight: 400 }],
    ["the later of two", "fill:red,fill:blue", { fill: "blue" }],
    ["nothing", " , ", {}]
  ])("reads %s", (_, css, style) => {
    const said: Array<Problem.Problem> = []
    expect(K.styleOf(css, { report: (p) => void said.push(p) })).toEqual(style)
    expect(said).toEqual([])
  })

  it("says in one problem what it does not keep: no name, a name it has not, a number that is none", () => {
    const said: Array<Problem.Problem> = []
    expect(K.styleOf("bold,fill:red, rx:4,stroke-width:thick", { report: (p) => void said.push(p) })).toEqual({
      fill: "red"
    })
    expect(said).toMatchObject([{
      code: "lossy",
      message: "the style \"bold\", \"rx:4\", \"stroke-width:thick\" is not kept"
    }])
  })

  it.each<readonly [string, Look.Style, string | undefined]>([
    [
      "each field, in its unit",
      { fill: "red", strokeWidth: 2, dash: [4, 1], weight: 700, opacity: 0.3 },
      "fill:red,stroke-width:2px,stroke-dasharray:4 1,font-weight:700,opacity:0.3"
    ],
    ["none of a width that is a token", { fill: "red", strokeWidth: "emphasis" }, undefined],
    ["none of a field CSS has not", { fill: "red", hidden: true }, undefined],
    ["none of nothing", {}, undefined]
  ])("writes %s", (_, style, css) => {
    expect(K.cssOf(style)).toBe(css)
  })
})

describe("a look rule as a line", () => {
  const model: Model = { nodes: [{ id: "a" }, { id: "7" }, { id: "g" }], groups: [{ id: "g" }, { id: "k" }] }
  const red = { fill: "red" }
  it.each<readonly [string, Look.Rule["when"], string | undefined]>([
    ["a class", { class: "hot-1" }, "classDef hot-1 fill:red"],
    ["the first collection", { collection: "nodes" }, "classDef default fill:red"],
    ["a node", { ids: ["nodes/a"] }, "style a fill:red"],
    ["a group", { ids: ["groups/k"] }, "style k fill:red"],
    ["none: a class with a space", { class: "a b" }, undefined],
    ["none: a class called default, which is every node's", { class: "default" }, undefined],
    ["none: another collection", { collection: "groups" }, undefined],
    ["none: a group with a node's name, which the line would mean", { ids: ["groups/g"] }, undefined],
    ["none: a part that is not there", { ids: ["nodes/z"] }, undefined],
    ["none: a name in quotes", { ids: ["nodes/7"] }, undefined],
    ["none: two parts", { ids: ["nodes/a", "groups/k"] }, undefined],
    ["none: a class and a role", { class: "hot", role: "node" }, undefined],
    ["none: a role", { role: "edge" }, undefined]
  ])("is %s", (_, when, line) => {
    expect(K.ruleLine(model, styled)({ when, set: red })).toBe(line)
  })

  it("is the type's own where it has one, and no other where those are all there are", () => {
    const more = (r: Look.Rule) => (r.when.role === "edge" ? "linkStyle default" : undefined)
    const said = (only: boolean, when: Look.Rule["when"]) =>
      K.ruleLine(model, { ...styled, more, only })({ when, set: red })
    expect([said(false, { role: "edge" }), said(false, { class: "x" })]).toEqual([
      "linkStyle default",
      "classDef x fill:red"
    ])
    expect([said(true, { role: "edge" }), said(true, { class: "x" })]).toEqual(["linkStyle default", undefined])
  })

  it("is taken from the end of the look: what stands before a rule no line can say stays with it", () => {
    const rule = (name: string): Look.Rule => ({ when: { class: name }, set: red })
    const line = (r: Look.Rule) => (/^no/.test(r.when.class ?? "") ? undefined : r.when.class)
    const split = (...names: ReadonlyArray<string>) => K.carry({ name: "n", rules: Array.map(names, rule) }, line)
    expect(split("a", "no", "b", "c")).toEqual({
      lines: ["b", "c"],
      look: { name: "n", rules: [rule("a"), rule("no")] }
    })
    expect(split("a", "b")).toEqual({ lines: ["a", "b"], look: { name: "n" } })
    expect(split("no")).toEqual({ lines: [], look: { name: "n", rules: [rule("no")] } })
    expect(K.carry({ rules: [rule("a")] }, line)).toEqual({ lines: ["a"], look: undefined })
    expect(K.carry(undefined, line)).toEqual({ lines: [], look: undefined })
  })
})

describe("class and style lines", () => {
  const { read, write } = formOf([K.styles(styled), group, node], { styled })
  const names = ["node a", "node b", "group g", "end"]
  const plain = { nodes: [{ id: "a" }, { id: "b" }], groups: [{ id: "g" }] }

  it("give the parts they name a class, before or after those are made, each once", () => {
    expect(read("parts", "class a , g hot", ...names, "class a big,hot")).toEqual([{
      nodes: [{ id: "a", class: "hot big" }, { id: "b" }],
      groups: [{ id: "g", class: "hot" }]
    }])
  })

  it("are look rules, in the lines' order: a class's, the first collection's, a part's", () => {
    expect(read("parts", "style g fill:blue", "classDef x,y color:red", "classDef default opacity:0.5", ...names))
      .toEqual([{
        ...plain,
        look: {
          rules: [
            { when: { ids: ["groups/g"] }, set: { fill: "blue" } },
            { when: { class: "x" }, set: { color: "red" } },
            { when: { class: "y" }, set: { color: "red" } },
            { when: { collection: "nodes" }, set: { opacity: 0.5 } }
          ]
        }
      }])
  })

  it("that name no part are left out, and say so", () => {
    expect(read("parts", ...names, "class z hot", "style q,b fill:red")).toEqual([
      { ...plain, look: { rules: [{ when: { ids: ["nodes/b"] }, set: { fill: "red" } }] } },
      "the class of z names no part",
      "the style of q names no part"
    ])
  })

  it("are written with the classes first, and a rule no line can say in front matter", () => {
    const rules = [{ when: { role: "edge" as const }, set: { fill: "red" } }, {
      when: { class: "x" },
      set: { fill: "blue" }
    }]
    const model: Model = {
      nodes: [{ id: "a", class: "x y" }, { id: "7", class: "x" }],
      groups: [{ id: "g", class: "z (odd)" }],
      look: { rules }
    }
    expect(write(model)).toBe(
      "---\nlook:\n  rules:\n    - when:\n        role: edge\n      set:\n        fill: red\n---\n" +
        "parts\n  class a x,y\n  class g z\n  classDef x fill:blue\n  group g\n  end\n  node a\n  node \"7\"\n"
    )
  })

  it("have the type's own word, quotes round the names, and one class a line, where it asks for them", () => {
    const model: Model = { nodes: [{ id: "a", class: "x y" }] }
    const lines = (more: Partial<K.Styled>) => formOf([K.styles({ ...styled, ...more })]).write(model)
    expect(lines({ word: "cssClass", quoted: true })).toBe("parts\n  cssClass \"a\" x\n  cssClass \"a\" y\n")
    expect(lines({ apart: true })).toBe("parts\n  class a x\n  class a y\n")
    expect(lines({ quoted: true, apart: false })).toBe("parts\n  class \"a\" x,y\n")
    expect(lines({ only: true })).toBe("parts\n")
    const quoted = formOf([K.styles({ ...styled, word: "cssClass", quoted: true }), node])
    expect(quoted.read("parts", "node a", "node b", "cssClass \"a,b\" x")).toEqual([
      { nodes: [{ id: "a", class: "x" }, { id: "b", class: "x" }] }
    ])
  })
})

describe("a title and a description", () => {
  const { read } = formOf([K.meta("line")])
  it.each<readonly [string, ReadonlyArray<string>, object]>([
    ["title", ["title One"], { title: "One" }],
    ["title with a colon", ["title : One"], { title: "One" }],
    ["title with a colon close to it", ["title:One"], { title: "One" }],
    ["title with a colon that is its text's", ["title :-) One"], { title: ":-) One" }],
    ["title with nothing after it", ["title"], {}],
    ["accTitle", ["accTitle: One"], { title: "One" }],
    ["title over an accTitle before it", ["accTitle: One", "title Two"], { title: "Two" }],
    ["the later title", ["title One", "title Two"], { title: "Two" }],
    ["accDescr on its line", ["accDescr : Said: so"], { description: "Said: so" }],
    ["accDescr in braces", ["accDescr {", "  One", "    two", "}"], { description: "One\ntwo" }]
  ])("are read from %s", (_, lines, model) => {
    expect(read("parts", ...lines)).toEqual([model])
  })

  it("keep the title where an accTitle comes after it, and say so", () => {
    expect(read("parts", "title One", "accTitle: Two")).toEqual([
      { title: "One" },
      "accTitle is kept only when there is no title"
    ])
  })

  const both = { title: "One", description: "Two" }
  it.each<readonly [string, Parameters<typeof K.meta>, Partial<K.Form>, Model, string]>([
    ["as lines", ["line"], { titled: true }, both, "parts\n  title One\n  accDescr: Two\n"],
    [
      "the title alone, and the rest in front matter",
      ["only"],
      { titled: true, plain: true },
      both,
      "---\ndescription: Two\n---\nparts\n  title One\n"
    ],
    ["the title in front matter", ["front"], {}, both, "---\ntitle: One\n---\nparts\n  accDescr: Two\n"],
    [
      "neither for a type with no such lines",
      [],
      { plain: true },
      { description: "Two" },
      "---\ndescription: Two\n---\nparts\n  accDescr: Two\n"
    ],
    [
      "in front matter with a # in it",
      ["line"],
      { titled: true },
      { title: "No #1" },
      "---\ntitle: \"No #1\"\n---\nparts\n"
    ],
    ["as a line with a colon of its own", ["line"], { titled: true }, { title: ":-) One" }, "parts\n  title :-) One\n"],
    [
      "in front matter where a line would take its colon",
      ["line"],
      { titled: true },
      { title: ": One" },
      "---\ntitle: \": One\"\n---\nparts\n"
    ]
  ])("are written %s", (_, given, more, model, text) => {
    expect(formOf([K.meta(...given)], more).write(model)).toBe(text)
  })

  it("are changed by what the type gives, on a line and in braces", () => {
    const loud = formOf([K.meta("line", (s) => `<${s}>`)])
    expect(loud.read("parts", "title One", "accDescr {two}")).toEqual([{ title: "<One>", description: "<two>" }])
  })
})

describe("a direction", () => {
  it("is the layout's, and in a group that group's, as a rule after those there were", () => {
    const { read, write } = formOf([K.direction("groups"), group, node], { directed: true })
    const model: Model = {
      layout: {
        direction: "RL",
        rules: [{ _tag: "Group", group: "g", direction: "BT" }, { _tag: "Group", group: "k", direction: "TB" }]
      },
      groups: [{ id: "g" }, { id: "k", parent: "g" }]
    }
    expect(read("parts", "direction RL", "group g", "direction BT", "group k", "direction TD", "end", "end")).toEqual([
      model
    ])
    expect(write(model)).toBe(
      "parts\n  direction RL\n  group g\n    direction BT\n    group k\n      direction TB\n    end\n  end\n"
    )
  })

  it("is the last a group was given, where rules give it two", () => {
    const { write } = formOf([K.direction("groups"), group], { directed: true })
    const rules = Array.map(["LR", "BT"] as const, (direction) => ({ _tag: "Group", group: "g", direction }) as const)
    expect(write({ groups: [{ id: "g" }], layout: { rules } })).toBe("parts\n  group g\n    direction BT\n  end\n")
  })

  it.each(
    [
      ["TD", "TB"],
      ["TB", "TB"],
      ["BT", "BT"],
      ["LR", "LR"],
      ["RL", "RL"],
      ["v", "TB"],
      ["^", "BT"],
      [">", "LR"],
      ["<", "RL"]
    ] as const
  )("%s after the first word is %s, whichever of its words that is", (said, direction) => {
    const { read, write } = formOf([K.direction(undefined, true)], {
      header: K.heading("parts", "flow"),
      directed: true
    })
    expect(read(`flow ${said}`)).toEqual([{ layout: { direction } }])
    expect(write({ layout: { direction } })).toBe(`parts ${direction}\n`)
  })

  it("is none after the first word alone; a word that is none is an error", () => {
    const { read, write } = formOf([], { header: K.heading("parts") })
    expect(read("parts")).toEqual([{}])
    expect(read("parts up")).toEqual([undefined, "line 1: up is not a direction (TB, TD, BT, LR or RL)"])
    expect(write({})).toBe("parts\n")
  })
})

describe("the pieces of a line", () => {
  it("words are the part's own field, its id made of them and kept apart from an earlier one", () => {
    const { read, write } = formOf([parts.add("nodes", Grammar.line`item ${K.words("label", K.LABEL)}`)])
    const model: Model = { nodes: [{ id: "go" }, { id: "go_2", label: "go" }, { id: "Go_home", label: "Go home!" }] }
    expect(read("parts", "item go", "item \"go\"", "item Go home!")).toEqual([
      { nodes: [{ id: "go" }, { id: "go_2", label: "go" }, { id: "Go_home_", label: "Go home!" }] }
    ])
    expect(write(model)).toBe("parts\n  item \"go\"\n  item \"go\"\n  item \"Go home!\"\n")
  })

  it("a class name is the part's one class, written where Mermaid reads it", () => {
    const { read, write } = formOf([
      parts.part("nodes", Grammar.line`node ${Grammar.name(NAME)}${Grammar.opt`${K.className(/^[a-z]+$/)}`}`)
    ])
    expect(read("parts", "node a:::hot_1", "node b")).toEqual([{ nodes: [{ id: "a", class: "hot_1" }, { id: "b" }] }])
    expect(write({ nodes: [{ id: "a", class: "hot" }, { id: "b", class: "hot_1" }] })).toBe(
      "parts\n  node a:::hot\n  node b\n"
    )
  })

  it("what a line drops, and a line dropped whole, are said to be lost", () => {
    const { read } = formOf([
      parts.part("nodes", Grammar.line`node ${Grammar.name(NAME)}${Grammar.opt` ${K.dropped("the shape")}`}`),
      K.skip("link (\\w+) .*", "the link of ")
    ])
    expect(read("parts", "node a round one", "link b there")).toEqual([
      { nodes: [{ id: "a" }] },
      "the shape: round one",
      "the link of b is not kept"
    ])
  })

  it("a bare text has its breaks as <br>, and what it may not hold as a space", () => {
    const of = K.bare(/[:;]/)
    expect(of.write("a: b\n  c;d")).toBe("a  b<br>c d")
    expect(of.read(" a <br/> b<BR>c ")).toBe("a\nb\nc")
    expect(K.SECTIONED.id({ name: "- Day one: rest -" })).toBe("Day-one-rest")
    expect(K.SECTIONED.id({ name: "?" })).toBe("section")
    expect(K.same("x", "yy")).toEqual([["x", "x"], ["yy", "yy"]])
  })

  it("a list in a field grows, made where there was none", () => {
    const model: Grammar.Fields = { layout: { routes: "straight" }, look: 3 }
    K.push(model, "layout", "rules")
    expect(model).toEqual({ layout: { routes: "straight" }, look: 3 })
    K.push(model, "layout", "rules", 1, 2)
    K.push(model, "layout", "rules", 3)
    K.push(model, "look", "rules", 4)
    expect(model).toEqual({ layout: { routes: "straight", rules: [1, 2, 3] }, look: { rules: [4] } })
  })

  it("a refused name is one of the words, starts with one and a -, or holds what it may not", () => {
    const ok = K.except("end|style")
    const taken = Array.filter(
      ["end", "end-1", "ending", "style.x", "bend", "a--b", "a-b", "a==", ""],
      (n) => ok.test(n)
    )
    expect(taken).toEqual(["ending", "bend", "a-b", ""])
    expect(K.except("x", "@").test("a--b")).toBe(true)
  })
})

describe("a text cut into lines", () => {
  const cut = (lines: ReadonlyArray<Grammar.Line>) => Array.map(lines, (l) => [l.line, l.endLine, l.text])

  it("runs on while a quote or a brace is open, but not in a comment", () => {
    expect(cut(K.lines("a \"b\r\nc\" d\ne {\n{f}\n}\n%% \"g\n\"h {\" i\n\"\\\"\nj\""))).toEqual([
      [1, 2, "a \"b\nc\" d"],
      [3, 5, "e {\n{f}\n}"],
      [6, 6, "%% \"g"],
      [7, 7, "\"h {\" i"],
      [8, 9, "\"\\\"\nj\""]
    ])
  })

  it("runs on for no quote straight after a letter or a digit, which is a mark of the text", () => {
    expect(cut(K.lines("a 5\" b\nc[\"d 5\ne\"]\nf\"\"g\n\"h, \"\"i\"\"\"\nj"))).toEqual([
      [1, 1, "a 5\" b"],
      [2, 3, "c[\"d 5\ne\"]"],
      [4, 4, "f\"\"g"],
      [5, 5, "\"h, \"\"i\"\"\""],
      [6, 6, "j"]
    ])
  })

  it("runs on for nothing in a title or a description on a line, but in a name that is `title`", () => {
    const text = "title a \"b\n accTitle: {\naccDescr : \"c\ntitle { d\ntitle --> e[\"f\ng\"]\ntitle@{ h\n}\ni"
    expect(cut(K.lines(text))).toEqual([
      [1, 1, "title a \"b"],
      [2, 2, " accTitle: {"],
      [3, 3, "accDescr : \"c"],
      [4, 4, "title { d"],
      [5, 6, "title --> e[\"f\ng\"]"],
      [7, 8, "title@{ h\n}"],
      [9, 9, "i"]
    ])
  })

  it("runs on for a title all in quotes and a link's words from a node that is `title`, and for none after `pie`", () => {
    const text = "title \"a\nb\"\ntitle -- \"c\nd\" --> e\npie title f \"g\npie showData title {\nh"
    expect(cut(K.lines(text))).toEqual([
      [1, 2, "title \"a\nb\""],
      [3, 4, "title -- \"c\nd\" --> e"],
      [5, 5, "pie title f \"g"],
      [6, 6, "pie showData title {"],
      [7, 7, "h"]
    ])
  })

  it("ends at a quote with a \\ before it only where it is told that one may end a text", () => {
    const text = "a[\"C:\\\"]\nb[\"c\nd\"]\ne@{ x: \"5\\\" f\" }\ng"
    expect(cut(K.lines(text, true))).toEqual([
      [1, 1, "a[\"C:\\\"]"],
      [2, 3, "b[\"c\nd\"]"],
      [4, 4, "e@{ x: \"5\\\" f\" }"],
      [5, 5, "g"]
    ])
    // Not told, the first line's quote is open till the next one.
    expect(cut(K.lines(text))[0]).toEqual([1, 2, "a[\"C:\\\"]\nb[\"c"])
  })

  it("runs on over 50 lines more and then stops, so one quote left open does not take the text", () => {
    const lines = K.lines(`"${String.repeat("\n", 80)}`)
    expect(cut(lines)[0]?.slice(0, 2)).toEqual([1, 51])
    expect(cut(lines)[1]).toEqual([52, 52, ""])
  })

  it("runs a description's braces on to the end, and no other line", () => {
    expect(cut(K.descrLines("a {\n accDescr {\nb\n } c\naccDescr { d }\naccDescr: {\ne"))).toEqual([
      [1, 1, "a {"],
      [2, 4, " accDescr {\nb\n } c"],
      [5, 5, "accDescr { d }"],
      [6, 6, "accDescr: {"],
      [7, 7, "e"]
    ])
  })

  it("is cut after each brace that opens and round each that closes, with the column of each", () => {
    const braces = (text: string, strip?: boolean) =>
      Array.map(K.braced(text, strip), (l) => [l.line, l.column, l.text])
    expect(braces("a{b \"{\" }c}\n\n  d %% {e}")).toEqual([
      [1, 1, "a{"],
      [1, 3, "b \"{\" "],
      [1, 9, "}"],
      [1, 10, "c"],
      [1, 11, "}"],
      [3, 1, "  d %% {e}"]
    ])
    expect(braces("d %% {e}\n%% f\ng %%{h}", true)).toEqual([[1, 1, "d "], [3, 1, "g %%{h}"]])
    expect(braces("accDescr {\n a }\nb }")).toEqual([[1, undefined, "accDescr {\n a }"], [3, 1, "b "], [3, 3, "}"]])
  })
})

describe("words as Mermaid writes them", () => {
  it.each([
    ["quote", K.quote("a \"b\"\nc #35; #"), "\"a #quot;b#quot;<br>c #35;35; #\""],
    ["quote, of nothing", K.quote(""), "\" \""],
    ["quote, with a \\ at its end", K.quote("C:\\a\\"), "\"C:\\a#92;\""],
    ["quote, with emphasis", K.quote("a **b**\nc"), "\"`a **b**\nc`\""],
    ["quote, with emphasis and a \\ at its end", K.quote("**a** C:\\"), "\"`**a** C:#92;`\""],
    ["quote, with a word in _", K.quote("a _b_"), "\"`a _b_`\""],
    ["quote, with a _ inside a word", K.quote("a_b_"), "\"a_b_\""],
    ["chartQuote", K.chartQuote("a\\ \"b\"\nc"), "\"a\\\\ \\\"b\\\"\nc\""],
    ["escapeQuote", K.escapeQuote("a\\ \"b\"\nc"), "\"a\\\\ \\\"b\\\"\\nc\""],
    ["clean, in quotes and backticks", K.clean(" \"`a<br/>b`\" "), "a\nb"],
    ["clean, of quotes round nothing", K.clean("\"\""), ""],
    ["clean, of backticks round nothing", K.clean("``"), ""],
    ["clean, a quote alone", K.clean("\""), "\""],
    ["clean, the last character there is", K.clean("#x10FFFF;#xD7FF;#xDFFF;#xE000;"), "\u{10FFFF}\uD7FF#xDFFF;\uE000"],
    ["brs", K.brs(" a <br> b<BR/>c "), "a\nb\nc"],
    ["slug", K.slug("  a b/c.d-é "), "a_b_c.d-é"],
    ["slug, with a - first", K.slug("-a"), "_a"],
    ["slug, of nothing", K.slug(" "), "_"],
    ["dashSlug", K.dashSlug("  /a b?c- "), "a-b-c"],
    ["dashSlug, of nothing", K.dashSlug("?!"), "x"],
    ["idOf, a plain word", K.idOf("a.b-c", "f"), { id: "a.b-c" }],
    ["idOf, the same in quotes", K.idOf("\"ab\"", "f"), { id: "ab" }],
    ["idOf, of words", K.idOf("\"-a, b!\"", "f"), { id: "a_b", label: "-a, b!" }],
    ["idOf, of nothing an id can hold", K.idOf("?", "f"), { id: "f", label: "?" }],
    ["defined", K.defined({ a: undefined, b: null, c: 0 }), { b: null, c: 0 }],
    ["defined, of nothing", K.defined({ a: undefined }), undefined],
    [
      "formatMeta",
      K.formatMeta({ label: "a \"b\"", w: "3" }, ["shape: x"]),
      "@{ shape: x, label: \"a #quot;b#quot;\", w: \"3\" }"
    ],
    ["formatMeta, of nothing", K.formatMeta(), ""]
  ])("%s", (_, got, expected) => {
    expect(got).toEqual(expected)
  })

  it("a chart's text comes back from its quotes, double or single", () => {
    const { read, re, write } = K.QUOTED
    const text = "a\\ \"b\"\n'c'"
    expect(read(write(text))).toBe(text)
    expect(read("'it\\'s \\n'")).toBe("it's \n")
    expect(new RegExp(`^${re}`).exec("'a \\' b' c'")?.[0]).toBe("'a \\' b'")
  })

  it("the brackets of a shape are those of one way round, the longer before the shorter", () => {
    const shapeOf = (text: string) =>
      Array.filter(K.BRACKETS, ([open, close]) => String.startsWith(open)(text) && String.endsWith(close)(text))[0]?.[2]
    const said = [
      "(((x)))",
      "((x))",
      "([x])",
      "(x)",
      "[[x]]",
      "[(x)]",
      "[/x/]",
      "[/x\\]",
      "[\\x\\]",
      "[\\x/]",
      "[x]",
      "{{x}}",
      "{x}",
      ">x]"
    ]
    expect(Array.map(said, shapeOf)).toEqual([
      "dbl-circ",
      "circle",
      "stadium",
      "round",
      "subroutine",
      "cylinder",
      "parallelogram",
      "trap-b",
      "lean-l",
      "trap-t",
      "box",
      "hexagon",
      "diamond",
      "odd"
    ])
  })
})

describe("what front matter carries", () => {
  const model: Model = {
    layout: {
      direction: "LR",
      rules: [{ _tag: "Group", group: "g", direction: "BT" }, { _tag: "Near", targets: ["a"] }]
    }
  }
  const carried = (more: Partial<K.Form>) =>
    K.front({ keyword: "parts", expects: "", lines: K.lines, statements: [], ...more })(model)["layout"]

  it.each<readonly [string, Partial<K.Form>, unknown]>([
    ["all of a layout", {}, model.layout],
    ["no direction a line says", { directed: true }, { rules: [{ _tag: "Near", targets: ["a"] }] }],
    ["no direction the first word can say", { directed: ["LR", "TB"] }, { rules: model.layout?.rules }],
    ["a direction it can't", { directed: ["TB"] }, model.layout],
    ["no rule a line of the type's own says", { ruled: (r) => "targets" in r }, {
      direction: "LR",
      rules: [{ _tag: "Group", group: "g", direction: "BT" }]
    }],
    ["nothing where lines say it all", { directed: true, ruled: () => true }, undefined]
  ])("is %s", (_, more, layout) => {
    expect(carried(more)).toEqual(layout)
  })

  it("keeps a group's rule that says more than a direction", () => {
    const rules = [{ _tag: "Group", group: "g", direction: "BT", gap: 4 } as const]
    const { write } = formOf([K.direction("groups"), group], { directed: true })
    expect(write({ groups: [{ id: "g" }], layout: { rules } })).toContain("gap: 4\n---\nparts\n  group g\n  end\n")
  })

  it("has a key read and written the type's own way, told the path under it", () => {
    const seen: Array<unknown> = []
    const { read, write } = formOf([], {
      config: {
        section: "parts",
        keys: {
          size: {
            read: (m, v, _, rest) => {
              seen.push([rest, v])
              return rest === "deep.er" ? { ...m, cap: v } : undefined
            },
            write: (m) => ({ deep: { er: m["cap"] } })
          },
          said: { field: "mood", line: true }
        }
      }
    })
    expect(
      read("---\nconfig:\n  parts:\n    size:\n      deep:\n        er: 5\n        no: 6\n    said: calm\n---\nparts")
    ).toEqual([
      { cap: 5, mood: "calm" },
      "front matter config.parts.size.deep.no is not kept"
    ])
    expect(seen).toEqual([["deep.er", 5], ["deep.no", 6]])
    expect(write({ cap: 7, mood: "loud" })).toBe(
      "---\nconfig:\n  parts:\n    size:\n      deep:\n        er: 7\n---\nparts\n"
    )
  })
})
