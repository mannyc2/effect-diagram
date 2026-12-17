/**
 * kit/Mermaid's quoting helpers (`replaceWith`, `unescape`, `unquote` with single quotes, `metaOf` with single quotes)
 * and its group blocks (`openGroup`, `closeOwner`): what each reads, and that the defaults read as they always have.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Grammar from "effect-diagram/Grammar"
import * as R from "effect-diagram/kit/Mermaid"

describe("kit/Mermaid text", () => {
  it("replaceWith: each match through the replacer, with its groups", () => {
    expect(R.replaceWith("a1b22", /(\d)(\d)?/g, (m, a = "", b = "") => `<${m}:${a}${b}>`)).toBe("a<1:1>b<22:22>")
    expect(R.replaceWith("none", /\d/g, () => "x")).toBe("none")
  })

  it("unescape: \\x as x, or as the table maps it; a \\ before a line break only with breaks", () => {
    expect(R.unescape("a\\\"b\\\\c")).toBe("a\"b\\c")
    expect(R.unescape("a\\nb\\tc", { n: "\n" })).toBe("a\nb" + "tc")
    expect(R.unescape("a\\\nb")).toBe("a\\\nb")
    expect(R.unescape("a\\\nb", {}, true)).toBe("a\nb")
  })

  it("unquote: double quotes by default, single ones as asked, escapes as asked", () => {
    expect(R.unquote("\"a\\\"b\"")).toBe("a\"b")
    expect(R.unquote("'a'")).toBe("'a'")
    expect(R.unquote("'it''s'", { single: "''" })).toBe("it's")
    expect(R.unquote("'it\\'s'", { single: "\\" })).toBe("it's")
    expect(R.unquote("\"a\\nb\"", { escapes: { n: "\n" } })).toBe("a\nb")
    expect(R.unquote("\"a\\nb\"", { escapes: false })).toBe("a\\nb")
    expect(R.unquote("bare")).toBe("bare")
    expect(R.unquote("\"")).toBe("\"")
  })

  it("metaOf: single-quoted values only when asked, '' a quote in them; double-quoted ones cleaned as before", () => {
    const t = "shape: rect, label: 'it''s, here', title: \"a#quot;b\""
    expect([...R.metaOf(t, { single: true })]).toEqual([["shape", "rect"], ["label", "it's, here"], ["title", "a\"b"]])
    expect(R.metaOf(t).get("label")).toBe("'it''s")
  })

  it("metaOf: commas inside \\\"-escaped double-quoted values do not split a pair", () => {
    const t = "label: \"a \\\"b, c\\\" d\", shape: rect"
    expect([...R.metaOf(t)]).toEqual([["label", "a \\\"b, c\\\" d"], ["shape", "rect"]])
    expect([...R.metaOf(t, { single: true })]).toEqual([["label", "a \\\"b, c\\\" d"], ["shape", "rect"]])
  })
})

type State = {
  readonly groups: Map<string, { readonly id: string; readonly parent?: string }>
  owner: Map<string, string>
}

describe("kit/Mermaid groups", () => {
  it("openGroup nests each group in the enclosing one, and closeOwner gives what it saw to it", () => {
    const spans = R.spans()
    const group: Grammar.Block<State, R.Group> = {
      open: R.rest<State, R.Group>("group", (s, t, cx) => {
        R.openGroup(cx, s.groups, t, (parent) => (parent === undefined ? { id: t } : { id: t, parent }), spans, t)
      }),
      close: "end",
      closed: R.closeOwner<State, R.Group>((s) => s.owner)
    }
    const node = R.stmt<State, R.Group>((_, t, cx) => void cx.scope.seen?.add(t))
    const g = Grammar.make<State, State, R.Group>({
      keyword: "groups",
      init: () => ({ groups: new Map(), owner: new Map() }),
      finish: (s) => s,
      header: R.header("groups"),
      patterns: [node],
      blocks: [group]
    })
    const { model, problems } = Grammar.read(g)("groups\ngroup a\n  x\n  group b\n    y\n  end\n  z\nend\nw")
    expect(problems).toEqual([])
    expect([...model.groups.values()]).toEqual([{ id: "a" }, { id: "b", parent: "a" }])
    expect([...model.owner]).toEqual([["y", "b"], ["x", "a"], ["z", "a"]])
  })
})
