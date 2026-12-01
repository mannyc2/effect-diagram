import { describe, expect, it } from "@effect/vitest"
import { pipe, Schema } from "effect"
import { Picture, Svg, View } from "effect-diagram"
import { Contact, Page, Put } from "effect-diagram/score/act"

// A page as a picture (handoffs/parcel-library/boundary.md, section 2): a page's layout, as the plain JSON its reader
// gives (section 3's contract), becomes a picture of boxes that what reads a picture reads, with no DOM.

// The effect.website hero as draft 5 measured it, cut down: the install command with its copy icon, two tabs, and the
// demo's result, which is below the fold.
const SENT = {
  document: "doc-1",
  viewport: { width: 1280, height: 720 },
  scroll: { x: 0, y: 200 },
  scale: 2,
  places: [
    { id: "install", role: "code", name: "npm install effect", tag: "pre", box: { x: 440, y: 120, width: 400, height: 48 }, page: { x: 440, y: 320, width: 400, height: 48 }, words: [{ text: "effect", box: { x: 600, y: 134, width: 52, height: 20 }, page: { x: 600, y: 334, width: 52, height: 20 } }] },
    { id: "copy", role: "button", name: "Copy", tag: "button", box: { x: 804, y: 132, width: 24, height: 24 }, page: { x: 804, y: 332, width: 24, height: 24 } },
    { id: "tab:Constructors", role: "tab", name: "Constructors", box: { x: 300, y: 400, width: 120, height: 36 } },
    { id: "result", box: { x: 300, y: 900, width: 680, height: 160 } }
  ]
}

describe("a page's layout", () => {
  it("reads the reader's JSON and writes it back, every field but the boxes left out where it has none", () => {
    const layout = Schema.decodeUnknownSync(Page.Layout)(SENT)
    expect(Schema.encodeSync(Page.Layout)(layout)).toEqual(SENT)
    expect(Schema.decodeUnknownSync(Page.Layout)({ viewport: { width: 10, height: 10 }, places: [{ id: "a", box: { x: 0, y: 0, width: 1, height: 1 } }] }).places).toHaveLength(1)
    expect(() => Schema.decodeUnknownSync(Page.Layout)({ viewport: { width: 10, height: 10 }, places: [{ id: "a" }] })).toThrow()
  })
})

describe("a page as a picture", () => {
  const layout = Schema.decodeUnknownSync(Page.Layout)(SENT)
  const page = Page.picture(layout)

  it("draws each place as a box by its id, in the document's space, words as boxes of their own", () => {
    expect(Picture.listed(page).map(({ id, role, box }) => [id, role, box])).toEqual([
      ["install", "code", { x: 440, y: 320, width: 400, height: 48 }],
      ["install.words.0", "words", { x: 600, y: 334, width: 52, height: 20 }],
      ["copy", "button", { x: 804, y: 332, width: 24, height: 24 }],
      // A place given in the viewport alone is moved by the scroll.
      ["tab:Constructors", "tab", { x: 300, y: 600, width: 120, height: 36 }],
      ["result", "place", { x: 300, y: 1100, width: 680, height: 160 }]
    ])
    expect(page.width).toBe(1280)
    expect(page.height).toBe(1260)
    expect(Page.picture(layout, "viewport").marks.find((mark) => mark.id === "copy")?.shape).toEqual({ type: "box", x: 804, y: 132, width: 24, height: 24 })
  })

  it("is read as any picture is: the mark under a point, a view round a part, the SVG", () => {
    expect(Picture.hit(page, { x: 815, y: 340 })?.id).toBe("copy")
    expect(Picture.hit(page, { x: 500, y: 340 })).toBeUndefined()
    expect(Picture.hit(page, { x: 500, y: 340 }, () => true)?.id).toBe("install")
    expect(View.around(page, ["copy"], 8)).toEqual({ x: 796, y: 324, width: 40, height: 40 })
    expect(Svg.render(page)).toContain("<svg")
  })

  it("puts a contact on its place, the middle of the place's box, in either space", () => {
    expect(Page.point(layout, { place: "copy" })).toEqual({ x: 816, y: 144 })
    expect(Page.point(layout, { place: "copy" }, "document")).toEqual({ x: 816, y: 344 })
    expect(Page.point(layout, { x: 10, y: 20 }, "document")).toEqual({ x: 10, y: 220 })
    expect(Page.point(layout, { place: "paste" })).toBeUndefined()
    expect(pipe(layout, Page.point({ place: "copy" }))).toEqual({ x: 816, y: 144 })
  })

  it("is the page's layer of a stack, seen through its scroll, a hand on the screen's layer checked on the copy icon", () => {
    const hand = { width: 1280, height: 720, marks: [{ id: "hand.right", role: "hand", of: [], shape: { type: "ellipse" as const, cx: 816, cy: 150, rx: 10, ry: 8 }, fill: "fg" }] }
    const frame = Put.stack([{ name: "page", picture: page, view: Page.view(layout) }, { name: "screen", picture: hand }], layout.viewport)
    expect(Put.anchor(frame, "page.copy")).toEqual({ x: 816, y: 144 })
    const copy = frame.marks.find((mark) => mark.id === "page.copy")
    const box = copy?.shape.type === "box" ? copy.shape : undefined
    expect(Contact.check(frame, { by: "hand.right", at: box ?? { x: 0, y: 0 }, target: "copy" }).problem).toBeUndefined()
    expect(Contact.check(frame, { by: "hand.right", at: Page.point(layout, { place: "tab:Constructors" }) ?? { x: 0, y: 0 }, target: "tab:Constructors" }).problem?.what).toMatch(/^hand\.right is [0-9.]+ px from tab:Constructors: /)
  })
})
