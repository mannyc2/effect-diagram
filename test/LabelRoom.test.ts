/**
 * One label, one room: a line's label takes the room its marks draw it in, whichever layout places it. With an
 * icon the page draws, that is the room of its drawn words, the icon's drawing with them, and not the room of its
 * text, where the icon's name is nine letters. Written on two lines, it is the room of its two lines, and not of its
 * text set on one.
 */
import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import * as Layered from "effect-diagram/layered"
import { Flowchart } from "effect-diagram/types"

/** A page that draws the box icon, and no other. */
const icons = (name: string) => (name === "fa:fa-box" ? { path: "M4 4h16v16H4z" } : undefined)

type LayoutSpec = Flowchart.Model["layout"]

/** The two layouts that make room for a label as they place the nodes: a flow between its steps, and a ring along its spokes. */
const ROOMY: ReadonlyArray<readonly [string, NonNullable<LayoutSpec>]> = [
  ["a flow that names its nodes' size", { type: "flow", node: { width: 120, height: 48 } }],
  ["a ring around a hub", { type: "along", track: "circle", hub: "a" }]
]

/** Each layout a flowchart can name, after the flow its type sizes by their words, which names none. */
const LAYOUTS: ReadonlyArray<readonly [string, LayoutSpec]> = [
  ["a flow the type sizes by its words", undefined],
  ...ROOMY,
  ["columns", { type: "columns" }],
  ["pinned", { type: "pinned", at: { a: { x: 80, y: 60 }, b: { x: 400, y: 60 } } }],
  ["a pinned layout that names its nodes' size", { type: "pinned", node: { width: 120, height: 48 }, at: { a: { x: 80, y: 60 }, b: { x: 400, y: 60 } } }],
  ["a row", { type: "along", track: "right" }]
]

/** The layouts that take a loop out to place the rest, and put it back on its part after. */
const LOOPED: ReadonlyArray<readonly [string, NonNullable<LayoutSpec>]> = [
  ["a flow", { type: "flow" }],
  ["a flow that names its nodes' size", { type: "flow", node: { width: 120, height: 48 } }],
  ["pinned", { type: "pinned", at: { a: { x: 80, y: 60 }, b: { x: 400, y: 60 } } }],
  ["a row", { type: "along", track: "right", gap: 200 }]
]

/** Words a flow wraps onto a second line, at 200 pixels, and the other layouts set on one, as their marks do. */
const LONG = "fa:fa-box ships every parcel the counter takes in by noon"

/** Words written on two lines, which every layout sets on two, as their marks do. */
const TWO = "first line<br>second"

/** Two nodes in two lanes, and a line between them that says `label`, placed by `layout`. */
const line = (label: string, layout: LayoutSpec): Flowchart.Model => ({
  title: "",
  lanes: [{ id: "c", label: "Customer" }, { id: "s", label: "Shop" }],
  nodes: [{ id: "a", label: "Paid", lane: "c" }, { id: "b", label: "Points", lane: "s" }],
  edges: [{ from: "a", to: "b", label }],
  ...(layout === undefined ? {} : { layout })
})

/** The drawing the type makes, for a page that draws the box icon unless told otherwise: the room it keeps for the line's label, the pill its marks draw there, and its nodes' boxes. */
const drawn = (diagram: Flowchart.Model, options: Readonly<{ icons?: typeof icons }> = { icons }) => {
  const { scene } = Result.getOrThrow(Flowchart.drawing(diagram, options))
  const pill = scene.marks.find((mark) => mark.id === "edge:a>b:label")?.shape
  return {
    room: scene.edges[0]?.label,
    pill: pill?.type === "box" ? { x: pill.x, y: pill.y, width: pill.width, height: pill.height } : pill,
    nodes: scene.nodes.map((node) => node.box)
  }
}

describe("a line's label with an icon the page draws", () => {
  it.each(LAYOUTS)("takes the room of its drawn words in %s, the pill its marks draw, as in a flow the type sizes", (_, layout) => {
    for (const label of ["fa:fa-box ships", "fa:fa-box"]) {
      const { room, pill } = drawn(line(label, layout))
      expect(room, label).toEqual(pill)
      const byWords = drawn(line(label, undefined)).room
      expect([room?.width, room?.height], label).toEqual([byWords?.width, byWords?.height])
    }
    const { room, pill } = drawn(line(LONG, layout))
    expect(room, LONG).toEqual(pill)
  })

  it.each(LAYOUTS)("takes the room %s gives it in `labels`, over the room of its drawn words", (_, layout) => {
    const given = { width: 90, height: 30 }
    const { room } = drawn(line("fa:fa-box ships", { ...(layout ?? { type: "flow" }), labels: { "0": given } }))
    expect([room?.width, room?.height]).toEqual([given.width, given.height])
  })

  it.each(LAYOUTS)("keeps the room %s gives one line's label beside the room of another's drawn words", (_, layout) => {
    const given = { width: 90, height: 30 }
    const { scene } = Result.getOrThrow(
      Flowchart.drawing(
        {
          ...line("fa:fa-box ships", { ...(layout ?? { type: "flow" }), labels: { "0": given } }),
          edges: [{ from: "a", to: "b", label: "fa:fa-box ships" }, { from: "b", to: "a", label: "fa:fa-box" }]
        },
        { icons }
      )
    )
    const room = (from: string, to: string) => scene.edges.find((edge) => edge.from === from && edge.to === to)?.label
    const pill = scene.marks.find((mark) => mark.id === "edge:b>a:label")?.shape
    expect([room("a", "b")?.width, room("a", "b")?.height]).toEqual([given.width, given.height])
    expect(room("b", "a")).toEqual(pill?.type === "box" ? { x: pill.x, y: pill.y, width: pill.width, height: pill.height } : pill)
    expect(room("b", "a")?.width).toBe(drawn(line("fa:fa-box", undefined)).room?.width)
  })

  it.each(ROOMY)("keeps that room between the nodes in %s, as it keeps the room its layout gives a label", (_, layout) => {
    const { room, nodes } = drawn(line("fa:fa-box ships", layout))
    if (room === undefined) throw new Error("no room for the label")
    // The same layout, its page drawing no icon and its label, "ships", given the same room by the layout.
    const given = drawn(line("fa:fa-box ships", { ...layout, labels: { "0": { width: room.width, height: room.height } } }), {})
    expect(given.room).toEqual(room)
    expect(nodes).toEqual(given.nodes)
  })
})

describe("a line's label written on two lines", () => {
  it.each(LAYOUTS)("takes the room of its two lines in %s, the pill its marks draw, as in a flow the type sizes", (_, layout) => {
    const { room, pill } = drawn(line(TWO, layout), {})
    expect(room).toEqual(pill)
    expect(room?.height).toBeGreaterThan(24)
    const byLines = drawn(line(TWO, undefined), {}).room
    expect([room?.width, room?.height]).toEqual([byLines?.width, byLines?.height])
  })

  it.each(ROOMY)("keeps that room between the nodes in %s, as it keeps the room its layout gives a label", (_, layout) => {
    const { room, nodes } = drawn(line(TWO, layout), {})
    if (room === undefined) throw new Error("no room for the label")
    const given = drawn(line(TWO, { ...layout, labels: { "0": { width: room.width, height: room.height } } }), {})
    expect(given.room).toEqual(room)
    expect(nodes).toEqual(given.nodes)
  })

  it.each(["right", "down"] as const)("keeps that room between the nodes in the layered algorithm reading %s, as it keeps one line's", (direction) => {
    /** The gap the layered algorithm leaves between the two nodes, less the pill drawn in it, across or down. */
    const spare = (label: string) => {
      const { scene } = Result.getOrThrow(Flowchart.drawing(line(label, undefined), { algorithm: Layered.algorithm({ direction }) }))
      const [a, b] = scene.nodes.map((node) => node.box)
      const pill = scene.marks.find((mark) => mark.id === "edge:a>b:label")?.shape
      if (a === undefined || b === undefined || pill?.type !== "box") throw new Error("no nodes or no pill")
      return direction === "right" ? b.x - (a.x + a.width) - pill.width : b.y - (a.y + a.height) - pill.height
    }
    // Before, it placed a line's words by their room on one line: plain words the drawing wraps onto three lines left
    // 282 across where one line leaves 56, and two lines down left 50 where one leaves 64.
    for (const label of [TWO, "ships every parcel the counter takes in by noon and sends it on by the evening van"]) expect(spare(label), label).toBe(spare("ships"))
  })

  it.each(LOOPED)("takes the room of its two lines on a loop in %s, the pill its marks draw", (_, layout) => {
    const { scene } = Result.getOrThrow(
      Flowchart.drawing({ title: "", nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }], edges: [{ from: "a", to: "a", label: TWO }, { from: "a", to: "b" }], layout })
    )
    const room = scene.edges.find((edge) => edge.from === "a" && edge.to === "a")?.label
    const pill = scene.marks.find((mark) => mark.id === "edge:a>a:label")?.shape
    expect(room).toEqual(pill?.type === "box" ? { x: pill.x, y: pill.y, width: pill.width, height: pill.height } : pill)
  })
})

describe("a room a layout gives a line's label", () => {
  it.each(LOOPED)("stays with its line in %s, once a loop before it is taken out to place the rest", (_, layout) => {
    const room = { width: 160, height: 60 }
    /** The pill of the line from a to b, with the room `layout.labels` gives the line at `at`. */
    const pill = (edges: Flowchart.Model["edges"], at: string) => {
      const { scene } = Result.getOrThrow(Flowchart.drawing({ title: "", nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }], edges, layout: { ...layout, labels: { [at]: room } } }))
      const shape = scene.marks.find((mark) => mark.id === "edge:a>b:label")?.shape
      return shape?.type === "box" ? [shape.width, shape.height] : shape
    }
    expect(pill([{ from: "a", to: "a" }, { from: "a", to: "b", label: "go" }], "1")).toEqual(pill([{ from: "a", to: "b", label: "go" }], "0"))
  })
})

/** Words written with character codes and marks, which `Label` sets as `Tom & Jerry "Inc"`, far narrower than the text. */
const CODED = "Tom #amp; Jerry #quot;Inc#quot;"

/** The pill a line's words take on one line: a press target's width at least, 18 more than the words. */
const pillOf = (words: number) => Math.max(24, Math.ceil(words) + 18)

describe("a line's label written with character codes or marks", () => {
  /** The room kept for the line from a to b, and the width of the words its marks draw there. */
  const room = (scene: Flowchart.Drawing["scene"], id = "edge:a>b:label") => ({
    room: scene.edges.find((edge) => `edge:${edge.from}>${edge.to}:label` === id)?.label?.width,
    words: scene.marks.find((mark) => mark.id === id)?.words?.width ?? Number.NaN
  })

  it.each(LAYOUTS)("takes the room of the words drawn in %s, not of its text as written", (_, layout) => {
    for (const label of [CODED, "**Paid** _by_ wire"]) {
      const { room: width, words } = room(Result.getOrThrow(Flowchart.drawing(line(label, layout))).scene)
      expect(width, label).toBe(pillOf(words))
    }
    // Before: 205 px, from the 31 characters as written, around 93 px of words.
    expect(room(Result.getOrThrow(Flowchart.drawing(line(CODED, layout))).scene).room).toBe(111)
  })

  it.each(LOOPED)("takes the room of the words drawn on a loop in %s", (_, layout) => {
    const { scene } = Result.getOrThrow(
      Flowchart.drawing({ title: "", nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }], edges: [{ from: "a", to: "a", label: CODED }, { from: "a", to: "b" }], layout })
    )
    const { room: width, words } = room(scene, "edge:a>a:label")
    expect(width).toBe(pillOf(words))
  })

  it("takes the room of the words drawn in the layered algorithm", () => {
    const { scene } = Result.getOrThrow(Flowchart.drawing(line(CODED, undefined), { algorithm: Layered.algorithm() }))
    const { room: width, words } = room(scene)
    expect(width).toBe(pillOf(words))
  })
})
