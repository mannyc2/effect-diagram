import { describe, expect, it } from "@effect/vitest"
import * as Grammar from "effect-diagram/Grammar"
import * as Kit from "effect-diagram/kit/Mermaid"
import * as Mermaid from "effect-diagram/Mermaid"
import type * as Problem from "effect-diagram/Problem"
import * as Testing from "effect-diagram/testing"
import * as Types from "effect-diagram/Types"
import { mermaid as agentflow } from "effect-diagram/types/agentflow/mermaid"
import { mermaid as block } from "effect-diagram/types/block/mermaid"
import { mermaid as c4 } from "effect-diagram/types/c4/mermaid"
import { mermaid as classDiagram } from "effect-diagram/types/class/mermaid"
import { mermaid as er } from "effect-diagram/types/er/mermaid"
import { mermaid as flowchart } from "effect-diagram/types/flowchart/mermaid"
import { mermaid as gitgraph } from "effect-diagram/types/gitgraph/mermaid"
import { mermaid as requirement } from "effect-diagram/types/requirement/mermaid"
import { mermaid as sequence } from "effect-diagram/types/sequence/mermaid"
import { mermaid as state } from "effect-diagram/types/state/mermaid"
import { mermaid as usecase } from "effect-diagram/types/usecase/mermaid"
import { mermaid as xychart } from "effect-diagram/types/xychart/mermaid"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Formatter from "effect/Formatter"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { examples, grammar, ID, mermaid } from "./toy-mermaid.ts"
import { example, type Model, Toy } from "./toy.ts"

const read = (text: string, options?: Parameters<ReturnType<typeof Mermaid.read>>[1]) =>
  Mermaid.read([mermaid])(text, options)
const ok = <M>(
  text: string,
  codecs: ReadonlyArray<Mermaid.Codec<M>> = [mermaid] as ReadonlyArray<Mermaid.Codec<any>>
) => {
  const r = Mermaid.read(codecs)(text)
  if (Result.isFailure(r)) throw new Error(Formatter.format(r.failure.reason))
  return r.success
}
const reasonOf = (text: string, options?: Parameters<typeof read>[1]) => {
  const r = read(text, options)
  if (Result.isSuccess(r)) throw new Error("read")
  return r.failure.reason
}
/** Why a read failed: text it could not read, or a model the type refused. */
const { $is: reasonIs } = /*#__PURE__*/ Data.taggedEnum<Problem.DiagramError["reason"]>()
const isUnreadable = /*#__PURE__*/ reasonIs("Unreadable")
const isInvalid = /*#__PURE__*/ reasonIs("Invalid")
const messages = (problems: ReadonlyArray<Problem.Problem>) => Array.map(problems, (p) => p.message)

const ofFailure = (text: string) => {
  const reason = reasonOf(text)
  if (!isUnreadable(reason)) throw new Error(reason._tag)
  return reason.problems
}

const decodeMermaid = Schema.decodeResult(mermaid.codec)
const encodeMermaid = Schema.encodeUnknownResult(mermaid.codec)

describe("Mermaid", () => {
  it.effect("the corpus law holds on every toy example, through Mermaid.read dispatch", () =>
    Testing.corpus(mermaid, examples))

  it.effect("the corpus law names each example that does not hold, and fails a codec whose keyword is not the text's", () =>
    Effect.gen(function*() {
      const dangling = [...examples, { name: "dangling", text: "toy\n  a --> b" }]
      const failure = yield* Effect.flip(Testing.corpus(mermaid, dangling))
      expect(failure.counterexample).toEqual({ name: "dangling", text: "toy\n  a --> b" })
      expect(failure.message).toMatch(/^does not read: dangling-ref at \/edges\/a->b\/from/)
      const renamed = Mermaid.make(Toy, { ...grammar, keyword: "toys", aliases: [] })
      const none = yield* Effect.exit(Testing.corpus(renamed, examples))
      expect(Exit.isFailure(none) && none.cause.reasons.length).toBe(examples.length)
    }))

  it("dispatches by keyword or alias among several codecs, and refuses a text none takes", () => {
    const plain = Mermaid.make(Toy, {
      keyword: "plain",
      expects: "a node",
      lines: Kit.lines,
      statements: [Grammar.of(Toy).add("nodes", Grammar.name(ID))]
    })
    expect(ok("plain\n  a\n  b", [plain, mermaid]).model).toEqual({ nodes: [{ id: "a" }, { id: "b" }], edges: [] })
    expect(ok("%% first\n\ntoy-beta\n  node a", [plain, mermaid])).toMatchObject({
      type: "toy",
      model: { nodes: [{ id: "a" }] }
    })
    const anyCase = Mermaid.make(Toy, { ...grammar, ignoreCase: true })
    expect(ok("TOY\n  NODE a", [anyCase]).model).toEqual({ nodes: [{ id: "a" }], edges: [] })
    const refused = Mermaid.read([plain, mermaid])("%% a comment\ngraph TD\n  a --> b")
    expect(Result.isFailure(refused) && refused.failure.reason).toMatchObject({
      _tag: "Unreadable",
      problems: [{
        code: "syntax",
        message: "no reader here takes graph",
        span: { line: 2, column: 1, endLine: 2, endColumn: 9 }
      }]
    })
    expect(reasonOf("  \n")).toMatchObject({ problems: [{ message: "the text names no diagram type" }] })
  })

  it("dispatches a list by the codecs it holds at each read(codecs), changed in place or not", () => {
    const codecs: Array<Mermaid.Codec<any>> = [flowchart]
    const before = Mermaid.read(codecs)
    expect(Result.isFailure(before("toy\n"))).toBe(true)
    codecs[0] = mermaid
    expect(Result.getOrThrow(Mermaid.read(codecs)("toy\n")).type).toBe("toy")
    expect(Result.getOrThrow(before("flowchart LR\n a --> b\n")).type).toBe("flowchart")
    codecs.unshift({ ...flowchart, keyword: "toy", keywords: ["toy"] })
    expect(Result.getOrThrow(Mermaid.read(codecs)("toy\n a --> b\n")).type).toBe("flowchart")
  })

  it("finds the first word past front matter and directives, and hands the reader the whole text", () => {
    const seen: Array<string> = []
    const held: Mermaid.Codec<any> = {
      ...flowchart,
      parseBody: (text, budget) => {
        seen.push(text)
        return flowchart.parseBody(text, budget)
      }
    }
    const texts = Array.map([
      "\n\n",
      "---\r\ntitle: T\r\n---\r\n",
      "---\ndescription: |\n  toy\n  ---\n---\n",
      "%%{init: {\n\"a\": 1\n}}%%\n%% toy\n",
      "---\ntitle: T\n---\n%%{wrap}%%\n\n"
    ], (head) => `${head}flowchart LR\n a --> b\n`)
    for (const text of texts) expect(Mermaid.read([held])(text)).toEqual(flowchart.parseBody(text))
    expect(seen).toEqual(texts)
    // With no word to pick a reader, the front matter's and directives' own errors are the failure's.
    expect(messages(ofFailure("---\n- a\n---\n%%{init: 3}%%\n"))).toEqual([
      "the front matter must be a YAML mapping",
      "the init directive must be a YAML mapping"
    ])
    expect(messages(ofFailure("---\n- a\n---\nnope\n"))).toEqual(["no reader here takes nope"])
    expect(ofFailure("---\ntitle: T\n---")).toMatchObject([
      { message: "the text names no diagram type", span: { line: 1, column: 1, endLine: 1, endColumn: 1 } }
    ])
  })

  it("reads %%{init}%% and %%{wrap}%% after the front matter's config and blames directive unread keys on the directive", () => {
    const seen: Array<readonly [string, unknown]> = []
    const recorded = (name: string, kept = false): Kit.Setting => ({
      read: (m, value) => (seen.push([name, value]), kept ? m : undefined)
    })
    const recording = Mermaid.make(Toy, {
      ...grammar,
      config: {
        section: "toy",
        keys: { a: recorded("toy.a", true), b: recorded("toy.b", true) },
        top: { theme: recorded("theme"), wrap: recorded("wrap") }
      }
    })
    const text =
      "---\nconfig:\n  toy:\n    a: 1\n    b: 2\n---\n%%{init: {'toy': {'b': 3}, 'theme': 'dark'}}%%\n%%{wrap}%%\n%%{other: x}%%\ntoy\n  node a"
    const { problems } = ok(text, [recording])
    expect(seen).toEqual([
      ["toy.a", 1],
      ["toy.b", 2],
      ["toy.b", 3],
      ["theme", "dark"],
      ["wrap", true]
    ])
    expect(Array.map(problems, (p) => [p.code, p.message, p.span?.line])).toEqual([
      ["lossy", "the other directive is not kept", 9],
      ["lossy", "the init directive's theme is not kept", 7],
      ["lossy", "the wrap directive is not kept", 8]
    ])
    expect(reasonOf("%%{init: [unclosed}%%\ntoy\n  node a")).toMatchObject({
      _tag: "Unreadable",
      problems: [{ code: "syntax", span: { line: 1 } }]
    })
    expect(
      Array.map(ok("%%{init: {'theme': 'dark'}}%%\ntoy\n  node a").problems, (p) => [p.code, p.message, p.span?.line])
    )
      .toEqual([["lossy", "the init directive is not kept", 1]])
    expect(
      Array.map(ok("%%{init: {'toy': {'b': 3}, 'theme': 'dark'}}%%\ntoy\n  node a", [recording]).problems, (p) => [
        p.code,
        p.message,
        p.span?.line
      ])
    ).toEqual([["lossy", "the init directive's theme is not kept", 1]])
  })

  it("supports multi-line %%{init}%% directives and rejects non-record or unclosed directive payloads", () => {
    const multi = "%%{init: {\n  'theme': 'dark',\n  'flowchart': { 'curve': 'linear' }\n}}%%\nflowchart LR\n  a --> b"
    const r = ok(multi, [flowchart])
    expect(r.model).toMatchObject({ layout: { direction: "LR", routes: "straight" } })
    expect(Array.map(r.problems, (p) => [p.code, p.message, p.span?.line, p.span?.endLine])).toEqual([
      ["lossy", "the init directive's theme is not kept", 1, 4]
    ])
    expect(reasonOf("%%{init: [1, 2, 3]}%%\ntoy\n  node a")).toMatchObject({
      _tag: "Unreadable",
      problems: [{ code: "syntax", message: "the init directive must be a YAML mapping", span: { line: 1 } }]
    })
    expect(reasonOf("%%{init: {\n  'theme': 'dark'\ntoy\n  node a")).toMatchObject({
      _tag: "Unreadable",
      problems: [{ code: "syntax", message: "the directive is not closed", span: { line: 1 } }]
    })
  })

  it("handles empty front matter, --- inside YAML block scalars, non-record YAML, numeric/boolean title & accDescr precedence", () => {
    expect(ok("---\n---\ntoy\n  node a").model).toEqual({ nodes: [{ id: "a" }], edges: [] })
    expect(reasonOf("---\n---")).toMatchObject({ _tag: "Unreadable", problems: [{ code: "syntax" }] })
    const scalarBlock = "---\ndescription: |\n  above\n  ---\n  below\n---\nflowchart LR\n  a --> b"
    expect(ok(scalarBlock, [flowchart]).model).toMatchObject({ description: "above\n---\nbelow" })
    expect(reasonOf("---\n- a\n- b\n---\ntoy\n  node a")).toMatchObject({
      _tag: "Unreadable",
      problems: [{ code: "syntax", message: "the front matter must be a YAML mapping", span: { line: 1, endLine: 4 } }]
    })
    expect(ok("---\ntitle: 2024\ndescription: true\n---\nflowchart LR\n  a --> b", [flowchart]).model).toMatchObject({
      title: "2024",
      description: "true"
    })
    expect(
      ok("---\ndescription: from front\n---\nflowchart LR\n  accDescr: from body\n  a --> b", [flowchart]).model
    ).toMatchObject({ description: "from body" })
  })

  it("prevents __proto__ prototype mutation in front matter and directives (S3)", () => {
    const r = ok(
      "---\nconfig:\n  __proto__:\n    polluted: true\n---\n%%{init: {'__proto__': {'evil': 1}}}%%\ntoy\n  node a"
    )
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined()
    expect(({} as Record<string, unknown>)["evil"]).toBeUndefined()
    expect((r.model as Record<string, unknown>)["polluted"]).toBeUndefined()
  })

  it("decodes entities safely without Object.prototype lookup or RangeError (S4), and flags malformed styleOf entries", () => {
    const fc = ok(
      "flowchart LR\n  a[\"#constructor; #99999999; #55296; #quot;\"]\n  style a fill!,stroke:#333",
      [flowchart]
    )
    expect(fc.model).toMatchObject({
      nodes: [{ id: "a", label: "#constructor; #99999999; #55296; \"" }],
      look: { rules: [{ when: { ids: ["nodes/a"] }, set: { stroke: "#333" } }] }
    })
    expect(Array.map(fc.problems, (p) => p.message)).toEqual(["the style \"fill!\" is not kept"])
    const seq = ok("sequenceDiagram\n  Alice->>Bob: #constructor; #99999999; #x110000; #hearts;", [sequence])
    expect(seq.model).toMatchObject({
      steps: [{ type: "message", text: "#constructor; #99999999; #x110000; ♥" }]
    })
  })

  it("preserves valid escapes when folding multi-line quoted YAML values (foldQuoted)", () => {
    const text = "---\ntitle: \"Say \\\"hi\\\"\\\\n\\u0041\nnext line\"\n---\ntoy\n  node a"
    expect(ok(text).model).toMatchObject({ title: "Say \"hi\"\\nA next line" })
  })
})

describe("Mermaid", () => {
  it("fixes state multi-line note indentation (#2) and gitGraph front matter round-trip (#3)", () => {
    const s = ok("stateDiagram-v2\n  s1\n  note right of s1\n    line one\n    line two\n  end note", [state])
    const writtenState = Mermaid.write(state)(s.model as Parameters<ReturnType<typeof Mermaid.write<any>>>[0])
    expect(writtenState.problems).toEqual([])
    expect(writtenState.text).toContain("  note right of s1\n    line one\n    line two\n  end note")
    expect(ok(writtenState.text, [state]).model).toEqual(s.model)

    const gg = ok(
      "---\nconfig:\n  gitGraph:\n    mainBranchName: trunk\n---\ngitGraph\n  commit\n  branch feat\n  checkout trunk\n  commit",
      [gitgraph]
    )
    const writtenGg = Mermaid.write(gitgraph)(gg.model as Parameters<ReturnType<typeof Mermaid.write<any>>>[0])
    expect(writtenGg.problems).toEqual([])
    expect(ok(writtenGg.text, [gitgraph]).model).toEqual(gg.model)
  })

  it("preserves source spans on deferred-build Mermaid readers (#1)", () => {
    const spanOf = (codec: Mermaid.Codec<any>, text: string) => {
      const r = Mermaid.read([codec])(text)
      if (Result.isSuccess(r) || !isInvalid(r.failure.reason)) return undefined
      return r.failure.reason.problems[0]?.span?.line
    }
    expect(spanOf(requirement, "requirementDiagram\n  requirement r1 {\n    id: 1\n  }\n  r1 - satisfies -> ghost"))
      .toBe(5)
    expect(spanOf(c4, "C4Context\n  Person(u, \"User\")\n  Rel(u, missing, \"uses\")")).toBe(3)
    expect(spanOf(xychart, "xychart-beta\n  x-axis [a, a]\n  bar [1, 2]")).toBe(2)
    expect(spanOf(er, "erDiagram\n  subgraph g\n    a\n  end\n  subgraph g\n    b\n  end\n  c ||--|| c : self"))
      .toBeUndefined()
    // Verify remaining deferred codecs record spans (and handle escaped quotes / braces cleanly).
    expect(ok("flowchart LR\n  a[\"ok \\\"q\\\"\"] --> b", [flowchart]).problems).toEqual([])
    expect(ok("agentflow-beta LR\n  a --> b", [agentflow]).problems).toEqual([])
    expect(ok("block\n  a b", [block]).problems).toEqual([])
    expect(ok("classDiagram\n  class A {\n    +int x\n  }", [classDiagram]).problems).toEqual([])
    expect(ok("erDiagram\n  A ||--o{ B : \"a \\\"{b}\\\"\"", [er]).problems).toEqual([])
    expect(ok("stateDiagram-v2\n  s1 : \"a %% b\"", [state]).model).toMatchObject({
      states: [{ id: "s1", label: "a %% b" }]
    })
    expect(ok("usecase-beta\n  actor u\n  go(\"Go\")\n  u --> go", [usecase]).problems).toEqual([])
  })

  it("reports one lossy problem per unread branch, and the core takes title (the text's own wins)", () => {
    expect(messages(ok(examples[2]?.text ?? "").problems)).toEqual(["front matter config is not kept"])
    expect(ok(examples[2]?.text ?? "").model).toMatchObject({ title: "From front" })
    expect(ok(examples[3]?.text ?? "").model).toMatchObject({ title: "Kept" })
    const { model, problems } = ok(
      "---\ndescription: d\nlayout:\n  direction: LR\nlook:\n  name: x\n---\ntoy\n  node a"
    )
    expect(model).toEqual({ nodes: [{ id: "a" }], edges: [] })
    expect(messages(problems)).toEqual([
      "front matter description is not kept",
      "front matter layout is not kept",
      "front matter look is not kept"
    ])
  })

  it("retries a refused front matter once with quoted values folded (s3-5), else reports it with its span", () => {
    expect(ok(examples[6]?.text ?? "").model).toMatchObject({ title: "A title that runs on" })
    expect(reasonOf("---\ntitle: [unclosed\n---\ntoy\n  node a")).toMatchObject({
      _tag: "Unreadable",
      problems: [{ code: "syntax", span: { line: 1, column: 1, endLine: 3, endColumn: 4 } }]
    })
  })

  it.each([
    "classDiagram\n  A <|-- B",
    "pie\n  \"a\" : 1",
    "quadrantChart\n  A: [0.3, 0.6]",
    "xychart-beta\n  bar [1, 2]",
    "gitGraph\n  commit id: \"a\"",
    "kanban\n  todo[Todo]\n    a[Task]",
    "packet-beta\n  0-15: \"Source\"",
    "block-beta\n  a b",
    "C4Context\n  Person(p, \"User\")",
    "architecture-beta\n  service db(database)[DB]",
    "radar-beta\n  axis a, b\n  curve c{1,2}",
    "sankey-beta\n  a,b,3",
    "treemap-beta\n  \"a\"\n    \"b\": 3"
  ])("reads the same with a `;`, a comment or both at the end of its last line: %j", (text) => {
    for (const end of [";", " %% note", "; %% note"]) {
      expect(ok(text + end, Types.all).model).toEqual(ok(text, Types.all).model)
    }
  })

  it.each([
    ["erDiagram", "A ||--o{ B : has"],
    ["kanban", "todo[Todo]"],
    ["usecase-beta", "actor A"],
    ["mindmap", "root"],
    ["timeline LR", "2001 : a"],
    ["stateDiagram-v2", "a --> b"],
    ["pie title Pets", "\"a\" : 1"]
  ])("reads the same with a comment, a `;` or both after its first line's words: %s", (first, line) => {
    const plain = ok(`${first}\n  ${line}`, Types.all).model
    for (const end of [" %% note", ";", "; %% note", ";;"]) {
      expect(ok(`${first}${end}\n  ${line}`, Types.all).model).toEqual(plain)
    }
  })

  it("reads a flowchart's label that ends in a `\\`, and writes it so that it reads back", () => {
    const nodes = [{ id: "a", label: "C:\\" }, { id: "b", label: "two\nlines \\ here" }]
    const { model, problems } = ok("flowchart LR\n  a[\"C:\\\"]\n  b[\"two\nlines \\ here\"]\n", [flowchart])
    expect([model.nodes, problems]).toEqual([nodes, []])
    const back = Mermaid.write(flowchart)(model)
    expect(back.problems).toEqual([])
    expect(ok(back.text, [flowchart]).model.nodes).toEqual(nodes)
  })

  it("reads a flowchart written on one line, and past a `;` with nothing before it", () => {
    const plain = ok("graph TD\n  a --> b\n  b --> c", Types.all).model
    for (
      const same of ["graph TD; a --> b; b --> c;", "graph TD;a-->b;b-->c", "graph TD\n  a --> b;\n  ;\n  ;b --> c"]
    ) {
      expect(ok(same, Types.all).model).toEqual(plain)
    }
    // A fault on such a line is told where it stands, not at the line's start.
    const refused = Mermaid.read(Types.all)("graph TD; a --> b; c --")
    expect(Result.isFailure(refused) && refused.failure.problems[0]?.span).toMatchObject({ line: 1, column: 11 })
  })

  it("takes a directive after a line's words as one on its own line, but none in quotes or in a comment", () => {
    const dark = "%%{init: {'theme': 'dark'}}%%"
    const alone = ok(`${dark}\nstateDiagram-v2\n  a --> b`, Types.all)
    const beside = ok(`stateDiagram-v2 ${dark}\n  a --> b`, Types.all)
    expect([beside.model, messages(beside.problems)]).toEqual([alone.model, messages(alone.problems)])
    expect(beside.problems[0]?.span).toMatchObject({ line: 1, column: 17 })
    expect(ok(`pie\n  "a ${dark}" : 1`, Types.all).model).toMatchObject({ slices: [{ label: `a ${dark}` }] })
    expect(ok(`pie\n  "a" : 1 %% not ${dark}`, Types.all).problems).toEqual([])
  })

  it("reads a line that ends in very many `;` as soon as any", () => {
    const end = Array.join(Array.makeBy(50_000, () => " ;"), "")
    const { model } = ok(`erDiagram\n  A ||--o{ B : has${end}`, Types.all)
    expect(model).toMatchObject({ relationships: [{ label: "has" }] })
  })

  it("keeps a `;` that is a word of the line, and quotes a line that does not read as it is written", () => {
    expect(ok("timeline\n  2002 : LinkedIn;", Types.all).model).toMatchObject({ periods: [{ events: ["LinkedIn;"] }] })
    const refused = Mermaid.read(Types.all)("pie\n  slices %% note;")
    expect(Result.isFailure(refused) && refused.failure.message).toContain("does not read: slices %% note;")
  })

  it("fails too-large past maxSource before parsing, and past maxParts after", () => {
    expect(reasonOf("toy\n  node a", { budget: { maxSource: 5 } })).toEqual(
      expect.objectContaining({ _tag: "TooLarge", limit: "source", max: 5, actual: 12 })
    )
    // A type's own reader keeps the budget too, called without the dispatch.
    expect(Result.getFailure(mermaid.parseBody("toy\n  node a", { maxSource: 5 }))).toMatchObject({
      value: { reason: { _tag: "TooLarge", limit: "source", max: 5, actual: 12 } }
    })
    expect(reasonOf("toy\n  node a\n  node b\n  a --> b", { budget: { maxParts: 2 } })).toEqual(
      expect.objectContaining({ _tag: "TooLarge", limit: "parts", max: 2, actual: 3 })
    )
  })

  it("gives a check problem the span of the line that made its part; text errors make the read Unreadable", () => {
    expect(reasonOf("toy\n  node a\n  node a\n  a --> b")).toMatchObject({
      _tag: "Invalid",
      problems: [
        { code: "duplicate-id", span: { line: 3, column: 3, endLine: 3, endColumn: 9 } },
        { code: "dangling-ref", span: { line: 4, column: 3, endLine: 4, endColumn: 10 } }
      ]
    })
    expect(reasonOf("toy\n  node a \"open\n  a ->> a")).toMatchObject({
      _tag: "Unreadable",
      problems: [{ code: "syntax", message: `line 2: does not read: node a "open; expected ${grammar.expects}` }]
    })
    const both = reasonOf("toy\n  group g\n  a --> b")
    expect(isUnreadable(both) && Array.map(both.problems, (p) => [p.code, p.span?.line])).toEqual([
      ["syntax", 2],
      ["dangling-ref", 3],
      ["dangling-ref", 3]
    ])
  })

  it("writes front matter (what the config keys write), and reports lossy and unsupported", () => {
    expect(Mermaid.write(mermaid)(example)).toEqual({
      text:
        "toy\n  title Review\n  group work \"Work\"\n    node draft \"Draft\"\n    node review \"Review\" after draft\n  end\n  node done\n  note n1 \"two steps\" on draft\n  draft --> review : submit\n  work --> done as ship\n",
      problems: []
    })
    const fronted = Mermaid.make(Toy, {
      ...grammar,
      config: { section: "toy", keys: { compact: { read: (m) => m, write: () => true } } }
    })
    expect(Mermaid.write(fronted)({ nodes: [{ id: "a" }], edges: [] }).text).toBe(
      "---\nconfig:\n  toy:\n    compact: true\n---\ntoy\n  node a\n"
    )
    const odd: Model = {
      nodes: [{ id: "a" }, { id: "title" }],
      edges: [{ from: "title", to: "a" }],
      groups: [{ id: "inner", parent: "outer" }, { id: "outer" }]
    }
    const lost = (model: Model) => Array.map(Mermaid.write(mermaid)(model).problems, (p) => [p.severity, p.message])
    // The edge reads as a title, and the groups are written as a tree, in its order.
    expect(lost(odd)).toEqual([
      ["info", "/edges/title->a is not kept"],
      ["info", "/groups/inner is not kept"],
      ["info", "the text adds {\"id\":\"inner\",\"parent\":\"outer\"} at /groups"],
      ["info", "the text adds \"--> a\" at /title"]
    ])
    expect(lost({ ...odd, edges: [{ from: "a", to: "a", label: "two\nlines" }] })).toEqual([
      ["error", `Mermaid would not read this back: line 9: does not read: lines; expected ${grammar.expects}`]
    ])
    // A copy of a codec is the codec: it writes and reads as the one `Mermaid.make` made (PAT-19, no hidden table).
    const copy: Mermaid.Codec<Model> = { ...mermaid }
    expect(Mermaid.write(copy)(example)).toEqual(Mermaid.write(mermaid)(example))
    const text = Mermaid.write(mermaid)(example).text
    expect(Mermaid.read([copy])(text)).toEqual(Mermaid.read([mermaid])(text))
  })

  it("is a Schema codec: decoding reads and checks, encoding writes, and a failure carries the problems' messages", () => {
    const text = Mermaid.write(mermaid)(example).text
    expect(decodeMermaid(text)).toEqual(Result.succeed(example))
    expect(encodeMermaid(example)).toEqual(Result.succeed(text))
    const bad = decodeMermaid("toy\n  a --> b")
    expect(Result.isFailure(bad) && bad.failure.message).toMatch(/b names no part|names nothing|a/)
    const refused = encodeMermaid({
      nodes: [{ id: "a" }],
      edges: [{ from: "a", to: "a", label: "two\nlines" }]
    })
    expect(Result.isFailure(refused) && refused.failure.message).toContain(
      "Mermaid would not read this back: line 4: does not read: lines"
    )
  })
})

describe("Mermaid: what no line of the text says", () => {
  it("gives a check problem of a key all front matter has the front matter's span, and of another field none", () => {
    expect(reasonOf("---\ntitle: { a: 1 }\n---\ntoy\n  node a")).toMatchObject({
      _tag: "Invalid",
      problems: [{ at: "/title", span: { line: 1, column: 1, endLine: 3, endColumn: 4 } }]
    })
    const extra: Grammar.Statement = { line: { re: "extra" }, read: (_, cx) => void (cx.model["extra"] = 1) }
    const wider = Mermaid.make(Toy, { ...grammar, statements: [...grammar.statements, extra] })
    expect(ok("---\ntitle: T\n---\ntoy\n  node a\n  extra", [wider]).problems).toEqual([
      expect.not.objectContaining({ span: expect.anything() })
    ])
  })

  it("writes what is no model as the type's first word alone, and says that it reads back as another", () => {
    const { problems, text } = mermaid.printBody(JSON.parse("null"))
    expect(text).toBe("toy\n")
    expect(Array.map(problems, (p) => p.code)).toEqual(["lossy"])
  })
})
