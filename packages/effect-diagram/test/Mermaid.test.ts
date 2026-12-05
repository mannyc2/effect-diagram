import { describe, expect, it } from "@effect/vitest"
import * as Grammar from "effect-diagram/Grammar"
import * as Mermaid from "effect-diagram/Mermaid"
import type * as Problem from "effect-diagram/Problem"
import * as Testing from "effect-diagram/testing"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { examples, grammar, mermaid } from "./toy-mermaid.ts"
import { example, type Model, Toy } from "./toy.ts"

const read = (text: string, options?: Parameters<ReturnType<typeof Mermaid.read>>[1]) =>
  Mermaid.read([mermaid])(text, options)
const ok = (text: string, codecs: ReadonlyArray<Mermaid.Codec<Model>> = [mermaid]) => {
  const r = Mermaid.read(codecs)(text)
  if (Result.isFailure(r)) throw new Error(JSON.stringify(r.failure.reason))
  return r.success
}
const reasonOf = (text: string, options?: Parameters<typeof read>[1]) => {
  const r = read(text, options)
  if (Result.isSuccess(r)) throw new Error("read")
  return r.failure.reason
}
const messages = (problems: ReadonlyArray<Problem.Problem>) => problems.map((p) => p.message)

describe("Mermaid", () => {
  it.effect("the corpus law holds on every toy example, through Mermaid.read dispatch", () =>
    Effect.gen(function*() {
      const result = yield* Testing.corpus(mermaid, examples)
      expect(result).toEqual({ law: "corpus", ok: true, held: examples.length, total: examples.length })
    }))

  it.effect("the corpus law counts what does not hold, and fails a codec whose keyword is not the text's", () =>
    Effect.gen(function*() {
      const result = yield* Testing.corpus(mermaid, [...examples, { name: "dangling", text: "toy\n  a --> b" }])
      expect([result.ok, result.held, result.total]).toEqual([false, examples.length, examples.length + 1])
      expect(result.message).toMatch(/^does not read: dangling-ref at \/edges\/a->b\/from/)
      const renamed = Mermaid.make(Toy, Grammar.make({ ...grammar, keyword: "toys", aliases: [] }))
      expect((yield* Testing.corpus(renamed, examples)).held).toBe(0)
    }))

  it("dispatches by keyword or alias among several codecs, and refuses a text none takes", () => {
    const plain = Mermaid.make(
      Toy,
      Grammar.make<Model>({
        keyword: "plain",
        empty: () => ({ nodes: [], edges: [] }),
        patterns: [{ pattern: "plain", slots: {}, read: (m) => m }, {
          pattern: "{id:Id}",
          slots: {},
          read: (m, v) => ({ ...m, nodes: [...m.nodes, { id: String(v["id"]) }] })
        }]
      })
    )
    expect(ok("plain\n  a\n  b", [plain, mermaid]).model).toEqual({ nodes: [{ id: "a" }, { id: "b" }], edges: [] })
    expect(ok("%% first\n\ntoy-beta\n  node a", [plain, mermaid])).toMatchObject({
      type: "toy",
      model: { nodes: [{ id: "a" }] }
    })
    const anyCase = Mermaid.make(Toy, Grammar.make({ ...grammar, ignoreCase: true }))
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

  it("merges %%{init}%% and %%{wrap}%% into front matter config, later over earlier; other directives are lossy", () => {
    const seen: Array<readonly [string, unknown]> = []
    const recording = Mermaid.make(
      Toy,
      Grammar.make({
        ...grammar,
        readFront: (m, path, value) => (seen.push([path, value]), path.startsWith("config.toy") ? m : undefined)
      })
    )
    const text =
      "---\nconfig:\n  toy:\n    a: 1\n    b: 2\n---\n%%{init: {'toy': {'b': 3}, 'theme': 'dark'}}%%\n%%{wrap}%%\n%%{other: x}%%\ntoy\n  node a"
    const { problems } = ok(text, [recording])
    expect(seen).toEqual([["config.toy.a", 1], ["config.toy.b", 3], ["config.theme", "dark"], ["config.wrap", true]])
    expect(problems.map((p) => [p.code, p.message, p.span?.line])).toEqual([
      ["lossy", "the other directive is not kept", 9],
      ["lossy", "front matter config.theme is not kept", 1],
      ["lossy", "front matter config.wrap is not kept", 1]
    ])
    expect(reasonOf("%%{init: [unclosed}%%\ntoy\n  node a")).toMatchObject({
      _tag: "Unreadable",
      problems: [{ code: "syntax", span: { line: 1 } }]
    })
    // With no front matter, an unkept directive names itself rather than "front matter config".
    expect(ok("%%{init: {'theme': 'dark'}}%%\ntoy\n  node a").problems.map((p) => [p.code, p.message, p.span?.line]))
      .toEqual([["lossy", "the init directive is not kept", 1]])
    expect(
      ok("%%{init: {'toy': {'b': 3}, 'theme': 'dark'}}%%\ntoy\n  node a", [recording]).problems.map((p) => [
        p.code,
        p.message,
        p.span?.line
      ])
    ).toEqual([["lossy", "the init directive's theme is not kept", 1]])
  })

  it("reports one lossy problem per unread branch, and the core takes title (the text's own wins)", () => {
    expect(messages(ok(examples[2]?.text ?? "").problems)).toEqual(["front matter config is not kept"])
    expect(ok(examples[2]?.text ?? "").model).toMatchObject({ title: "From front" })
    expect(ok(examples[3]?.text ?? "").model).toMatchObject({ title: "Kept" })
    // The toy has no description, layout or look: each is lossy, not an unknown field.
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

  it("fails too-large past maxSource before parsing, and past maxParts after", () => {
    expect(reasonOf("toy\n  node a", { budget: { maxSource: 5 } })).toEqual(
      expect.objectContaining({ _tag: "TooLarge", limit: "source", max: 5, actual: 12 })
    )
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
      problems: [{ code: "syntax", message: "line 2: node a does not read: \"open\n  a ->> a" }]
    })
    const both = reasonOf("toy\n  group g\n  a --> b")
    expect(both._tag === "Unreadable" && both.problems.map((p) => [p.code, p.span?.line])).toEqual([
      ["syntax", 2],
      ["dangling-ref", 3],
      ["dangling-ref", 3]
    ])
  })

  it("writes front matter (layout, look and writeFront), and reports lossy and unsupported", () => {
    expect(Mermaid.write(mermaid)(example)).toEqual({
      text:
        "toy\n  title Review\n  group work \"Work\"\n  end\n  node draft \"Draft\" in work\n  node review \"Review\" in work after draft\n  node done\n  draft --> review : submit\n  work --> done as ship\n  note n1 \"two steps\" on draft\n",
      problems: []
    })
    const fronted = Mermaid.make(
      Toy,
      Grammar.make({ ...grammar, writeFront: () => ({ config: { toy: { compact: true } } }) })
    )
    expect(Mermaid.write(fronted)({ nodes: [{ id: "a" }], edges: [] }).text).toBe(
      "---\nconfig:\n  toy:\n    compact: true\n---\ntoy\n  node a\n"
    )
    const odd: Model = {
      nodes: [{ id: "a" }, { id: "title" }],
      edges: [{ from: "title", to: "a" }, { from: "a", to: "a", label: "two\nlines" }],
      groups: [{ id: "inner", parent: "outer" }, { id: "outer" }]
    }
    expect(Mermaid.write(mermaid)(odd).problems.map((p) => [p.code, p.severity, p.message])).toEqual([
      ["lossy", "info", "groups are written as a tree, in its order"],
      ["unsupported", "error", "an edge from title reads as a title line"],
      ["unsupported", "error", "Mermaid would not read this back: line 10: does not read: lines"]
    ])
    const stranger: Mermaid.Codec<Model> = { ...mermaid }
    expect(Mermaid.write(stranger)(example).problems.map((p) => p.code)).toEqual(["unsupported"])
  })

  it("is a Schema codec: decoding reads and checks, encoding writes, and a failure carries the problems' messages", () => {
    const text = Mermaid.write(mermaid)(example).text
    expect(Schema.decodeResult(mermaid.codec)(text)).toEqual(Result.succeed(example))
    expect(Schema.encodeUnknownResult(mermaid.codec)(example)).toEqual(Result.succeed(text))
    const bad = Schema.decodeResult(mermaid.codec)("toy\n  a --> b")
    expect(Result.isFailure(bad) && bad.failure.message).toMatch(/b names no part|names nothing|a/)
    const refused = Schema.encodeUnknownResult(mermaid.codec)({
      nodes: [{ id: "title" }],
      edges: [{ from: "title", to: "title" }]
    })
    expect(Result.isFailure(refused) && refused.failure.message).toContain("an edge from title reads as a title line")
  })
})
