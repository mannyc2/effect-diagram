/**
 * Mermaid syntax, lexing, attribute tag requoting, click URL sanitization, tokenizer table caching,
 * and Schema codec wrapping (consolidated from Jison, Tags, Tokenize, MermaidCodec, and Url tests).
 */
import { describe, expect, it } from "@effect/vitest"
import { Predicate, Result, Schema, type SchemaIssue } from "effect"
import { Problem } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { Flowchart, Pie } from "effect-diagram/types"
import { labelled, wordsOf } from "./labelled.ts"
import { renderMermaid } from "./reading.ts"

describe("a Jison lexer's rules, as a grammar runs them", () => {
  it("skips a match that starts with its rule's cut, doing nothing the rule does: a state named by a comment alone is no state", () => {
    const text = "stateDiagram-v2\nstate \"d\" as %%x\nB\n"
    expect(Result.map(Mermaid.State.decode(text), (model) => model.states.map((state) => state.id))).toEqual(Result.succeed(["B"]))
  })
})

describe("a tag with a quoted attribute in a label", () => {
  const TAG = "<b class=\"x\" id=\"y\">bold</b>"
  const read = labelled(TAG).filter(([, text]) => Result.isSuccess(renderMermaid(text)))

  it("is tried on nearly every type", () => {
    expect(read.length).toBeGreaterThanOrEqual(25)
  })

  it.each(read)("%s reads the label as one, where its quotes would have ended it", (_, text) => {
    const named = wordsOf(Result.getOrThrow(renderMermaid(text)).picture).filter((words) => words.includes("Name"))
    expect(named.length).toBeGreaterThan(0)
    for (const words of named) {
      expect(words.replace(/<[^>]*>/g, "")).toContain("Name bold")
      expect(words).not.toContain("\"")
    }
  })

  it("is requoted where an agent flow reads the text as it was written: its front matter, and a label's line that starts as a comment does", () => {
    const titled = Result.getOrThrow(Mermaid.Agentflow.decode(`---\ntitle: ${TAG}\n---\nagentflow-beta\n  a["A"]\n`))
    expect(titled.title).toBe("<b class='x' id='y'>bold</b>")
    const commented = Result.getOrThrow(Mermaid.Agentflow.decode(`agentflow-beta\n  a["one\n%% ${TAG}\ntwo"]\n`))
    expect(commented.steps.map((step) => step.label)).toEqual(["one\n%% <b class='x' id='y'>bold</b>\ntwo"])
  })

  it("keeps the line a problem quotes as the author wrote it", () => {
    const failed = Mermaid.Class.decode(`classDiagram\n  class A["${TAG}"] ]\n`)
    expect(Result.isFailure(failed) && failed.failure.problems[0]?.at?.source).toBe(`  class A["${TAG}"] ]`)
  })
})

describe("a tokenizer's kept table", () => {
  type Read = readonly [decode: (text: string) => Result.Result<unknown, unknown>, text: string, model: unknown]

  const TOKENIZERS: ReadonlyArray<readonly [string, Read, Read, Read]> = [
    [
      "Langium",
      [Mermaid.Cynefin.decode, "cynefin-beta\n  title Cynefin Framework\n\n  complex\n  complicated\n", { title: "Cynefin Framework", domains: [{ name: "complex", items: [] }, { name: "complicated", items: [] }], transitions: [] }],
      [Mermaid.Cynefin.decode, "cynefin-beta\n  clear\n  chaotic\n", { domains: [{ name: "clear", items: [] }, { name: "chaotic", items: [] }], transitions: [] }],
      [Mermaid.Railroad.decode, "railroad-ebnf-beta\nsign = \"+\" | \"-\" ;\n", { notation: "ebnf", rules: [{ name: "sign", definition: { type: "choice", alternatives: [{ type: "terminal", value: "+" }, { type: "terminal", value: "-" }] } }] }]
    ],
    [
      "OutlineTokens",
      [Mermaid.Packet.decode, "packet\ntitle UDP Packet\n+16: \"Source Port\"\n+16: \"Destination Port\"\n", { title: "UDP Packet", bitsPerRow: 32, showBits: true, bitOrder: "ascending", fields: [{ label: "Source Port", bits: 16 }, { label: "Destination Port", bits: 16 }] }],
      [Mermaid.Packet.decode, "packet\n+8: \"Flags\"\n", { title: "", bitsPerRow: 32, showBits: true, bitOrder: "ascending", fields: [{ label: "Flags", bits: 8 }] }],
      [Mermaid.TreeView.decode, "treeView-beta\n    \"packages\"\n        \"mermaid\"\n", { title: "", entries: [{ name: "packages", kind: "file", children: [{ name: "mermaid", kind: "file", children: [] }] }] }]
    ],
    [
      "chart/Tokens",
      [Mermaid.Pie.decode, "pie title Pets\n    \"Dogs\" : 386\n    \"Cats\" : 85\n", { title: "Pets", slices: [{ label: "Dogs", value: 386 }, { label: "Cats", value: 85 }] }],
      [Mermaid.Pie.decode, "pie\n    \"Rats\" : 15\n", { slices: [{ label: "Rats", value: 15 }] }],
      [Mermaid.Treemap.decode, "treemap-beta\n\"Category A\"\n    \"Item A1\": 10\n", { roots: [{ name: "Category A", children: [{ name: "Item A1", value: 10 }] }] }]
    ]
  ]

  const run = ([decode, text]: Read): Result.Result<unknown, unknown> => decode(text)

  for (const [name, first, again, other] of TOKENIZERS) {
    it(`${name}: reads a text the second time as the first, with the table made for it, and another kind's after it`, () => {
      expect(run(first)).toEqual(Result.succeed(first[2]))
      expect(run(first)).toEqual(Result.succeed(first[2]))
      expect(run(other)).toEqual(Result.succeed(other[2]))
    })

    it(`${name}: reads as it does alone after another kind and another text`, () => {
      expect(run(first)).toEqual(Result.succeed(first[2]))
      expect(run(other)).toEqual(Result.succeed(other[2]))
      expect(run(again)).toEqual(Result.succeed(again[2]))
      expect(run(other)).toEqual(Result.succeed(other[2]))
    })
  }
})

describe("a Mermaid grammar's codec", () => {
  const tagsOf = (issue: SchemaIssue.Issue): ReadonlyArray<string> => [
    issue._tag,
    ...(Predicate.hasProperty(issue, "issue") && Predicate.hasProperty(issue.issue, "_tag") ? tagsOf(issue.issue as SchemaIssue.Issue) : []),
    ...(issue._tag === "Composite" || issue._tag === "AnyOf" ? issue.issues.flatMap(tagsOf) : [])
  ]

  const pie = Mermaid.codec(Mermaid.Pie, Pie.Model)
  const flowchart = Mermaid.codec(Mermaid.Flowchart, Flowchart.Model)

  it("decodes a text to the model its reader reads, and encodes the model as its writer writes it", () => {
    const text = `pie title Pets\n    "Dogs" : 386\n    "Cats" : 85\n`
    const decoded = Schema.decodeResult(pie)(text)
    expect(decoded).toEqual(Mermaid.Pie.decode(text))
    if (Result.isSuccess(decoded)) expect(Schema.encodeResult(pie)(decoded.success)).toEqual(Mermaid.Pie.encode?.(decoded.success))
    expect(Result.isSuccess(decoded)).toBe(true)
  })

  it("fails a text its reader refuses with the reader's problems, which fromIssue gives back at their line and column", () => {
    const text = "pie title Pets\n    \"Dogs\" : -3\n"
    const read = Mermaid.Pie.decode(text)
    const decoded = Schema.decodeResult(pie)(text)
    expect(Result.isFailure(read) && Result.isFailure(decoded)).toBe(true)
    if (Result.isFailure(read) && Result.isFailure(decoded)) {
      expect(Problem.fromIssue(decoded.failure.issue)).toEqual(read.failure.problems)
      expect(read.failure.problems[0]?.at?.line).toBe(2)
    }
  })

  it("refuses to encode a model its writer can't say, as Forbidden, with the writer's problems", () => {
    const model: Flowchart.Model = { title: "", nodes: [{ id: "end", label: "End" }], edges: [] }
    const written = Mermaid.Flowchart.encode?.(model)
    const encoded = Schema.encodeUnknownResult(flowchart)(model)
    expect(written !== undefined && Result.isFailure(written) && Result.isFailure(encoded)).toBe(true)
    if (written !== undefined && Result.isFailure(written) && Result.isFailure(encoded)) {
      expect(tagsOf(encoded.failure.issue)).toContain("Forbidden")
      expect(Problem.fromIssue(encoded.failure.issue)).toEqual(written.failure.problems)
    }
  })
})

describe("a click's link", () => {
  const CASES: ReadonlyArray<readonly [input: string, link: string | undefined, note: string | undefined]> = [
    ["data:text/html,x", undefined, "The link on A is left out"],
    [" DATA:x", undefined, "The link on A is left out"],
    ["&#106avascript:alert(1)", ":alert(1)", undefined],
    ["&#106;avascript:alert(1)", undefined, "The link on A is left out"],
    ["&#47/x", undefined, 'The link "//x" is left out'],
    ["&#0;x:y", "&x:y", undefined],
    ["java&tab;script:alert(1)", undefined, "The link on A is left out"],
    ["java&newline;script:x", undefined, "The link on A is left out"],
    ["java\u200dscript:x", undefined, "The link on A is left out"],
    ["java\ufeffscript:x", undefined, "The link on A is left out"],
    ["java\u0085script:x", undefined, "The link on A is left out"],
    ["%6A%61vascript:x", undefined, "The link on A is left out"],
    ["%256A%2561vascript:x", undefined, "The link on A is left out"],
    ["%E0%A4%A", "%E0%A4%A", undefined],
    ["%E0%A4%Ajavascript:x", "%E0%A4%Ajavascript:x", undefined],
    ["%5c%6Ejavascript:x", undefined, "The link on A is left out"],
    ["\\njavascript:x", undefined, "The link on A is left out"],
    ["/a%5Cnb", "/ab", undefined],
    ["/a%2526tab;b", "/a%2526tab;b", undefined],
    ["%2526tab;javascript:x", undefined, "The link on A is left out"],
    ["&colon;x", ":x", undefined],
    ["javascript&colon;x", undefined, "The link on A is left out"],
    ["plain", "plain", undefined],
    ["a b", "a b", undefined],
    ["x/y?z=1", "x/y?z=1", undefined],
    ["/javascript:x", "/javascript:x", undefined],
    ["./a:b", "./a:b", undefined],
    ["//evil.org", undefined, 'The link "//evil.org" is left out'],
    ["https://example.org/a", "https://example.org/a", undefined],
    ["HTTPS://X.ORG\\a\\b", "https://x.org/a/b", undefined],
    ["https://EXAMPLE.org/A", "https://example.org/A", undefined],
    ["http://User@HOST.org:80/p", "http://User@HOST.org:80/p", undefined],
    ["http://a b", undefined, "The link on A is left out"],
    ["https://[::1", "https://[::1", undefined],
    ["ftp://X.ORG\\a", undefined, 'The link "ftp://X.ORG/a" is left out'],
    ["mailto:A@B.ORG\\x", "mailto:A@B.ORG/x", undefined],
    ["tel:12\\3", undefined, 'The link "tel:12/3" is left out']
  ]

  it.each(CASES)("%j is kept, blanked or left out as Mermaid sanitizes it", (input, link, note) => {
    const text = `flowchart LR\nA\nclick A href "${input}"`
    const read = Result.getOrThrow(Mermaid.Flowchart.read(text))
    const node = read.model.nodes.find((each) => each.id === "A")
    const found = read.notes.find((each) => each.path === "nodes[0].link")?.what
    expect({ link: node?.link, note: found }).toEqual({ link, note })
  })
})
