/** The pieces of a line: what each reads into its fields, and what it writes back of them. */
import * as Grammar from "@effect-diagram/grammar/Grammar"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as String from "effect/String"
import { form, ID, id, read, REST, toy, WORD, write } from "./fixtures.ts"

/** What a line of one piece reads into a part, and what it says of a line it can not take. */
const taken = (piece: Grammar.Piece, text: string) => {
  const part: Grammar.Fields = {}
  const got = read(form([{ line: piece, read: (groups, cx) => piece.read(part, groups, cx) }]), text)
  return { part, problems: Array.map(got.problems, (p) => p.message) }
}
/** What a piece writes of a part, `undefined` when the part gives it nothing. */
const wrote = (piece: Grammar.Piece, part: Grammar.Fields): string | undefined => {
  let out: string | undefined
  write(form([{ line: piece, read: () => {}, write: (to) => void (out = piece.write(part, to)) }]), {})
  return out
}

describe("text", () => {
  const plain = Grammar.text("label", REST)
  const dashed = Grammar.text("label", REST, "-")

  it("reads its words without the spaces round them", () => {
    expect(taken(Grammar.line`[${plain}]`, "[  a b  ]").part).toEqual({ label: "a b" })
  })

  it("writes the field as it was", () => {
    expect([wrote(plain, { label: "a b" }), wrote(plain, {})]).toEqual(["a b", undefined])
  })

  it("leaves the field out for the word that stands for none, and writes that word for none", () => {
    const quoted: Grammar.As = { re: "-|\\w+", read: (s) => (s === "-" ? "" : s), write: (s) => s }
    const piece = Grammar.text("label", quoted, "-")
    expect([taken(piece, "-").part, taken(piece, "a").part]).toEqual([{}, { label: "a" }])
    expect(wrote(piece, {})).toBe("-")
  })

  it("keeps an empty text read where no word stands for none", () => {
    expect(taken(Grammar.line`[${plain}]`, "[]").part).toEqual({ label: "" })
  })

  it("writes nothing for no text where the word for none is empty", () => {
    expect([wrote(Grammar.text("label", REST, ""), {}), wrote(dashed, {})]).toEqual([undefined, "-"])
  })
})

describe("num and written", () => {
  const size = Grammar.num("size", "a size")

  it("reads a number", () => {
    expect([taken(size, "2.50").part, taken(size, "1e3").part]).toEqual([{ size: 2.5 }, { size: 1000 }])
  })

  for (const word of ["big", "Infinity", "NaN"]) {
    it(`says that "${word}" is no number, and leaves the field`, () => {
      expect(taken(size, word)).toEqual({ part: {}, problems: [`line 2: a size is a number: ${word}`] })
    })
  }

  it("writes a number, 0 too, and nothing for none", () => {
    expect([wrote(size, { size: 0 }), wrote(size, { size: -2.5 }), wrote(size, {})]).toEqual(["0", "-2.5", undefined])
  })

  const plain: ReadonlyArray<readonly [number, string]> = [
    [100, "100"],
    [0.5, "0.5"],
    [1e-7, "0.0000001"],
    [-2.5e-7, "-0.00000025"],
    [1e20, "100000000000000000000"],
    [1e21, "1000000000000000000000"],
    [-1.5e22, "-15000000000000000000000"]
  ]
  for (const [value, text] of plain) {
    it(`writes ${value} without an exponent`, () => {
      expect(Grammar.written(value)).toBe(text)
    })
  }
})

describe("list", () => {
  const tags = Grammar.list("tags", ",", { re: "[^,]*", read: String.toUpperCase, write: String.toLowerCase })
  const both = Grammar.list("after", "&", WORD)

  it("reads each item through its reader, the empty ones dropped", () => {
    expect(taken(tags, "a,, b ,c,").part).toEqual({ tags: ["A", "B", "C"] })
  })

  it("leaves the field out when every item is empty", () => {
    expect(taken(tags, " , ,").part).toEqual({})
  })

  it("writes commas after their items, another separator between spaces", () => {
    expect(wrote(tags, { tags: ["A", "B"] })).toBe("a, b")
    expect(wrote(both, { after: ["a", "b"] })).toBe("a & b")
  })

  it("writes nothing for no list or an empty one", () => {
    expect([wrote(tags, {}), wrote(tags, { tags: [] }), wrote(tags, { tags: "a" })]).toEqual([
      undefined,
      undefined,
      undefined
    ])
  })
})

describe("words", () => {
  const arrows = Grammar.words("kind", [["line", "-"], ["arrow", "->", "to"], ["long", "-->"]])

  it("reads any of a value's words, the longest that fits", () => {
    const kinds = Array.map(["-", "->", "to", "-->"], (w) => taken(arrows, w).part["kind"])
    expect(kinds).toEqual(["line", "arrow", "arrow", "long"])
  })

  it("reads a word in any case in a form that ignores case", () => {
    const loose = form([{ line: arrows, read: (got, cx) => arrows.read(cx.model, got, cx) }], { ignoreCase: true })
    expect(read(loose, "TO").model["kind"]).toBe("arrow")
  })

  it("writes the first word of a value unless another is named", () => {
    expect(wrote(arrows, { kind: "arrow" })).toBe("->")
    const second = Grammar.words("kind", [["arrow", "->", "to"], ["line", "-"]], 1)
    expect([wrote(second, { kind: "arrow" }), wrote(second, { kind: "line" })]).toEqual(["to", "-"])
  })

  it("writes nothing for a value it has no word for", () => {
    expect(wrote(arrows, { kind: "dots" })).toBeUndefined()
  })

  it("reads a word that means the field is left out, and writes it for none", () => {
    const thick = Grammar.words("thick", [[undefined, "thin"], [true, "thick"]])
    expect(taken(thick, "thin").part).toStrictEqual({})
    expect(wrote(thick, {})).toBe("thin")
  })

  it("keeps the first value of a word said twice", () => {
    expect(taken(Grammar.words("kind", [[1, "same"], [2, "Same"]]), "same").part).toEqual({ kind: 1 })
  })

  it("takes a word of letters whole, not the start of a longer one", () => {
    const opt = Grammar.words("kind", [["o", "opt"]])
    const got = form([toy.add("nodes", Grammar.line`${Grammar.some(Grammar.words("label", [["one", "opt"]]))} ${id}`)])
    expect(read(got, "opt a").problems).toEqual([])
    expect(read(got, "optb").problems).toHaveLength(1)
    expect(taken(opt, "option").problems).toHaveLength(1)
  })

  it("is read by some, which writes and reads as it does", () => {
    const some = Grammar.some(arrows)
    expect([taken(some, "to").part, wrote(some, { kind: "long" })]).toEqual([{ kind: "arrow" }, "-->"])
  })
})

describe("choice and is", () => {
  const side = Grammar.choice("side", "a side", ["left", "right"])

  it("reads one of its values in any case, and writes it", () => {
    expect([taken(side, "RIGHT").part, wrote(side, { side: "right" }), wrote(side, {})]).toEqual([
      { side: "right" },
      "right",
      undefined
    ])
  })

  it("says which values there are for another word", () => {
    expect(taken(side, "up")).toEqual({ part: {}, problems: ["line 2: a side is left, right: up"] })
  })

  it("gives the fields of a line's kind, and writes only a part that has them all", () => {
    const linked = Grammar.line`${Grammar.is({ kind: "link", solid: true })}link`
    expect(taken(linked, "link").part).toEqual({ kind: "link", solid: true })
    expect(wrote(linked, { kind: "link", solid: true })).toBe("link")
    expect(wrote(linked, { kind: "link" })).toBeUndefined()
  })
})

describe("name and ref", () => {
  /** A name in quotes stands for the id made of its words. */
  const quoted: Grammar.Names = {
    re: "\"[^\"]*\"|\\w+",
    read: (s) =>
      String.startsWith(s, "\"")
        ? { id: String.replace(String.slice(s, 1, -1), / /g, "_"), label: String.slice(s, 1, -1) }
        : { id: s },
    write: (s) => s
  }

  it("reads an id and the label the name carries", () => {
    expect(taken(Grammar.name(quoted), "\"a b\"").part).toEqual({ id: "a_b", label: "a b" })
  })

  it("writes a part as its label when that reads back as its id", () => {
    const labelled = Grammar.name(quoted, true)
    expect(wrote(labelled, { id: "a_b", label: "a b" })).toBe("\"a b\"")
    expect(wrote(labelled, { id: "x", label: "a b" })).toBe("x")
    expect(wrote(labelled, { id: "x" })).toBe("x")
    expect(wrote(Grammar.name(quoted), { id: "a_b", label: "a b" })).toBe("a_b")
  })

  const after = Grammar.line`${id} after ${Grammar.ref("group", ID)}`

  it("reads another part's id and writes it", () => {
    expect([taken(after, "a after b").part, wrote(after, { id: "a", group: "b" })]).toEqual([
      { id: "a", group: "b" },
      "a after b"
    ])
    expect(wrote(Grammar.ref("group", ID), {})).toBeUndefined()
  })
})

describe("line", () => {
  const pair = Grammar.line`pair ${Grammar.text("a", WORD)}-->${Grammar.text("b", WORD)}`

  it("needs a space by a letter and none elsewhere", () => {
    expect([taken(pair, "pair x-->y").part, taken(pair, "pair   x  -->  y").part]).toEqual([
      { a: "x", b: "y" },
      { a: "x", b: "y" }
    ])
    expect(taken(pair, "pairx-->y").problems).toHaveLength(1)
  })

  it("takes any run of spaces for one of its own", () => {
    expect(taken(Grammar.line`end of ${id}`, "end    of   a").part).toEqual({ id: "a" })
  })

  it("lets spaces stand between two pieces", () => {
    const two = Grammar.line`${Grammar.text("a", { ...WORD, re: "\\d+" })}${
      Grammar.text("b", { ...WORD, re: "[a-z]+" })
    }`
    expect([taken(two, "1x").part, taken(two, "1 x").part]).toEqual([{ a: "1", b: "x" }, { a: "1", b: "x" }])
  })

  it("keeps a piece's alternatives together", () => {
    const either = Grammar.line`at ${Grammar.text("a", { ...WORD, re: "x|y" })} end`
    expect(taken(either, "at y end").part).toEqual({ a: "y" })
    expect(taken(either, "at x").problems).toHaveLength(1)
  })

  it("writes its text and pieces, and nothing at all when a piece has nothing", () => {
    expect([wrote(pair, { a: "x", b: "y" }), wrote(pair, { a: "x" })]).toEqual(["pair x-->y", undefined])
  })

  const some = Grammar.line`n ${id}${Grammar.opt` [${Grammar.text("label", WORD)}]`}${Grammar.opt` = ${
    Grammar.num("size", "a size")
  }`}`

  it("may leave out what is optional, and reads each part that stands", () => {
    expect([taken(some, "n a").part, taken(some, "n a = 2").part, taken(some, "n a [b] = 2").part]).toEqual([
      { id: "a" },
      { id: "a", size: 2 },
      { id: "a", label: "b", size: 2 }
    ])
  })

  it("writes an optional part only when the part has what it says", () => {
    expect([wrote(some, { id: "a" }), wrote(some, { id: "a", label: "b" })]).toEqual(["n a", "n a [b]"])
  })

  it("reads the pieces after one with groups of its own", () => {
    const odd = Grammar.line`${Grammar.text("a", { ...WORD, re: "(x)(y)" })} ${Grammar.text("b", WORD)}`
    // The first piece has three groups, its own two among them.
    expect(taken(Grammar.line`${odd}`, "xy z").part["a"]).toBe("xy")
  })
})

describe("the helpers of fields", () => {
  it("say a field's text, none for an unset one", () => {
    expect([Grammar.str(undefined), Grammar.str(0), Grammar.str("a")]).toEqual(["", "0", "a"])
  })

  it("say a part's id as text", () => {
    expect(Grammar.idOf({ id: 3 })).toBe("3")
  })

  it("number an id past those taken", () => {
    expect(Grammar.unique("a", () => false, "_")).toBe("a")
    expect(Grammar.unique("a", (x) => x === "a" || x === "a-2", "-")).toBe("a-3")
  })

  it("add each class once", () => {
    const part: Grammar.Fields = {}
    Grammar.classify(part, "a, b")
    Grammar.classify(part, "b  c")
    Grammar.classify(part, "")
    Grammar.classify(part, 4)
    expect(part).toEqual({ class: "a b c" })
  })

  it("merge a line's fields into a part: lists go on, records are joined, nothing unsaid is lost", () => {
    const part = { list: [1], style: { a: 1, b: 1 }, keep: "k", label: "old", class: "x" }
    Grammar.merge(part, { list: [2], style: { b: 2 }, keep: undefined, label: "new", class: "y" })
    expect(part).toEqual({ list: [1, 2], style: { a: 1, b: 2 }, keep: "k", label: "new", class: "x y" })
  })

  it("merge a value of another shape in the place of a record", () => {
    expect(Grammar.merge({ style: { a: 1 } }, { style: "bold" })).toEqual({ style: "bold" })
  })

  it("read an item as a list of one, and write none", () => {
    const item = Grammar.item("tags", WORD)
    expect([taken(item, "a").part, wrote(item, { tags: ["a"] })]).toEqual([{ tags: ["a"] }, undefined])
  })

  it("order words with the longer first", () => {
    expect(Array.sort(["a", "abc", "ab"], Grammar.longestFirst)).toEqual(["abc", "ab", "a"])
  })
})
