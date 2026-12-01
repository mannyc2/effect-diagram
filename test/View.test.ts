/**
 * A view is a box of a picture. `View.around` finds the box of some parts, `Svg.render` shows a view at a size,
 * and the board's zoom shows one in its plane's room: each read here as numbers, with no browser.
 */
import { describe, expect, it } from "@effect/vitest"
import { pipe } from "effect"
import { type Mark, Svg, View } from "effect-diagram"
import { Board } from "effect-diagram/board"
import { LabelsBank } from "effect-diagram/examples"
import { Flowchart } from "effect-diagram/types"

const box = (id: string, x: number, y: number, width: number, height: number): Mark.Mark => ({ id, role: "node", of: ["nodes", 0], shape: { type: "box", x, y, width, height } })

/** Two boxes, the first with words of its own, and a box whose id starts as the first's does. */
const PICTURE: Mark.Picture = {
  title: "Three boxes",
  width: 400,
  height: 200,
  marks: [
    box("node:a", 20, 20, 100, 40),
    { id: "node:a:label", role: "node-label", of: ["nodes", 0, "label"], shape: { type: "text", x: 30, y: 30, width: 80, height: 20 } },
    box("node:ab", 300, 140, 60, 40),
    box("node:b", 200, 100, 40, 40)
  ]
}

/** The root element's attributes, by name. */
const rootOf = (svg: string): Readonly<Record<string, string>> =>
  Object.fromEntries([...(/<svg ([^>]*)>/.exec(svg)?.[1] ?? "").matchAll(/([\w:-]+)="([^"]*)"/g)].map((match) => [match[1] ?? "", match[2] ?? ""]))

describe("View.around", () => {
  it("is the box of the marks named and their parts, padded, and not of a mark whose id only starts the same", () => {
    expect(View.around(PICTURE, ["node:a"])).toEqual({ x: 4, y: 4, width: 132, height: 72 })
    expect(View.around(PICTURE, ["node:a"], 0)).toEqual({ x: 20, y: 20, width: 100, height: 40 })
  })

  it("takes in every part named", () => {
    expect(View.around(PICTURE, ["node:a", "node:b"], 0)).toEqual({ x: 20, y: 20, width: 220, height: 120 })
  })

  it("is none where no mark has an id named", () => {
    expect(View.around(PICTURE, ["node:c"])).toBeUndefined()
  })
})

describe("a zoom from a view", () => {
  const room = { width: 400, height: 200 }

  it("fits the view in the room and puts its middle at the room's middle", () => {
    const view = { x: 200, y: 100, width: 40, height: 40 }
    const zoom = View.zoom(view, room)
    expect(zoom.scale).toBe(5)
    expect(zoom.x + zoom.scale * 220).toBe(200)
    expect(zoom.y + zoom.scale * 120).toBe(100)
  })

  it("shows the view it was made from, grown to the room's shape", () => {
    const view = { x: 20, y: 20, width: 100, height: 40 }
    // The room is twice as wide as tall and the view two and a half times, so it fits across and gains height.
    expect(View.shown(View.zoom(view, room), room)).toEqual({ x: 20, y: 15, width: 100, height: 50 })
  })

  it("on a board, holds the scale between half and four times and keeps the view's middle at the plane's middle", () => {
    // A box 40 wide fits a 400 by 200 plane at 5 times, which the board holds at 4.
    const small = Board.zoomTo({ x: 200, y: 100, width: 40, height: 40 }, room)
    expect(small).toEqual({ scale: 4, x: -680, y: -380 })
    expect(small.x + small.scale * 220).toBe(200)
    // A view four times the plane's size fits at a quarter, which the board holds at half, about the same middle.
    const large = Board.zoomTo({ x: -600, y: -300, width: 1600, height: 800 }, room)
    expect(large).toEqual({ scale: 0.5, x: 100, y: 50 })
    expect(large.x + large.scale * 200).toBe(200)
  })

  it("zooms a board's drawing to one of its nodes, the node's middle at the plane's middle", () => {
    const picture = Flowchart.type.draw(LabelsBank.links)
    const view = View.around(picture, ["node:site"])
    if (view === undefined) throw new Error("the drawing has no node:site")
    const zoom = Board.zoomTo(view, picture)
    expect(zoom.x + zoom.scale * (view.x + view.width / 2)).toBeCloseTo(picture.width / 2, 0)
    expect(zoom.y + zoom.scale * (view.y + view.height / 2)).toBeCloseTo(picture.height / 2, 0)
  })
})

describe("View.shot", () => {
  const room = { width: 1280, height: 720 }
  const body = { x: 600, y: 400, width: 90, height: 100 }

  it("holds the body at its share of the room's height, in the room's shape, its middle the body's", () => {
    const view = View.shot(body, room, { pad: 0 })
    // 0.4 of 720 is 288 px for a body 100 tall: a scale of 2.88.
    expect(room.height / view.height).toBeCloseTo(2.88, 9)
    expect(view.width / view.height).toBeCloseTo(room.width / room.height, 9)
    expect(view.x + view.width / 2).toBeCloseTo(645, 9)
    expect(view.y + view.height / 2).toBeCloseTo(450, 9)
    expect(room.height / View.shot(body, room, { share: 0.2, pad: 0 }).height).toBeCloseTo(1.44, 9)
  })

  it("keeps what the body works on in view, smaller where it must, centred on them all", () => {
    const target = { x: 1000, y: 380, width: 120, height: 40 }
    const view = View.shot(body, room, { with: [target], pad: 10 })
    // Across from 590 to 1130 is 540 px, wider than the 444 the body's share leaves: it fits them instead.
    expect(view.width).toBeCloseTo(540, 9)
    expect(view.x).toBeCloseTo(590, 9)
    expect(view.y + view.height / 2).toBeCloseTo((370 + 510) / 2, 9)
    const near = { x: 700, y: 420, width: 20, height: 20 }
    expect(View.shot(body, room, { with: [near], pad: 0 }).height).toBeCloseTo(250, 9)
  })

  it("stays inside a box where it can, and is centred on one smaller than it", () => {
    const frame = { x: 0, y: 0, width: 1280, height: 720 }
    const corner = View.shot({ x: 10, y: 10, width: 90, height: 100 }, room, { within: frame, pad: 0 })
    expect(corner.x).toBe(0)
    expect(corner.y).toBe(0)
    const wide = View.shot(body, room, { share: 0.05, within: { x: 0, y: 0, width: 400, height: 200 } })
    expect(wide.x + wide.width / 2).toBe(200)
    expect(wide.y + wide.height / 2).toBe(100)
  })

  it("is data-first, or in a pipe from the body", () => {
    expect(pipe(body, View.shot(room, { share: 0.3 }))).toEqual(View.shot(body, room, { share: 0.3 }))
  })
})

describe("Svg.render of a view", () => {
  it("shows only the view, at the view's own size", () => {
    expect(rootOf(Svg.render(PICTURE, { view: { x: 20, y: 20, width: 100, height: 40 } }))).toMatchObject({ width: "100", height: "40", viewBox: "20 20 100 40" })
  })

  it("fits the view to a size, centred, as it fits the whole picture", () => {
    // 100 by 40 in 300 by 300: three times across, so the view is 100 by 100 of the picture's pixels, 30 above and below.
    expect(rootOf(Svg.render(PICTURE, { view: { x: 20, y: 20, width: 100, height: 40 }, size: { width: 300, height: 300 } }))).toMatchObject({
      width: "300",
      height: "300",
      viewBox: "20 -10 100 100"
    })
  })

  it("puts the padding around the view, and the background under all of it", () => {
    const svg = Svg.render(PICTURE, { view: { x: 20, y: 20, width: 100, height: 40 }, padding: 10, background: "bg" })
    expect(rootOf(svg)).toMatchObject({ width: "120", height: "60", viewBox: "20 20 120 60" })
    expect(svg).toContain('<rect x="20" y="20" width="120" height="60"')
  })

  it("writes what it writes with no view when the view is the whole picture", () => {
    expect(Svg.render(PICTURE, { view: View.whole(PICTURE), padding: 8 })).toBe(Svg.render(PICTURE, { padding: 8 }))
  })
})
