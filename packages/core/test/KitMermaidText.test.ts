/**
 * kit/Mermaid's quoting helpers (`replaceWith`, `unescape`, `unquote`, `metaOf`): what each reads.
 */
import * as K from "@effect-diagram/core/kit/Mermaid"
import { describe, expect, it } from "@effect/vitest"

describe("kit/Mermaid text", () => {
  it("replaceWith: each match through the replacer, with its groups", () => {
    expect(K.replaceWith("a1b22", /(\d)(\d)?/g, (m, a = "", b = "") => `<${m}:${a}${b}>`)).toBe("a<1:1>b<22:22>")
    expect(K.replaceWith("none", /\d/g, () => "x")).toBe("none")
  })

  it("clean: an entity by its name or its number, in tens or sixteens; one that names nothing stays", () => {
    expect(K.clean("#copy; #169; #xA9; #35;")).toBe("© © © #")
    expect(K.clean("#nope; #xD800; #1114112;")).toBe("#nope; #xD800; #1114112;")
    expect(K.cleanXml("&lt;b&gt; &#65; &65;")).toBe("<b> A &65;")
  })

  it("unescape: \\x as x, or as the table maps it; a \\ before a line break only with breaks", () => {
    expect(K.unescape("a\\\"b\\\\c")).toBe("a\"b\\c")
    expect(K.unescape("a\\nb\\tc", { n: "\n" })).toBe("a\nb" + "tc")
    expect(K.unescape("a\\\nb")).toBe("a\\\nb")
    expect(K.unescape("a\\\nb", {}, true)).toBe("a\nb")
  })

  it("unquote: double quotes, their escapes undone unless plain", () => {
    expect(K.unquote("\"a\\\"b\"")).toBe("a\"b")
    expect(K.unquote("'a'")).toBe("'a'")
    expect(K.unquote("\"a\\nb\"", true)).toBe("a\\nb")
    expect(K.unquote("bare")).toBe("bare")
    expect(K.unquote("\"")).toBe("\"")
  })

  it("metaOf: each value cleaned; commas inside \\\"-escaped double-quoted values do not split a pair", () => {
    expect([...K.metaOf("shape: rect, title: \"a#quot;b\"")]).toEqual([["shape", "rect"], ["title", "a\"b"]])
    const t = "label: \"a \\\"b, c\\\" d\", shape: rect"
    expect([...K.metaOf(t)]).toEqual([["label", "a \\\"b, c\\\" d"], ["shape", "rect"]])
  })
})
