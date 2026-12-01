/**
 * A picture's description as a still board writes it and an SVG's `<desc>` says it (src/internal/text/Description.ts):
 * the part of Markdown the types write their descriptions in, each heading, paragraph, list and table written as the
 * page's own elements, so a screen reader hears the words and not the signs that mark them up, and said as plain words.
 */
import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { readdirSync } from "node:fs"
import { Board } from "effect-diagram/board"
import { corpus } from "./harness.ts"
import { renderMermaid } from "./reading.ts"
import { blocksOf, descOf } from "./said.ts"

/** An element as the board writes one: its tag, its children, and its attributes. */
const el = (tag: string, children: ReadonlyArray<Board.Child>, attrs: Readonly<Record<string, string>> = {}): Board.Element => ({ tag, attrs, children })

/** Words the Markdown marks strong. */
const strong = (text: string): Board.Element => el("strong", [text])

/** A list's item, with the lists under it. */
const li = (text: string, ...lists: ReadonlyArray<Board.Element>): Board.Element => el("li", [text, ...lists])

/** Each string the elements hold, in order: a heading's, a paragraph's, each item's and each cell's, and the strong among them. */
const textsOf = (children: ReadonlyArray<Board.Child>): ReadonlyArray<string> =>
  children.flatMap((child) => (typeof child === "string" ? [child] : Board.isOwn(child) ? [] : textsOf(child.children)))

/** An element's words: its strings and its strong words run together, and each element in it apart. */
const wordsIn = (child: Board.Child): string =>
  typeof child === "string" ? child : Board.isOwn(child) ? "" : child.tag === "strong" ? textsOf(child.children).join("") : ` ${child.children.map(wordsIn).join("")} `

/** Every word the elements hold, in order, one space between. */
const wordsOf = (blocks: ReadonlyArray<Board.Child>): string => blocks.map(wordsIn).join(" ").replace(/\s+/g, " ").trim()

/** A description's words with its marks taken out: a heading's signs, a list's dashes and numbers, a table's pipes and rule, and `**`. */
const unmarked = (text: string): string =>
  text
    .split("\n")
    .filter((line) => !/^\|[\s|:-]+\|$/.test(line))
    .map((line) => (/^\|.*\|$/.test(line) ? line.replace(/(?<!\\)\|/g, " ").replaceAll("\\|", "|") : line.replace(/^#{1,6} /, "").replace(/^ *(-|\d+\.) /, "")))
    .join(" ")
    .replaceAll("**", "")
    .replace(/\s+/g, " ")
    .trim()

describe("a description as a still board writes it and `<desc>` says it", () => {
  it("writes a heading by its level, from `h3`, a paragraph of the lines between blank ones, and the words `**` marks strong", () => {
    expect(blocksOf("# Pets\n\nA pie chart of 3 slices,\n6 in all.\n\n**Agent flow**\n\nA **bold** move")).toEqual([
      el("h3", ["Pets"]),
      el("p", ["A pie chart of 3 slices,\n6 in all."]),
      el("p", [strong("Agent flow")]),
      el("p", ["A ", strong("bold"), " move"])
    ])
    expect(blocksOf("## Go to work")).toEqual([el("h4", ["Go to work"])])
  })

  it("keeps a `**` with no other after it as the text's own, and leaves out a block with no words, such as an empty title's", () => {
    expect(blocksOf("2 ** 3")).toEqual([el("p", ["2 ** 3"])])
    expect(blocksOf("****\n\n1 columns.")).toEqual([el("p", ["1 columns."])])
    expect(blocksOf("")).toEqual([])
  })

  it("writes a list's items, each with the items indented under it by two spaces a level, and a line that isn't an item as more of the item before it", () => {
    expect(blocksOf("- Origins\n  - Long history\n    - Tony Buzan\n  - On effectiveness\nand features\n- Tools\n\n- ID to D")).toEqual([
      el("ul", [li("Origins", el("ul", [li("Long history", el("ul", [li("Tony Buzan")])), li("On effectiveness\nand features")])), li("Tools")]),
      // A blank line ends a list, so the next starts another.
      el("ul", [li("ID to D")])
    ])
    // An item's own spaces after its dash aren't its words.
    expect(blocksOf("-     (arrow down)")).toEqual([el("ul", [li("(arrow down)")])])
  })

  it("writes a numbered list from the number its first item is written with, each item with the items under it, and a list of the other kind after it as a list of its own", () => {
    expect(blocksOf("1. Pay\n2. Ship\n   - by truck\n- Done\n\n3. Settle")).toEqual([
      el("ol", [li("Pay"), li("Ship", el("ul", [li("by truck")]))]),
      // A dash after a number starts another list, as a number after a dash does.
      el("ul", [li("Done")]),
      el("ol", [li("Settle")], { start: "3" })
    ])
    expect(blocksOf("- Done\n1. Pay")).toEqual([el("ul", [li("Done")]), el("ol", [li("Pay")])])
    // A number with no full stop and space after it is a paragraph's words.
    expect(blocksOf("2024 was a year.\n1.5 kg")).toEqual([el("p", ["2024 was a year.\n1.5 kg"])])
  })

  it("says a numbered list's items with their numbers, as plain words, so the words read again say the same", () => {
    const words = descOf("Steps:\n1. Pay\n2. Ship\n   - by truck")
    expect(words).toBe(["Steps:", "1. Pay", "2. Ship", "by truck"].join("\n\n"))
    expect(descOf(words)).toBe(words)
  })

  it("writes a table's head and rows, with its rule left out and an escaped pipe a cell's own", () => {
    expect(blocksOf("| Slice | Value |\n| --- | --- |\n| Dogs \\| cats | 386 |\n| Fish | 85 |")).toEqual([
      el("table", [
        el("thead", [el("tr", [el("th", ["Slice"]), el("th", ["Value"])])]),
        el("tbody", [el("tr", [el("td", ["Dogs | cats"]), el("td", ["386"])]), el("tr", [el("td", ["Fish"]), el("td", ["85"])])])
      ])
    ])
  })

  it("says a description as plain words in an SVG's `<desc>`: each block, each item of a list with the items under it after it, and each row of a table, cell by cell after its column's head, an empty one left out, a paragraph each", () => {
    const text = "# Pets\n\nA pie chart of 3 slices,\n6 in all.\n\n**Agent flow**\n\n- Origins\n  - Long history\n- Tools\n\n| Slice | Value |\n| --- | --- |\n| Dogs \\| cats | 386 |\n| Fish | |"
    const said = ["Pets", "A pie chart of 3 slices,\n6 in all.", "Agent flow", "Origins", "Long history", "Tools", "Slice: Dogs | cats; Value: 386", "Slice: Fish"]
    expect(descOf(text)).toBe(said.join("\n\n"))
    expect(descOf("")).toBe("")
  })

  it("says plain words as they are, so an SVG read back and written again holds the same `<desc>`, though a `**` stands alone in two of its paragraphs", () => {
    const words = descOf("- bigbank-api*** x8\n- bigbank-db** x1")
    expect(words).toBe("bigbank-api*** x8\n\nbigbank-db** x1")
    expect(descOf(words)).toBe(words)
  })

  it("writes every documented example's description with all its words and no mark of Markdown left in them", () => {
    let read = 0
    const kinds = new Set<string>()
    for (const file of readdirSync(new URL("./corpus/", import.meta.url)).filter((name) => name.endsWith("-docs.json")).sort()) {
      const kind = file.slice(0, -"-docs.json".length)
      for (const text of corpus(kind)) {
        const parsed = renderMermaid(text)
        if (Result.isFailure(parsed)) continue
        const description = parsed.success.type.draw(parsed.success.model).description
        if (description === undefined) continue
        const blocks = blocksOf(description)
        // A `**` with no other is a text's own, as in C4's "bigbank-api*** x8", so both sides leave every one out to compare.
        expect(wordsOf(blocks).replaceAll("**", ""), `${kind}: ${description}`).toBe(unmarked(description))
        expect(textsOf(blocks).filter((each) => each.split("**").length > 2), kind).toEqual([])
        const lines = blocks.flatMap((block) => (typeof block !== "string" && !Board.isOwn(block) && block.tag === "p" ? textsOf(block.children) : [])).flatMap((each) => each.split("\n"))
        expect(lines.filter((line) => /^(#{1,6} | *- | *\d+\. |\|)/.test(line)), kind).toEqual([])
        // As plain words, none of them is marked either.
        const words = descOf(description)
        expect(words.split("\n").filter((line) => /^(#{1,6} | *- |\|)/.test(line) || line.split("**").length > 2), kind).toEqual([])
        expect(descOf(words), kind).toBe(words)
        read++
        kinds.add(kind)
      }
    }
    expect(read).toBeGreaterThan(300)
    expect(kinds.size).toBeGreaterThan(25)
  })
})
