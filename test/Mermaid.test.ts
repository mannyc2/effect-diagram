import { describe, expect, it } from "@effect/vitest"
import { Result, Schema } from "effect"
import { Mermaid } from "effect-diagram/mermaid"
import { Flowchart } from "effect-diagram/types"
import { drawn, pictureOf } from "./flowchart-drawn.ts"

const decode = Mermaid.Flowchart.decode

/** The flowchart written as Mermaid, as the reader writes one back. */
const encode = (diagram: Flowchart.Model) => {
  if (Mermaid.Flowchart.encode === undefined) throw new Error("the flowchart's Mermaid reader writes no text")
  return Mermaid.Flowchart.encode(diagram)
}

const read = (text: string): Flowchart.Model => Result.getOrThrow(decode(text))

const failure = (text: string): string =>
  Result.match(decode(text), { onFailure: (error) => error.problems.map((problem) => problem.what).join("; "), onSuccess: () => "read" })

// The flowcharts the study notebook and the case board draw, word for word.
const SCHEME = `flowchart LR
  shipper["Shipper"] -->|"pays $2 a label"| site["LabelsBank.com"]
  site -->|"a USPS label"| shipper
  shipper -->|"the package, with the label"| usps["USPS"]
  usps -->|"delivers"| recipient["Recipient"]
  site -.->|"? pays USPS how much, and how"| usps`

const LEADS = `flowchart TD
  reuse["itd be reused payment records for >1 package"] --> flag["USPS flags a reused tracking number"]
  flag --> notlb["this counterfeit property doesnt narrow down all counterfeit to labelsbank"]
  notlb --> mid["mailer id points to a crid which is a specific business"]
  mid --> whose["its whoever theyre getting free shipping form"]
  whose --> few["a small set of reused maller ids that labelsbank specifically used"]
  buy["I would attempt to purchase a label"] --> proof["what payment proof was used. stamps or pc postage"]
  proof --> mids["whose mailer ids they were stealing"]
  few -.-> buy
  mids --> search["the 5.1 packages that use the mailer id"]
  search --> only["this is only useful if mailer ids get reused"]
  only -.->|"? if they generate unique ones each time"| found["The 5.1 million"]
  pcp["pc postage doesnt use manifests"] -.-> only
  proof -.-> src["we dont know if they even had a source field"]`

const CAUGHT = `flowchart TD
  drop["1. Dropped off"] --> sort["2. Sorted"] --> deliver["3. Delivered"]
  drop --> counter["Caught at the counter: the shipper pays the postage due there"]
  sort --> match["Caught by matching what the network captured against what the shipper declared: charged through the provider, or returned to the sender"]
  deliver --> due["Caught at the door: the addressee pays the postage due"]`

const INTAKE = `flowchart TD
  made["The label is made on LabelsBank.com"] --> intake["delivery intake: where the package is given to usps"]
  intake --> asked["25: USPS is asked to check"]
  intake --> other["25: change the dropoff point"]
  asked -->|"25: the USPS would not accept"| refused["Refused"]
  other -->|"25: Just go and scan"| verify["the package goes through some scanning system"]
  verify -->|"26: For scanner, they are good to go"| transit["in transit"]
  transit --> delivery["delivery"]
  verify -.->|"26: only if they check deeply in their system"| record["The payment record behind the label"]`

describe("the notebook's flowcharts", () => {
  it("reads the scheme as nodes, labelled lines and a dashed one, flowing right", () => {
    const scheme = read(SCHEME)
    expect(scheme.layout).toEqual({ type: "flow", direction: "right" })
    expect(scheme.nodes).toEqual([
      { id: "shipper", label: "Shipper" },
      { id: "site", label: "LabelsBank.com" },
      { id: "usps", label: "USPS" },
      { id: "recipient", label: "Recipient" }
    ])
    expect(scheme.edges[0]).toEqual({ from: "shipper", to: "site", label: "pays $2 a label" })
    expect(scheme.edges[4]).toEqual({ from: "site", to: "usps", label: "? pays USPS how much, and how", line: "dashed" })
  })

  it("reads a label with > in it, a chain, and a line's label after a colon", () => {
    expect(read(LEADS).nodes[0]?.label).toBe("itd be reused payment records for >1 package")
    expect(read(LEADS).edges).toHaveLength(13)
    expect(read(CAUGHT).edges.slice(0, 2)).toEqual([{ from: "drop", to: "sort" }, { from: "sort", to: "deliver" }])
    expect(read(INTAKE).edges[3]).toEqual({ from: "asked", to: "refused", label: "25: the USPS would not accept" })
  })

  it("draws each with nothing for the checks to call an error", () => {
    ;[SCHEME, LEADS, CAUGHT, INTAKE].forEach((text) => {
      expect(Result.isSuccess(Flowchart.checked(read(text)))).toBe(true)
      expect(Result.isSuccess(Flowchart.drawing(read(text)))).toBe(true)
    })
  })
})

describe("shapes", () => {
  it("gives a node in a bracket shape that shape, by its short name, and a plain box none", () => {
    const chart = read(`flowchart LR
  a[box] --> b(rounded) --> c([stadium]) --> d[[sub]] --> e[(db)] --> f((circle)) --> g(((two)))
  h{diamond} --> i{{hex}} --> j>flag] --> k[/lean/] --> l[\\left\\] --> m[/trap\\] --> n[\\top/]`)
    expect(chart.nodes.map((node) => [node.id, node.label, node.shape ?? "", node.kind ?? ""])).toEqual([
      ["a", "box", "", ""], ["b", "rounded", "rounded", ""], ["c", "stadium", "stadium", ""], ["d", "sub", "fr-rect", ""],
      ["e", "db", "cyl", ""], ["f", "circle", "circle", ""], ["g", "two", "dbl-circ", ""], ["h", "diamond", "diam", ""],
      ["i", "hex", "hex", ""], ["j", "flag", "odd", ""], ["k", "lean", "lean-r", ""], ["l", "left", "lean-l", ""],
      ["m", "trap", "trap-b", ""], ["n", "top", "trap-t", ""]
    ])
  })

  it("reads @{ shape, label } by any of Mermaid's names for a shape, kept as its short name", () => {
    const chart = read(`flowchart LR
  a@{ shape: decision, label: "Pays?" } --> b@{ shape: database, label: "Ledger, kept" }
  c@{ shape: doc } --> d@{ shape: rect } --> e@{ shape: lightning-bolt }`)
    expect(chart.nodes).toEqual([
      { id: "a", label: "Pays?", shape: "diam" },
      { id: "b", label: "Ledger, kept", shape: "cyl" },
      { id: "c", label: "c", shape: "doc" },
      { id: "d", label: "d" },
      { id: "e", label: "e", shape: "bolt" }
    ])
  })

  it("won't read a shape Mermaid has no name for, or one in capitals", () => {
    expect(failure("flowchart LR\n  a@{ shape: blob }")).toContain("\"blob\" is no shape")
    expect(failure("flowchart LR\n  a@{ shape: Diamond }")).toContain("\"Diamond\" is no shape")
  })

  it("keeps a class's name as the kind, apart from the shape, on the nodes there when the class is given", () => {
    const chart = read(`flowchart LR
  a((Akram)):::person --> b[Site]
  class b,c money
  b --> c`)
    expect(chart.nodes.map((node) => [node.shape ?? "", node.kind ?? ""])).toEqual([["circle", "person"], ["", "money"], ["", ""]])
  })
})

describe("lines", () => {
  it("reads each way Mermaid draws a line, its ends and the steps its extra dashes ask for", () => {
    const chart = read(`flowchart LR
  a --- b
  a <--> c
  a -.-> d
  a ==> e
  a -- owns --> f
  a -. maybe .-> g
  a == wires ==> h
  a ~~~ i
  a ---->|long| j
  a --x k
  n o--o l
  a -..-> m`)
    expect(chart.edges).toEqual([
      { from: "a", to: "b", arrow: "none" },
      { from: "a", to: "c", arrow: "both" },
      { from: "a", to: "d", line: "dashed" },
      { from: "a", to: "e", line: "thick" },
      { from: "a", to: "f", label: "owns" },
      { from: "a", to: "g", label: "maybe", line: "dashed" },
      { from: "a", to: "h", label: "wires", line: "thick" },
      { from: "a", to: "i", line: "invisible", arrow: "none" },
      { from: "a", to: "j", label: "long", length: 3 },
      { from: "a", to: "k", arrow: "none", ends: { end: "cross" } },
      { from: "n", to: "l", arrow: "none", ends: { start: "circle", end: "circle" } },
      { from: "a", to: "m", line: "dashed", length: 2 }
    ])
  })

  it("draws a line from each node before & to each after it", () => {
    expect(read("flowchart LR\n  a & b --> c & d").edges.map((edge) => `${edge.from}${edge.to}`)).toEqual(["ac", "ad", "bc", "bd"])
  })

  it("gives a line its own id, and its kind by the id's class, and leaves its animation out", () => {
    const chart = read(`flowchart LR
  a e1@--> b
  e1@{ animate: true }
  class e1 money`)
    expect(chart.edges).toEqual([{ id: "e1", from: "a", to: "b", kind: "money" }])
    expect(chart.nodes.map((node) => node.id)).toEqual(["a", "b"])
  })

  it("names each line's marks by its own id in the drawing, as a board's pin names it", () => {
    const picture = pictureOf(drawn(read(`flowchart LR
  a e1@-->|first| b
  a e2@--> b
  b --> c`)))
    const lines = picture.marks.filter((mark) => mark.role === "line").map((mark) => mark.id)
    expect(lines).toEqual(["edge:e1", "edge:e2", "edge:b>c"])
    expect(picture.marks.some((mark) => mark.id === "edge:e1:label")).toBe(true)
  })
})

describe("subgraphs", () => {
  it("reads subgraphs as groups, nested, titled as Mermaid shows them", () => {
    const chart = read(`flowchart TB
  c1 --> a2
  subgraph one
    a1 --> a2
    subgraph inner [In Akram's name]
      x
    end
  end
  subgraph "Two words"
    b1
  end
  class one company`)
    expect(chart.groups).toEqual([
      { id: "one", label: "one", kind: "company" },
      { id: "inner", label: "In Akram's name", group: "one" },
      { id: "subGraph2", label: "Two words" }
    ])
    expect(chart.nodes.map((node) => [node.id, node.group ?? ""])).toEqual([
      ["c1", ""], ["a2", "one"], ["a1", "one"], ["x", "inner"], ["b1", "subGraph2"]
    ])
  })

  it("keeps a node named in two subgraphs in the first to close, as Mermaid does", () => {
    const chart = read("flowchart LR\n  subgraph a\n    n\n  end\n  subgraph b\n    n --> m\n  end")
    expect(chart.nodes).toEqual([{ id: "n", label: "n", group: "a" }, { id: "m", label: "m", group: "b" }])
  })
})

describe("the rest", () => {
  it("takes the title from accTitle or the front matter, and reads comments and descriptions as nothing", () => {
    expect(read("flowchart LR\n  accTitle: Who owns it\n  a --> b").title).toBe("Who owns it")
    const chart = read(`---
title: "The scheme"
---
%%{init: {"theme": "dark"}}%%
graph LR;
  %% a comment
  accDescr {
    Two lines
    of description
  }
  a --> b; b --> c
  style a fill:#f00
  classDef money fill:#0f0
  linkStyle 0 stroke:#00f
  click a "https://example.com"`)
    expect(chart.title).toBe("The scheme")
    expect(chart.edges).toHaveLength(2)
    expect(chart.nodes.map((node) => node.id)).toEqual(["a", "b", "c"])
  })

  it("reads entities once, and a break as a new line, keeping what a code stands for as written", () => {
    const chart = read("flowchart LR\n  a[\"#quot;hi#quot; #35;quot; a#lt;b#gt; #9829;<br>two\"] --> b")
    expect(chart.nodes[0]?.label).toBe("\"hi\" \\#quot; a\\<b> ♥\ntwo")
    // The words a reader sees: a line with no label of its own is called by its ends' plain words.
    expect(pictureOf(drawn(chart)).marks.find((mark) => mark.role === "line")?.name).toBe("from \"hi\" #quot; a<b> ♥\ntwo to b")
  })

  it("keeps a plain label's marks as written, and reads a Markdown string's", () => {
    expect(read("flowchart LR\n  a[\"pc_postage *2*\"]").nodes[0]?.label).toBe("pc_postage \\*2*")
    expect(read("flowchart LR\n  a[\"`**bold** _it_`\"]").nodes[0]?.label).toBe("**bold** _it_")
    expect(read("flowchart LR\n  a[\"<b>bold</b>\"]").nodes[0]?.label).toBe("<b>bold</b>")
  })

  it("keeps styles, links and tooltips the allow-list passes, and says what it left out", () => {
    const result = Result.getOrThrow(Mermaid.Flowchart.read(`flowchart LR
  classDef money fill:#0f0,stroke:#333,font-family:serif
  a:::money --> b
  style b fill:#f00,stroke-width:4px
  linkStyle 0 stroke:#00f
  click a "https://example.com" "Go there"
  click b "javascript:alert(1)"`))
    const [a, b] = result.model.nodes
    expect(a).toEqual({ id: "a", label: "a", kind: "money", link: "https://example.com/", tooltip: "Go there", style: { fill: "#0f0", stroke: "#333" } })
    expect(b).toEqual({ id: "b", label: "b", style: { fill: "#f00", "stroke-width": "4px" } })
    expect(result.model.edges[0]?.style).toEqual({ stroke: "#00f", fill: "none" })
    expect(result.notes.map((problem) => problem.path)).toEqual(["nodes[0].style", "nodes[1].link"])
  })

  it("says what keeps a text from being read, and on which line, as Mermaid's grammar does", () => {
    expect(failure("sequenceDiagram\n  a->>b: hi")).toContain("names a sequence diagram, not a flowchart one")
    expect(failure("flowchart LR\n  a --> end")).toContain("line 2: Expecting 'NODE_STRING', got 'end'")
    expect(failure("flowchart LR\n  subgraph s\n    a")).toContain("line 3: Expecting 'end'")
    expect(failure("flowchart LR\n  a[open")).toContain("line 2: Expecting 'SQE'")
    const problem = Result.match(Mermaid.Flowchart.read("flowchart LR\n  a --> b\n  b -->"), { onFailure: (error) => error.problems[0], onSuccess: () => undefined })
    expect(problem?.at?.line).toBe(3)
    // A shape `@{ }` names wrongly is pointed at where its `@{` starts, not at the first line.
    const shape = Result.match(Mermaid.Flowchart.read("flowchart LR\n  a --> b\n  c@{\n    shape: diam,\n  }"), { onFailure: (error) => error.problems[0], onSuccess: () => undefined })
    expect(shape?.what).toContain('"diam," is no shape')
    expect(shape?.at).toMatchObject({ line: 3, column: 4 })
  })

  it("reads a line to a subgraph, as Mermaid does", () => {
    expect(read("flowchart LR\n  subgraph s\n    a\n  end\n  b --> s").edges).toEqual([{ from: "b", to: "s" }])
  })
})

describe("a text one of the ported parsers can't read", () => {
  /** The problem a reader failed with: what it says and where. */
  const problem = (read: Result.Result<unknown, { readonly problems: ReadonlyArray<{ readonly what: string; readonly at?: unknown }> }>) =>
    Result.match(read, { onFailure: (error) => ({ what: error.problems[0]?.what, at: error.problems[0]?.at }), onSuccess: () => undefined })

  it("names the line as the text was written, in its words as in its place, though front matter comes first", () => {
    expect(problem(Mermaid.Flowchart.decode("---\ntitle: T\n---\nflowchart LR\n  a --> b\n  a --> --> c\n"))).toEqual({
      what: "Parse error on line 6: Expecting 'NODE_STRING', got 'LINK'",
      at: { line: 6, column: 9, source: "  a --> --> c" }
    })
    expect(problem(Mermaid.Er.decode("\n\nerDiagram\n  A ||--o{ B : has\n  A ||--\n"))).toMatchObject({ what: expect.stringMatching(/^Parse error on line 5: Expecting /), at: { line: 5, column: 9 } })
  })

  it("counts the column in the text as written, where Mermaid hid a code or dropped a style's last semicolon before it", () => {
    // Mermaid parses `#quot;` as eight characters of its own, and a style line without its last semicolon.
    expect(problem(Mermaid.Flowchart.decode('flowchart LR\n  a["#quot;x#quot;"] --> --> c\n'))?.at).toEqual({ line: 2, column: 26, source: '  a["#quot;x#quot;"] --> --> c' })
    expect(problem(Mermaid.Class.decode('classDiagram\n  class A["#quot;x#quot;"] ]\n'))?.at).toEqual({ line: 2, column: 28, source: '  class A["#quot;x#quot;"] ]' })
    expect(problem(Mermaid.Flowchart.decode("flowchart LR\n  a --> b\n  style a fill:#f00; --> -->\n"))?.at).toEqual({ line: 3, column: 21, source: "  style a fill:#f00; --> -->" })
  })

  it("says a failure once, without the line Pele quotes and the mark it draws under it", () => {
    expect(problem(Mermaid.Flowchart.decode("flowchart LR\n  a@{ shape: [ }\n"))?.what).toBe('Metadata of "a" is not valid YAML. Expected \',\' at flow offset 12')
    expect(problem(Mermaid.Requirement.decode("---\ntitle: T\n---\nrequirementDiagram\n  requirement r {\n    id: 1\n  }\n  `\n"))).toEqual({
      what: "Lexical error on line 8. Unrecognized text.",
      at: { line: 8, column: 3, source: "  `" }
    })
  })
})

describe("writing", () => {
  it("writes the title, direction, shapes, kinds, dashes, arrows and groups", () => {
    const chart: Flowchart.Model = {
      title: "Who owns it",
      layout: { type: "flow", direction: "down" },
      nodes: [
        { id: "akram", label: "Faheem \"Akram\"", kind: "person", group: "his" },
        { id: "site", label: "LabelsBank.com", shape: "diam", group: "his" },
        { id: "usps", label: "USPS", shape: "bolt", kind: "agency" }
      ],
      edges: [
        { from: "akram", to: "site", label: "owns", kind: "money" },
        { from: "site", to: "usps", line: "dashed", arrow: "none" }
      ],
      groups: [{ id: "his", label: "In Akram's name", kind: "company" }]
    }
    expect(Result.getOrThrow(encode(chart))).toBe([
      "flowchart TD",
      "  accTitle: Who owns it",
      "  akram[\"Faheem #quot;Akram#quot;\"]:::person",
      "  site{\"LabelsBank.com\"}",
      "  usps[\"USPS\"]:::agency@{ shape: bolt }",
      "  subgraph his[\"In Akram's name\"]",
      "    akram",
      "    site",
      "  end",
      "  akram -->|\"owns\"| site",
      "  site -.- usps",
      "  class L_akram_site_0 money",
      "  class his company"
    ].join("\n"))
  })

  it("won't write one id for two things, or a group inside itself", () => {
    expect(message({ title: "", nodes: [{ id: "a", label: "" }], edges: [], groups: [{ id: "a" }] })).toContain("\"a\" names two things")
    expect(message({ title: "", nodes: [], edges: [], groups: [{ id: "a", group: "b" }, { id: "b", group: "a" }] }))
      .toContain("sits inside itself")
  })
})

/** What the writer says in place of a text it can't write. */
const message = (chart: Flowchart.Model): string =>
  Result.match(encode(chart), { onFailure: (error) => error.message, onSuccess: () => "written" })

describe("writing an id", () => {
  /**
   * A diagram with the id in each place the writer puts a node's: its own line before its shape's bracket, a
   * group's list, both ends of a line, and a style.
   */
  const around = (id: string, shape: string | undefined): Flowchart.Model => ({
    title: "",
    layout: { type: "flow", direction: "right" },
    nodes: [{ id, label: "A", ...(shape === undefined ? {} : { shape }), group: "g", style: { fill: "#fff" } }, { id: "other", label: "B" }],
    edges: [{ from: id, to: "other" }, { from: "other", to: id, label: "back" }],
    groups: [{ id: "g", label: "G" }]
  })

  /** A shape for each character the writer puts straight after an id: `[`, `(`, `{` and `>`. */
  const SHAPES = [undefined, "rounded", "diam", "odd"]

  /**
   * Ids Mermaid's grammar reads as one name. The first fifteen hold the characters its lexer takes inside a
   * name beside letters and digits. Then a colon first, a number, a `v`, which is also a direction, a dash and
   * a dot inside, a letter outside ASCII, `default`, which is a word of `linkStyle`, a word that only starts
   * with `end`, and `x` and `o`, which are also a line's ends.
   */
  const NAMED = [
    "a\"b", "a#b", "a:b", "a%b", "a&b", "a'b", "a,b", "a\\b", "a$b", "a`b", "a*b", "a/b", "a!b", "a?b", "a+b",
    ":a", "1", "v", "a-b", "a.b", "Öl", "default", "endless", "x", "o", "xo"
  ]

  it.each(NAMED)("writes %s wherever a node's id goes and reads it back", (id) => {
    for (const shape of SHAPES) {
      const diagram = around(id, shape)
      const text = Result.getOrThrow(encode(diagram))
      expect(read(text)).toEqual(diagram)
    }
  })

  /** The same for a group's id, which a subgraph's first line, a `class` line, a style and a line's end each hold. */
  const grouped = (id: string): Flowchart.Model => ({
    title: "",
    layout: { type: "flow", direction: "right" },
    nodes: [{ id: "a", label: "A", group: id }],
    edges: [{ from: "a", to: id }, { from: id, to: "a" }],
    groups: [{ id, label: "G", kind: "k", style: { fill: "#fff" } }]
  })

  it.each(NAMED.filter((id) => id !== "a,b" && id !== "default"))("writes %s wherever a group's id goes and reads it back", (id) => {
    const text = Result.getOrThrow(encode(grouped(id)))
    expect(read(text)).toEqual(grouped(id))
  })

  const UNNAMED: ReadonlyArray<readonly [id: string, line: string]> = [
    ["end", "end --> b"],
    ["end.a", "end.a --> b"],
    ["1end", "1end --> b"],
    ["éend", "éend --> b"],
    ["a:end", "a:end --> b"],
    ["href", "href --> b"],
    ["call", "call --> b"],
    ["1call", "1call --> b"],
    ["accDescr", "accDescr{\"A\"}"],
    ["subgraph", "subgraph --> b"],
    ["style", "style --> b"],
    ["a@b", "a@b --> b"],
    ["%%a", "%%a[\"A\"]"],
    ["%%", "%%[\"A\"]"],
    ["\"a", "\"a --> b"],
    ["x--y", "x--y[\"A\"]"],
    ["a--b", "a--b[\"A\"]"],
    ["a=b", "a=b --> b"],
    ["a;b", "a;b[\"A\"]"],
    ["a|b", "a|b --> b"],
    ["a~b", "a~b --> b"],
    ["two words", "two words --> b"],
    [" a", " a --> b"],
    ["1accTitle", "a --> 1accTitle\n  :b[\"A\"]"]
  ]

  it.each(UNNAMED)("won't write %s, which Mermaid doesn't read as a node's name in %s", (id, line) => {
    const decoded = decode(`flowchart LR\n  ${line}\n`)
    expect(Result.isFailure(decoded) || !decoded.success.nodes.some((n) => n.id === id)).toBe(true)
    expect(message({ title: "", nodes: [{ id, label: "A" }], edges: [] })).toContain(`Mermaid can't name "${id}"`)
    expect(message({ title: "", nodes: [], edges: [], groups: [{ id, label: "A" }] })).toContain(`Mermaid can't name "${id}"`)
  })

  it("won't write a group's id with a comma or the word default, which a subgraph's first line doesn't take", () => {
    for (const id of ["a,b", "default"]) {
      expect(Result.isFailure(decode(`flowchart LR\n  subgraph ${id}["G"]\n  end\n`))).toBe(true)
      expect(message({ title: "", nodes: [], edges: [], groups: [{ id, label: "G" }] })).toContain(`Mermaid can't name "${id}"`)
    }
  })

  it("won't give a kind or a link to an id with a comma, where Mermaid reads the comma as the end of an id", () => {
    const decoded = read("flowchart LR\n  a,b[\"A\"]:::k\n  click a,b href \"https://example.com\"\n")
    expect(decoded.nodes.find((n) => n.id === "a,b")?.kind).toBeUndefined()
    expect(message({ title: "", nodes: [{ id: "a,b", label: "A", kind: "k" }], edges: [] })).toContain("Mermaid can't give \"a,b\" a kind or a link")
    expect(message({ title: "", nodes: [{ id: "a,b", label: "A", link: "https://example.com" }], edges: [] })).toContain("Mermaid can't give \"a,b\" a kind or a link")
  })
})

const between = (minimum: number, maximum: number) => Schema.Int.check(Schema.isBetween({ minimum, maximum }))

const Words = Schema.Literals([
  "", "Shipper", "LabelsBank.com", "pays $2 a label", "He said \"hi\"", "a | b", "#1 <b> `x`", "`ticked`",
  "one\ntwo", "a;b & c", "50% %% off", "end", "x --> y", "[box]", "(round)", "#quot; #35;", "::: no class", " spaced ", "`"
])

const Chart = Schema.Struct({
  title: Schema.Literals(["", "Who owns it", "LabelsBank: \"the site\" & #1 %%"]),
  direction: Schema.Literals(["right", "down"]),
  // A stem for each node's id. The last fourteen end in the characters Mermaid takes in a name beside letters and digits.
  ids: Schema.Literals([
    "n", "labels-bank", "usps.gov", "_x", "Öl", "o", "x",
    "a\"", "a#", "a:", "a%", "a&", "a'", "a\\", "a$", "a`", "a*", "a/", "a!", "a?", "a+"
  ]),
  nodes: Schema.Array(Schema.Struct({
    label: Words,
    shape: Schema.Literals(["", "diam", "circle", "cyl", "odd", "trap-t", "doc", "bolt", "sm-circ"]),
    kind: Schema.Literals(["", "person", "money"]),
    home: between(-1, 2)
  })).check(Schema.isBetweenLength(1, 7)),
  edges: Schema.Array(Schema.Struct({
    from: between(0, 6),
    to: between(0, 6),
    label: Words,
    line: Schema.Literals(["", "dashed"]),
    arrow: Schema.Literals(["", "none", "both"]),
    kind: Schema.Literals(["", "money", "talk"])
  })).check(Schema.isBetweenLength(0, 9)),
  groups: Schema.Array(Schema.Struct({ nest: between(-1, 1), label: Words, kind: Schema.Literals(["", "company"]) }))
    .check(Schema.isBetweenLength(0, 3))
})

const chartOf = (chart: typeof Chart.Type): Flowchart.Model => {
  const id = (index: number): string => `${chart.ids}${index}`
  const groups = chart.groups.map((group, index): Flowchart.Group => ({
    id: `g${index}`,
    label: group.label,
    ...(group.kind === "" ? {} : { kind: group.kind }),
    ...(group.nest >= 0 && group.nest < index ? { group: `g${group.nest}` } : {})
  }))
  return {
    title: chart.title,
    layout: { type: "flow", direction: chart.direction },
    nodes: chart.nodes.map((node, index) => ({
      id: id(index),
      label: node.label,
      ...(node.shape === "" ? {} : { shape: node.shape }),
      ...(node.kind === "" ? {} : { kind: node.kind }),
      ...(node.home >= 0 && node.home < groups.length ? { group: `g${node.home}` } : {})
    })),
    edges: chart.edges.map((edge) => ({
      from: id(edge.from % chart.nodes.length),
      to: id(edge.to % chart.nodes.length),
      ...(edge.label === "" ? {} : { label: edge.label }),
      ...(edge.line === "" ? {} : { line: edge.line }),
      ...(edge.arrow === "" ? {} : { arrow: edge.arrow }),
      ...(edge.kind === "" ? {} : { kind: edge.kind })
    })),
    ...(groups.length === 0 ? {} : { groups })
  }
}

/** Each label's runs, as a node drawn with it alone draws them, by the label: the round trip reads the same few often. */
const runsByLabel = new Map<string, string | undefined>()

/**
 * A label as the runs a reader sees, its ends trimmed as Mermaid shows it: the words a node with that label alone
 * draws, which any diagram draws, where the diagram round it may be one no layout draws, such as one with a loop.
 * A label that draws no words is none, as a blank one is.
 */
const runs = (text: string | undefined): string | undefined => {
  if (text === undefined || text.trim() === "") return undefined
  const label = text.trim()
  if (runsByLabel.has(label)) return runsByLabel.get(label)
  const lines = pictureOf(drawn({ title: "", nodes: [{ id: "a", label }], edges: [] })).marks.find((mark) => mark.id === "node:a:label")?.words?.lines
  const words = lines === undefined || lines.every((line) => line.runs.length === 0) ? undefined : JSON.stringify(lines.map((line) => line.runs))
  runsByLabel.set(label, words)
  return words
}

/** The diagram with each label as the runs a reader sees, its ends trimmed as Mermaid shows it. */
const runsOf = (diagram: Flowchart.Model): unknown => ({
  ...diagram,
  title: diagram.title,
  nodes: diagram.nodes.map((node) => ({ ...node, label: runs(node.label) })),
  edges: diagram.edges.map((edge) => ({ ...edge, label: runs(edge.label) })),
  groups: diagram.groups?.map((group) => ({ ...group, label: runs(group.label) }))
})

const byId = (groups: ReadonlyArray<Flowchart.Group> | undefined) => [...(groups ?? [])].sort((a, b) => a.id.localeCompare(b.id))

describe("writing what the reader keeps", () => {
  it("writes thick, invisible and long lines, x and o ends, styles and links so they read back the same", () => {
    const text = `flowchart LR
  a ==> b
  a ~~~ c
  a ---->|long| d
  a --x e
  f o--o g
  h -..-> i
  j x-.-x k
  style a fill:#f00,stroke-width:4px
  linkStyle 0 stroke:#00f
  click b href "https://example.com/a_b#c" "Go _there_"`
    const once = read(text)
    const again = read(Result.getOrThrow(encode(once)))
    expect(again).toEqual(once)
  })
})

describe("round trip", () => {
  it("writes a `#` and a backtick a label draws as Mermaid's codes, so a label that draws `#35;` or a backtick reads back as it was", () => {
    // Each label escapes its `#` or backtick, so it draws them as written: "#35;", and "`ticked`" with its backticks. Written
    // to Mermaid as they are, "#35;" would read as the code for "#", "`ticked`" as the words "ticked" set as code, and a lone
    // backtick as a text Mermaid can't read.
    const drawsAs = (label: string): string => (JSON.parse(runs(label) ?? "[]") as ReadonlyArray<ReadonlyArray<{ text: string }>>).flat().map((run) => run.text).join("")
    const labels = ["\\#35;", "\\#quot; and \\#35;", "\\`ticked\\`", "\\`"]
    expect(labels.map(drawsAs)).toEqual(["#35;", "#quot; and #35;", "`ticked`", "`"])
    for (const label of labels) {
      const diagram: Flowchart.Model = { title: "", nodes: [{ id: "a", label }, { id: "b", label: "b", group: "g" }], edges: [{ from: "a", to: "b", label }], groups: [{ id: "g", label }] }
      const again = Result.getOrThrow(decode(Result.getOrThrow(encode(diagram))))
      expect([again.nodes[0]?.label, again.edges[0]?.label, again.groups?.[0]?.label]).toEqual([label, label, label])
    }
  })

  it("writes a label that draws nothing, such as a lone backtick, as a blank Mermaid reads, on a node, a line and a group", () => {
    // A backtick opens code that nothing closes, and `**` or `<b></b>` bold around nothing: each draws no words, as a
    // blank label draws none. Written as the words it draws, each was `""`, which Mermaid's grammar refuses.
    for (const label of ["`", "``", "**", "<b></b>"]) {
      expect(runs(label)).toBe(runs(""))
      const diagram: Flowchart.Model = {
        title: "",
        layout: { type: "flow", direction: "right" },
        nodes: [{ id: "a", label }, { id: "b", label: "b", group: "g" }],
        edges: [{ from: "a", to: "b", label }],
        groups: [{ id: "g", label }]
      }
      const written = Result.getOrThrow(encode(diagram))
      expect(written).not.toContain('""')
      const again = Result.getOrThrow(decode(written))
      expect(runsOf(again)).toEqual(runsOf(diagram))
    }
  })

  it.prop("reads back every diagram it writes, the same", { chart: Chart }, ({ chart }) => {
    const diagram = chartOf(chart)
    const again = Result.getOrThrow(decode(Result.getOrThrow(encode(diagram))))
    expect(runsOf({ ...again, groups: byId(again.groups) })).toEqual(runsOf({ ...diagram, groups: byId(diagram.groups) }))
  })
})
