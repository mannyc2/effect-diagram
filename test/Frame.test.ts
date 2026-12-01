/**
 * The frame every type that draws a title draws it in: the padding round the picture, the title set bold at the
 * drawing's size, at the padding and centred over the picture, and the body a gap under it. Each type draws one of its
 * documented examples twice, as Mermaid wrote it with no title and with a title its frontmatter gives, so what the
 * title does to the drawing can be read off the two.
 */
import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Mark, type Picture } from "effect-diagram"
import { corpus } from "./harness.ts"
import { renderMermaid } from "./reading.ts"

/** The types whose title is the frame's, by the name of their examples in test/corpus. */
const FRAMED = [
  "architecture", "cynefin", "eventmodeling", "gantt", "git", "info", "ishikawa", "journey", "kanban", "mindmap", "pie",
  "quadrant", "radar", "railroad", "sankey", "timeline", "treemap", "treeview", "venn", "wardley", "xychart"
] as const

/** The types whose picture is padded by the frame: those whose title is the frame's, and Packet, whose title isn't. */
const PADDED = [...FRAMED, "packet"] as const

/** The room between a picture's edges and what it draws. */
const PAD = 8

/** The room between a title and the body under it. */
const GAP = 12

/** A text with its title taken out: a line that is only a title, or the title after `pie`. */
const untitled = (text: string): string => text.replace(/^(\s*pie)\s+title\b.*$/m, "$1").replace(/^\s*title\b.*$/gm, "").replace(/^\s*---[\s\S]*?---\s*\n/, "")

const drawn = (text: string): Picture.Picture | undefined => {
  const rendered = renderMermaid(text)
  return Result.isSuccess(rendered) ? rendered.success.picture : undefined
}

/** One of a type's examples drawn with no title and with "A title", the first that draws both ways. */
const pair = (name: string): Readonly<{ bare: Picture.Picture; titled: Picture.Picture }> => {
  for (const text of corpus(name)) {
    const plain = untitled(text)
    const bare = drawn(plain)
    const titled = drawn(`---\ntitle: A title\n---\n${plain}`)
    if (bare !== undefined && titled !== undefined && !bare.marks.some((mark) => mark.id === "title")) return { bare, titled }
  }
  throw new Error(`no example of ${name} draws with and without a title`)
}

const titleOf = (picture: Picture.Picture): Mark.Mark => {
  const mark = picture.marks.find((each) => each.id === "title")
  if (mark === undefined || mark.shape.type !== "text" || mark.words === undefined) throw new Error("no title")
  return mark
}

/** How far down the body's first mark is: every mark but the title, a turned one by its box before the turn. */
const bodyTop = (picture: Picture.Picture): number => Math.min(...picture.marks.filter((mark) => mark.id !== "title").map((mark) => Mark.bounds(mark).y))

/** How far each mark keeps from the picture's nearest edge, but a gantt chart's section bands, which run edge to edge. */
const margins = (picture: Picture.Picture): ReadonlyArray<number> =>
  picture.marks
    .filter((mark) => mark.role !== "section-band")
    .map((mark) => {
      const box = Mark.bounds(mark)
      return Math.min(box.x, box.y, picture.width - box.x - box.width, picture.height - box.y - box.height)
    })

describe("a title", () => {
  it.each(FRAMED)("%s: is the one mark of the title, set bold at the drawing's size and centred over the picture", (name) => {
    const { titled } = pair(name)
    const mark = titleOf(titled)
    const box = Mark.bounds(mark)
    expect([mark.role, mark.of]).toEqual(["title", ["title"]])
    expect(mark.words?.weight).toBe(600)
    expect(Math.abs(box.x + box.width / 2 - titled.width / 2)).toBeLessThanOrEqual(0.1)
  })

  it.each(FRAMED)("%s: is set at the drawing's own size, no smaller than any words under it", (name) => {
    const { titled } = pair(name)
    const sizes = titled.marks.flatMap((mark) => (mark.id === "title" || mark.words === undefined ? [] : [mark.words.size]))
    expect(titleOf(titled).words?.size).toBeGreaterThanOrEqual(Math.max(14, ...sizes))
  })

  it.each(FRAMED)("%s: is at the padding", (name) => {
    expect(Mark.bounds(titleOf(pair(name).titled)).y).toBeCloseTo(PAD, 1)
  })

  it.each(FRAMED)("%s: moves the body down by its height and the gap under it", (name) => {
    const { bare, titled } = pair(name)
    const box = Mark.bounds(titleOf(titled))
    expect(Math.abs(bodyTop(titled) - bodyTop(bare) - box.height - GAP)).toBeLessThanOrEqual(0.11)
  })
})

describe("a picture's padding", () => {
  // A picture's size is rounded up to whole pixels, so the nearest mark can be up to a pixel further on the right or the bottom.
  it.each(PADDED)("%s: keeps every mark the padding from the picture's edges, and the nearest within a pixel of it", (name) => {
    const { bare, titled } = pair(name)
    for (const picture of [bare, titled]) {
      const nearest = Math.min(...margins(picture))
      expect(nearest).toBeGreaterThanOrEqual(PAD - 0.05)
      expect(nearest).toBeLessThan(PAD + 1)
    }
  })
})
