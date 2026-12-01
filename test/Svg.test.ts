/**
 * `Svg.render` gives the same string for the same input: whatever was read, drawn or measured before it, since
 * the core's lazy tables and caches must not change a drawing.
 */
import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { type Mark, Paint, Svg } from "effect-diagram"
import type { Grammar } from "effect-diagram/mermaid"
import { corpus } from "./harness.ts"
import { GRAMMARS } from "./reading.ts"

/** The name of a type's corpus file, where it isn't the type's own. */
const CORPUS: Readonly<Record<string, string>> = { gitGraph: "git", quadrantChart: "quadrant", treeView: "treeview" }

describe("Svg.render", () => {
  it("draws each documented example of each type as the same string, read and drawn again in the other order", () => {
    // Each of Mermaid's grammars, which holds the type it reads into.
    const jobs: Array<Readonly<{ key: string; text: string; grammar: Grammar<unknown> }>> = []
    for (const grammar of GRAMMARS) {
      const name = grammar.type.name
      corpus(CORPUS[name] ?? name).forEach((text, index) => jobs.push({ key: `${name}#${index}`, text, grammar }))
    }
    const drawn = (order: typeof jobs) =>
      new Map(order.flatMap(({ key, text, grammar }) => {
        const read = grammar.decode(text)
        return Result.isSuccess(read) ? [[key, Svg.render(grammar.type.draw(read.success))] as const] : []
      }))
    const forward = drawn(jobs)
    const backward = drawn([...jobs].reverse())
    expect(forward.size).toBeGreaterThan(500)
    for (const [key, svg] of forward) expect(backward.get(key), key).toBe(svg)
  })
})

/** A box 200 by 100, with nothing in it but its title. */
const BOX: Mark.Picture = { title: "A box", width: 200, height: 100, marks: [] }

describe("Svg.render's words", () => {
  it("writes a picture's description in its `<desc>` as plain words, which a screen reader reads after its title, with none of the Markdown its type writes it in", () => {
    const svg = Svg.render({ ...BOX, description: "**A box**\n\n- Its lid & its base\n  - <the hinge>\n\n| Side | Long |\n| --- | --- |\n| Top | 200 |" })
    expect(/<desc id="ed-desc">([^<]*)<\/desc>/.exec(svg)?.[1]?.split("\n\n")).toEqual(["A box", "Its lid &amp; its base", "&lt;the hinge&gt;", "Side: Top; Long: 200"])
    expect(rootOf(svg)["aria-labelledby"]).toBe("ed-title ed-desc")
  })

  it("writes the rules that move a marching line's dashes only into a picture where a line marches, whatever its theme, and none into one where none does", () => {
    const line: Mark.Mark = { id: "a", role: "line", of: ["edges", 0], shape: { type: "path", segments: [["M", 0, 0], ["L", 40, 0]] }, stroke: "line" }
    for (const theme of ["auto", "light", "none"] as const) {
      expect([theme, Svg.render({ ...BOX, marks: [{ ...line, march: "slow" }] }, { theme }).includes(Paint.MARCH)]).toEqual([theme, true])
      expect([theme, Svg.render({ ...BOX, marks: [line] }, { theme }).includes("ed-march")]).toEqual([theme, false])
    }
  })
})

/** The root element's attributes, by name. */
const rootOf = (svg: string): Readonly<Record<string, string>> =>
  Object.fromEntries([...(/<svg ([^>]*)>/.exec(svg)?.[1] ?? "").matchAll(/([\w:-]+)="([^"]*)"/g)].map((match) => [match[1] ?? "", match[2] ?? ""]))

describe("Svg.render at a size", () => {
  it("is the picture's own size when none is given", () => {
    expect(rootOf(Svg.render(BOX))).toMatchObject({ width: "200", height: "100", viewBox: "0 0 200 100" })
  })

  it("keeps the drawing's shape at a width alone, or a height alone", () => {
    expect(rootOf(Svg.render(BOX, { size: { width: 400 } }))).toMatchObject({ width: "400", height: "200", viewBox: "0 0 200 100" })
    expect(rootOf(Svg.render(BOX, { size: { height: 50 } }))).toMatchObject({ width: "100", height: "50", viewBox: "0 0 200 100" })
    expect(rootOf(Svg.render(BOX, { size: { height: 300 } }))).toMatchObject({ width: "600", height: "300", viewBox: "0 0 200 100" })
  })

  it("fits the drawing inside a box of another shape, centred, with the room left over on two sides", () => {
    // 1200 by 300 is four times as wide as it's tall, and the drawing twice. At three times its size the
    // drawing is 600 by 300, so the view is 400 by 100 of the drawing's pixels, with 100 to each side.
    expect(rootOf(Svg.render(BOX, { size: { width: 1200, height: 300 } }))).toMatchObject({ width: "1200", height: "300", viewBox: "-100 0 400 100" })
    // 200 by 400 is twice as tall as it's wide: the drawing at its own size, 150 above it and 150 below.
    expect(rootOf(Svg.render(BOX, { size: { width: 200, height: 400 } }))).toMatchObject({ width: "200", height: "400", viewBox: "0 -150 200 400" })
  })

  it("paints the background over all of the box, the room left over too", () => {
    expect(Svg.render(BOX, { size: { width: 1200, height: 300 }, background: "bg" })).toContain('<rect x="-100" y="0" width="400" height="100"')
  })

  it("fits the padding in with the drawing", () => {
    // Padded by 50, the drawing is 300 by 200, so a width of 600 doubles it.
    expect(rootOf(Svg.render(BOX, { size: { width: 600 }, padding: 50 }))).toMatchObject({ width: "600", height: "400", viewBox: "0 0 300 200" })
  })

  it("takes a width or a height of 0 or less as none given", () => {
    expect(rootOf(Svg.render(BOX, { size: { width: 0 } }))).toMatchObject({ width: "200", height: "100", viewBox: "0 0 200 100" })
    // The height alone is the size, so the drawing keeps its shape at 50 tall.
    expect(rootOf(Svg.render(BOX, { size: { width: -50, height: 50 } }))).toMatchObject({ width: "100", height: "50", viewBox: "0 0 200 100" })
    expect(rootOf(Svg.render(BOX, { size: { width: 400, height: 0 } }))).toMatchObject({ width: "400", height: "200", viewBox: "0 0 200 100" })
  })

})
