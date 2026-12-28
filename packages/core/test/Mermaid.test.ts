/**
 * `Mermaid.read` and `Mermaid.write` on a small type (`parts.ts`): what picks a reader, what the front matter and the
 * directives give a model, where a problem says it is, and what a model is written as. Spans are counted by hand:
 * `line:column-line:column`, the end past the last character.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Kit from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import type * as Problem from "@effect-diagram/doc/Problem"
import { describe, expect, it } from "@effect/vitest"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Order from "effect/Order"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { form, mermaid, type Model, Parts, picture } from "./parts.ts"

const at = (s: Problem.Span | undefined) => (s ? `${s.line}:${s.column}-${s.endLine}:${s.endColumn}` : "nowhere")
const told = (problems: ReadonlyArray<Problem.Problem>) =>
  Array.map(problems, (p) => [p.code, p.severity, p.message, at(p.span)])

/** What a text gives: its model and what was said, or why it was refused. */
const outcome = <M>(read: Result.Result<Mermaid.Read<M>, Problem.DiagramError>) =>
  Result.match(read, {
    onSuccess: ({ model, problems, type }) => ({ type, model, said: told(problems) }),
    onFailure: ({ problems, reason }) => ({ refused: reason._tag, said: told(problems) })
  })
const reads = (text: string) => outcome(Mermaid.read([mermaid])(text))
const modelOf = (text: string): unknown => {
  const got = reads(text)
  expect(got.said, text).toEqual([])
  return "model" in got ? got.model : got
}
const A = { id: "a" }

describe("the reader a text gets", () => {
  /** The same type under another name, its first word taken in any case. */
  const Other = Diagram.make(Parts.schema, {
    name: "other",
    drawing: (model) => Effect.succeed(picture(model)),
    guide: Parts.guide
  })
  const other = Mermaid.make(Other, { ...form, keyword: "Other-word", aliases: ["parts", "pieces"], ignoreCase: true })
  const typeOf = (text: string) => {
    const got = outcome(Mermaid.read([mermaid, other])(text))
    return "type" in got ? got.type : got.said
  }

  it.each([
    ["the first word", "parts\nnode a", "parts"],
    ["an alias", "parts-beta\nnode a", "parts"],
    ["the word of the second reader", "Other-word\nnode a", "other"],
    ["a word two readers have: the first of them", "parts\nother", [[
      "syntax",
      "error",
      "line 2: does not read: other; expected a group, a node, a line a --> b or a bar",
      "2:1-2:6"
    ]]],
    ["any case, where the type takes it", "OTHER-WORD\nnode a", "other"],
    ["any case of an alias", "Pieces\nnode a", "other"],
    [
      "blank lines, front matter, a directive and a comment before it",
      "\n---\ntitle: T\n---\n\n%%{wrap}%%\n  %% parts\n\tpieces\n",
      "other"
    ],
    ["words after the first", "pieces %% and more", "other"]
  ])("is picked by %s", (_, text, type) => {
    expect(typeOf(text)).toEqual(type)
  })

  it.each([
    ["another case, where the type takes none", "PARTS", "no reader here takes PARTS", "1:1-1:6"],
    ["a longer word", "%% parts\n\n  partsy x", "no reader here takes partsy", "3:1-3:11"],
    ["a word with a -", "parts-gamma", "no reader here takes parts-gamma", "1:1-1:12"],
    ["no word", "%% a\n=> b", "the text names no diagram type", "2:1-2:5"],
    ["nothing", "", "the text names no diagram type", "1:1-1:1"],
    ["comments alone", "%% a\n%% b", "the text names no diagram type", "1:1-1:1"]
  ])("is none for %s, said where the word stands", (_, text, message, where) => {
    expect(reads(text)).toEqual({ refused: "Unreadable", said: [["syntax", "error", message, where]] })
  })

  it("is none for a text with no lines, which says what is wrong with its front matter and directives", () => {
    expect(reads("---\n- a\n---\n%%{init: 3}%%\n%%{open: 1}%%")).toEqual({
      refused: "Unreadable",
      said: [
        ["syntax", "error", "the front matter must be a YAML mapping", "1:1-3:4"],
        ["syntax", "error", "the init directive must be a YAML mapping", "4:1-4:14"]
      ]
    })
  })

  it("is a field of its codec: the words, whether their case counts, and the type", () => {
    expect(mermaid).toMatchObject({
      _tag: "MermaidCodec",
      keyword: "parts",
      keywords: ["parts", "parts-beta"],
      ignoreCase: false
    })
    expect(mermaid.diagram).toBe(Parts)
    expect(other).toMatchObject({
      keyword: "Other-word",
      keywords: ["Other-word", "parts", "pieces"],
      ignoreCase: true
    })
    expect(Mermaid.make(Parts, { ...form, aliases: undefined }).keywords).toEqual(["parts"])
  })

  it("reads a text as long as the budget allows, and refuses one a character longer unread", () => {
    const text = "parts\nnode a" // 12 characters
    for (
      const read of [
        Mermaid.read([mermaid]),
        (t: string, o?: { readonly budget?: object }) => mermaid.parseBody(t, o?.budget)
      ]
    ) {
      expect(outcome(read(text, { budget: { maxSource: 12 } }))).toMatchObject({ model: { nodes: [A] } })
      const long = read(text, { budget: { maxSource: 11 } })
      expect(Result.isFailure(long) && long.failure.reason).toMatchObject({
        _tag: "TooLarge",
        limit: "source",
        max: 11,
        actual: 12
      })
    }
  })
})

describe("the front matter", () => {
  /** `parts` with one node under this front matter. */
  const under = (...yaml: ReadonlyArray<string>) => `---\n${Array.join(yaml, "\n")}\n---\nparts\nnode a`

  it.each<readonly [string, ReadonlyArray<string>, object]>([
    ["a title", ["title: One"], { title: "One" }],
    ["a title that is a number", ["title: 2024"], { title: "2024" }],
    ["a description", ["description: Said"], { description: "Said" }],
    ["a layout", ["layout:", "  direction: LR"], { layout: { direction: "LR" } }],
    ["a look", ["look:", "  name: soft"], { look: { name: "soft" } }],
    ["a quoted text run on with no indent", ["title: \"One", "two\""], { title: "One two" }],
    ["a quote in a comment", ["title: One # a \"", "description: Two # b \""], { title: "One", description: "Two" }],
    ["a fence deeper than the first, in a block", ["description: |", "  a", "  ---", "  b"], {
      description: "a\n---\nb"
    }],
    ["nothing", [""], {}]
  ])("gives a model %s", (_, yaml, more) => {
    expect(modelOf(under(...yaml))).toEqual({ ...more, nodes: [A] })
  })

  it("gives way to what the lines say, but for a layout and a look, which are joined, its rules first", () => {
    const text =
      "---\ntitle: Front\nlayout:\n  direction: LR\n  routes: straight\n  rules:\n    - { _tag: Pin, part: a, x: 1, y: 2 }\n" +
      "look:\n  name: soft\n  rules:\n    - { when: { role: edge }, set: { stroke: red } }\n---\n" +
      "parts\ntitle Line\ndirection BT\ngroup g\n  direction RL\n  node a\nend\nclassDef hot fill:blue"
    expect(modelOf(text)).toMatchObject({
      title: "Line",
      layout: {
        direction: "BT",
        routes: "straight",
        rules: [{ _tag: "Pin", part: "a", x: 1, y: 2 }, { _tag: "Group", group: "g", direction: "RL" }]
      },
      look: {
        name: "soft",
        rules: [
          { when: { role: "edge" }, set: { stroke: "red" } },
          { when: { class: "hot" }, set: { fill: "blue" } }
        ]
      }
    })
  })

  it.each([
    ["no mapping", "---\n- a\n---\nparts", "the front matter must be a YAML mapping", "1:1-3:4"],
    [
      "one fence deeper than the other",
      "\n  ---\n  3\n---  \nparts",
      "the front matter must be a YAML mapping",
      "2:1-4:6"
    ]
  ])("is an error with %s, over all its lines", (_, text, message, where) => {
    expect(reads(text)).toEqual({ refused: "Unreadable", said: [["syntax", "error", message, where]] })
  })

  it("is an error where its YAML does not read, and says why", () => {
    const { refused, said } = { refused: undefined, ...reads("---\na: [1\n---\nparts") }
    expect([refused, said.length, said[0]?.[0], said[0]?.[3]]).toEqual(["Unreadable", 1, "syntax", "1:1-3:4"])
    expect(said[0]?.[2]).toMatch(/^the front matter does not read: ./)
  })

  it("is none with a fence that is never closed", () => {
    expect(reads("---\nparts").said).toEqual([["syntax", "error", "no reader here takes ---", "1:1-1:4"]])
  })

  it("is where a problem of what it gave is said to be; one a line gave is at that line", () => {
    expect(reads("\n---\nlayout:\n  direction: up\n---\nparts\nnode a")).toMatchObject({
      refused: "Invalid",
      said: [["wrong-value", "error", expect.any(globalThis.String), "2:1-5:4"]]
    })
    expect(reads("parts\nbar a = 1\n  bar b = -4\nbar c = 2")).toMatchObject({
      refused: "Invalid",
      said: [[expect.any(globalThis.String), "error", expect.any(globalThis.String), "3:3-3:13"]]
    })
  })

  it("says what of it is not kept: a field it has not, and one of a type that lacks it", () => {
    const Bare = Diagram.make(Schema.Struct({ cap: Schema.optionalKey(Schema.Finite) }), {
      name: "bare",
      drawing: () => Effect.succeed(picture({})),
      guide: { use: "", avoid: "", example: {} }
    })
    const bare = Mermaid.make(Bare, { keyword: "bare", expects: "nothing", lines: Kit.lines, statements: [] })
    const lost = (key: string, where: string) => ["lossy", "info", `front matter ${key} is not kept`, where]
    expect(outcome(bare.parseBody("---\ntitle: T\nlook: {}\n---\nbare"))).toEqual({
      type: "bare",
      model: {},
      said: [lost("title", "1:1-4:4"), lost("look", "1:1-4:4")]
    })
    expect(reads(under("author: Me", "title: T"))).toEqual({
      type: "parts",
      model: { title: "T", nodes: [A] },
      said: [lost("author", "1:1-4:4")]
    })
  })
})

describe("the config", () => {
  const config = (...lines: ReadonlyArray<string>) =>
    `---\nconfig:\n${Array.join(Array.map(lines, (l) => `  ${l}`), "\n")}\n---\nparts`
  const span = (lines: number) => `1:1-${lines + 3}:4`

  it.each<readonly [string, ReadonlyArray<string>, object]>([
    ["a number, in the unit the model counts in", ["parts:", "  cap: 1.24"], { cap: 12 }],
    ["one of a few words", ["parts:", "  mood: shouting"], { mood: "loud" }],
    ["the word that leaves the field out", ["parts:", "  mood: none"], {}],
    ["true or false", ["parts:", "  wide: true"], { wide: true }],
    ["what the field left out means", ["parts:", "  wide: false"], {}],
    ["a field inside another", ["parts:", "  routes: straight"], { layout: { routes: "straight" } }],
    ["the section by its other name", ["pieces:", "  cap: 2"], { cap: 20 }],
    ["a key beside the section", ["spread: 30"], { layout: { spacing: { node: 30 } } }]
  ])("gives a model %s", (_, lines, model) => {
    expect(modelOf(config(...lines))).toEqual(model)
  })

  it("keeps two keys of one field, and what the field had", () => {
    expect(
      modelOf("---\nlayout:\n  spacing:\n    rank: 7\nconfig:\n  spread: 30\n  parts:\n    routes: curved\n---\nparts")
    )
      .toEqual({ layout: { spacing: { rank: 7, node: 30 }, routes: "curved" } })
  })

  it.each<readonly [string, ReadonlyArray<string>, ReadonlyArray<string>]>([
    ["all of it when none is read", ["theme: dark", "font: big"], ["front matter config"]],
    ["a key of the section by its path", ["parts:", "  cap: 1", "  cup: 2"], ["front matter config.parts.cup"]],
    ["a section whole, beside one that is read", ["parts:", "  cap: 1", "other:", "  cap: 2"], [
      "front matter config.other"
    ]],
    ["a word the table has not", ["parts:", "  cap: 1", "  mood: odd"], ["front matter config.parts.mood"]],
    ["an empty section", ["spread: 3", "parts: {}"], ["front matter config.parts"]]
  ])("says what it leaves out: %s", (_, lines, lost) => {
    expect(reads(config(...lines)).said).toEqual(
      Array.map(lost, (l) => ["lossy", "info", `${l} is not kept`, span(lines.length)])
    )
  })

  it("warns of a value its field does not take, and keeps the default", () => {
    expect(reads(config("parts:", "  cap: 4.1", "spread: wide"))).toEqual({
      type: "parts",
      model: {},
      said: [
        [
          "unsupported",
          "warning",
          "config.parts.cap takes a value between 1 and 40, not 4.1: the default is kept",
          span(3)
        ],
        [
          "unsupported",
          "warning",
          expect.stringMatching(/^config\.spread takes number[^]*, not "wide": the default is kept$/),
          span(3)
        ]
      ]
    })
  })
})

describe("a directive", () => {
  it.each<readonly [string, string, object]>([
    ["init", "%%{init: {'parts': {'cap': 3}}}%%\nparts", { cap: 30 }],
    ["initialize, in any case, spaces round it", "  %%{ INITIALIZE : {parts: {cap: 3}} }%%  \nparts", { cap: 30 }],
    ["over several lines", "%%{init: {\n  'parts': {\n    'cap': 3\n  }\n}}%%\nparts", { cap: 30 }],
    ["after the first word", "parts\n%%{init: {parts: {cap: 3}}}%%\nnode a", { cap: 30, nodes: [A] }],
    ["at the end of a line of words", "parts\nnode a \"b\" %%{init: {parts: {cap: 3}}}%%", {
      cap: 30,
      nodes: [{ id: "a", label: "b" }]
    }],
    ["the later of two that say the same", "%%{init: {parts: {cap: 3}}}%%\n%%{init: {parts: {cap: 4}}}%%\nparts", {
      cap: 40
    }],
    [
      "over the front matter",
      "---\nconfig:\n  parts:\n    cap: 2\n    wide: true\n---\n%%{init: {parts: {cap: 3}}}%%\nparts",
      { cap: 30, wide: true }
    ],
    ["one that says nothing", "%%{init: {}}%%\nparts", {}]
  ])("is read: %s", (_, text, model) => {
    expect(modelOf(text)).toEqual(model)
  })

  it.each([
    ["one no reader knows", "%%{Theme: {a: 1}}%%\nparts", [
      "lossy",
      "info",
      "the theme directive is not kept",
      "1:1-1:20"
    ]],
    ["what no key reads", "\n%%{init: {'a': 1}}%%\nparts", [
      "lossy",
      "info",
      "the init directive is not kept",
      "2:1-2:21"
    ]],
    ["one key of several", "%%{init: {'parts': {'cap': 3, 'cup': 4}}}%%\nparts", [
      "lossy",
      "info",
      "the init directive's parts.cup is not kept",
      "1:1-1:44"
    ]],
    ["a wrap no key takes", "%%{wrap}%%\nparts", ["lossy", "info", "the wrap directive is not kept", "1:1-1:11"]],
    ["one that ends a line", "parts\nnode a %%{wrap}%%", [
      "lossy",
      "info",
      "the wrap directive is not kept",
      "2:8-2:18"
    ]]
  ])("is left out and said to be: %s", (_, text, said) => {
    const got = reads(text)
    expect(got.said).toEqual([said])
    expect(got).toHaveProperty("model")
  })

  it.each([
    ["never closed: what follows is in it", "parts\n%%{init: {\nnode a", "the directive is not closed", "2:1-3:7"],
    ["with no word", "%%{ : 3}%%\nparts", "the directive does not read", "1:1-1:11"],
    ["no mapping", "%%{init: [1]}%%\nparts", "the init directive must be a YAML mapping", "1:1-1:16"],
    ["null", "%%{init: null}%%\nparts", "the init directive must be a YAML mapping", "1:1-1:17"]
  ])("is an error: %s", (_, text, message, where) => {
    expect(reads(text)).toEqual({ refused: "Unreadable", said: [["syntax", "error", message, where]] })
  })

  it("is none in quotes or in a comment", () => {
    expect(modelOf("parts\nnode a \"b %%{wrap}%%\"")).toEqual({ nodes: [{ id: "a", label: "b %%{wrap}%%" }] })
    expect(modelOf("parts\nnode a\na --> a %% c %%{wrap}%%")).toEqual({
      nodes: [A],
      lines: [{ from: "a", to: "a" }]
    })
  })

  it("sets wrap where the form has the key", () => {
    const wraps = Mermaid.make(Parts, { ...form, config: { section: "parts", keys: {}, top: { wrap: "wide" } } })
    expect(outcome(wraps.parseBody("%%{WRAP}%%\nparts"))).toEqual({ type: "parts", model: { wide: true }, said: [] })
  })
})

describe("the lines", () => {
  it("one that does not read is an error at its place, the lines after it are read, and all is refused", () => {
    expect(reads("parts\r\nnode a\r\n  nude b;\r\nnode c\r\nend\r\nbar d = x")).toEqual({
      refused: "Unreadable",
      said: [
        [
          "syntax",
          "error",
          "line 3: does not read: nude b;; expected a group, a node, a line a --> b or a bar",
          "3:3-3:10"
        ],
        ["syntax", "error", "line 5: end closes no block", "5:1-5:4"],
        ["syntax", "error", "line 6: a bar's value is a number: x", "6:1-6:10"]
      ]
    })
  })

  it("one that names no part is refused at its line, though each line reads", () => {
    const { said, ...rest } = reads("parts\nnode a\n\n  a --> bb\nnode c")
    expect(rest).toEqual({ refused: "Invalid" })
    expect(said).toEqual([[expect.any(globalThis.String), "error", expect.stringContaining("bb"), "4:3-4:11"]])
  })
})

describe("Mermaid.write", () => {
  const write = Mermaid.write(mermaid)
  it.each<readonly [string, Model, ReadonlyArray<string>]>([
    ["no part", {}, ["parts"]],
    ["a title and a description as lines", { title: "One", description: "Two" }, [
      "parts",
      "  title One",
      "  accDescr: Two"
    ]],
    ["groups round the parts they hold", {
      nodes: [{ id: "b", label: "B b" }, { id: "c", group: "g" }, { id: "a", group: "k" }],
      groups: [{ id: "g", label: "G" }, { id: "k", parent: "g" }],
      lines: [{ from: "a", to: "g", label: "x: \"y\"" }],
      bars: [{ id: "7", value: 0.5, name: "Seven" }]
    }, [
      "parts",
      "  group g \"G\"",
      "    group k",
      "      node a",
      "    end",
      "    node c",
      "  end",
      "  node b \"B b\"",
      "  a --> g : \"x: \\\"y\\\"\"",
      "  bar \"7\" = 0.5 \"Seven\""
    ]],
    ["what no line says, in front matter", {
      title: "Two\nlines",
      cap: 12,
      mood: "calm",
      wide: true,
      layout: { direction: "LR", routes: "straight" }
    }, [
      "---",
      "title: |-",
      "  Two",
      "  lines",
      "layout:",
      "  routes: straight",
      "config:",
      "  parts:",
      "    cap: 1.2",
      "    mood: quiet",
      "    wide: true",
      "    routes: straight",
      "---",
      "parts",
      "  direction LR"
    ]]
  ])("writes %s", (_, model, lines) => {
    expect(write(model)).toEqual({ text: `${Array.join(lines, "\n")}\n`, problems: [] })
    expect(modelOf(write(model).text)).toEqual(model)
  })

  it("says what the text reads back without, and what it reads back as", () => {
    const lossy = (at: string, message: string) => ({ code: "lossy", severity: "info", at, message })
    expect(write({ steps: [{ id: "s", name: "S" }], nodes: [{ id: "a", label: " a " }] })).toMatchObject({
      text: "parts\n  node a \" a \"\n",
      problems: [lossy("/steps", "/steps is not kept")]
    })
    expect(write({ cap: 13, nodes: [{ id: "a", class: "x y" }] })).toMatchObject({ problems: [] })
  })

  it("says what Mermaid would not read back, as an error", () => {
    const bad = write({ lines: [{ from: "a b", to: "c" }] })
    expect(bad.text).toBe("parts\n  a b --> c\n")
    expect(told(bad.problems)).toEqual([[
      "unsupported",
      "error",
      "Mermaid would not read this back: line 2: does not read: a b --> c; expected a group, a node, a line a --> b or a bar",
      "nowhere"
    ]])
  })

  it("names each text its form refuses, once, by the field and the collection", () => {
    const strict = Mermaid.make(Parts, { ...form, takes: { "nodes.id": Kit.except("end|group"), "nodes.label": /^x/ } })
    const model: Model = { nodes: [{ id: "end" }, { id: "ending" }, { id: "b", label: "y" }, { id: "c", label: "y" }] }
    expect(told(Mermaid.write(strict)(model).problems)).toEqual([
      ["unsupported", "error", "Mermaid reads no id \"end\" in nodes", "nowhere"],
      ["unsupported", "error", "Mermaid reads no label \"y\" in nodes", "nowhere"]
    ])
  })
})

describe("the codec", () => {
  const { codec } = mermaid
  it.effect("decodes a text to its model and encodes it back", () =>
    Effect.gen(function*() {
      const model = { title: "T", nodes: [A] }
      expect(yield* Schema.decodeEffect(codec)("parts\n title T\n node a")).toEqual(model)
      expect(yield* Schema.encodeEffect(codec)(model)).toBe("parts\n  title T\n  node a\n")
    }))

  it.effect("fails with every problem's message, and with the error that a model's text would have", () =>
    Effect.gen(function*() {
      const read = yield* Effect.flip(Schema.decodeEffect(codec)("parts\nx\ny"))
      expect(read.message).toContain(
        "line 2: does not read: x; expected a group, a node, a line a --> b or a bar; line 3: does not read: y;"
      )
      const written = yield* Effect.flip(Schema.encodeEffect(codec)({ nodes: [A], lines: [{ from: "b c", to: "a" }] }))
      expect(written.message).toContain("line 3: does not read: b c --> a")
      // What is only lost is no failure.
      expect(yield* Schema.encodeEffect(codec)({ nodes: [A], spots: [{ id: "p", x: 1 }] })).toBe("parts\n  node a\n")
    }))
})

describe("a model written and read", () => {
  /** Texts of what a label has trouble with, side by side in any order. */
  // dprint-ignore: a list
  const Label = Schema.Array(Schema.Literals([
    "a", "B c", "\"", "'", "\\", "\n", "#", ";", "#35;", "#quot;", "%%", "{", "}", "[", "]", ":", "-->", "end", "`", "é", "&amp;", "<b>", "**", " _x"
  ]))
  const upTo = (maximum: number) => Schema.Int.check(Schema.isBetween({ minimum: 0, maximum }))
  const some = <S extends Schema.Top>(item: S) => Schema.Array(item).check(Schema.isMaxLength(4))
  /** Groups, each in none or an earlier one; nodes and lines that name any part, by a number. */
  const Drawn = Schema.Struct({
    groups: some(Schema.Struct({ label: Label, up: upTo(3) })),
    nodes: some(Schema.Struct({ label: Label, in: upTo(5) })),
    lines: some(Schema.Struct({ from: upTo(9), to: upTo(9), label: Label })),
    bars: some(Schema.Struct({ value: upTo(1000), name: Label })),
    title: Label,
    description: Label,
    direction: Schema.Literals(["TB", "BT", "LR", "RL"]),
    cap: upTo(39)
  })
  const field = <K extends string>(key: K, label: ReadonlyArray<string>) => {
    // One all in backticks loses them, for Mermaid's markdown is written so; one that ends in a `\` keeps its line open.
    const said = String.replace(String.trim(Array.join(label, "")), /^`(.*)`$|\\$/s, "$1.")
    return said === "" ? {} : { [key]: said }
  }
  const modelFrom = (d: typeof Drawn.Type): Model => {
    const parts = [...Array.map(d.groups, (_, i) => `g${i}`), "n", ...Array.map(d.nodes, (_, i) => `n${i}`)]
    const any = (n: number) => parts[n % parts.length] ?? "n"
    const listed = <A>(key: string, of: ReadonlyArray<A>) => (of.length === 0 ? {} : { [key]: of })
    return {
      // A title that starts with a `:` loses it on its line, and a `"` alone on a line keeps the line open.
      ...(d.title[0] === ":" ? {} : field("title", Array.filter(d.title, (t) => t !== "\""))),
      ...field("description", Array.filter(d.description, (t) => t !== "\"")),
      cap: d.cap + 1,
      layout: { direction: d.direction },
      ...listed(
        "groups",
        Array.map(
          d.groups,
          (g, i) => ({ id: `g${i}`, ...field("label", g.label), ...(g.up < i ? { parent: `g${g.up}` } : {}) })
        )
      ),
      nodes: [
        { id: "n" },
        ...Array.map(d.nodes, (n, i) => ({
          id: `n${i}`,
          ...field("label", n.label),
          ...(n.in < d.groups.length ? { group: `g${n.in}` } : {})
        }))
      ],
      ...listed("lines", Array.map(d.lines, (l) => ({ from: any(l.from), to: any(l.to), ...field("label", l.label) }))),
      ...listed("bars", Array.map(d.bars, (b, i) => ({ id: `b${i}`, value: b.value / 100, ...field("name", b.name) })))
    }
  }
  /** A text writes a group's parts inside it, so parts that no line orders are compared by their ids. */
  const sorted = (model: Model) => {
    const byId = <A extends { readonly id: string }>(of: ReadonlyArray<A> = []) =>
      Array.sortWith(of, (p) => p.id, Order.String)
    return { ...model, nodes: byId(model.nodes), groups: byId(model.groups) }
  }

  it.effect("is the same model, with hard labels, nested groups and lines between any two parts", () =>
    Effect.gen(function*() {
      const made = Array.map(
        yield* Arbitrary.sampleEffect(Arbitrary.schema(Drawn), { count: 150, seed: 11 }),
        modelFrom
      )
      const hard = Array.filter(made, (m) => Array.some(m.nodes ?? [], (n) => /["\n#]/.test(n.label ?? "")))
      expect(hard.length).toBeGreaterThan(30)
      for (const model of made) {
        const { text } = Mermaid.write(mermaid)(model)
        const back = mermaid.parseBody(text)
        if (Result.isFailure(back)) {
          expect.fail(`${text}\n${Array.join(Array.flatten(told(back.failure.problems)), " ")}`)
        }
        expect(back.success.problems, text).toEqual([])
        expect(sorted(back.success.model), text).toEqual(sorted(model))
      }
    }))
})
