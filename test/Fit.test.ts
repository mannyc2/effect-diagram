// Sankey's and Wardley's shrink (REWRITE.md at f57f40e5a, step 5, call 5). Each is drawn in one form, which holds in every room and
// follows it: where its drawing is wider than its room, it gives up the width it hangs over from its chart or its plot,
// round by round, as the quadrant chart and the xy chart size theirs to the room in their own one form. No drawing
// moves: test/corpus/drawn.json, phone.json and rooms.json hold them.
import { describe, expect, it } from "@effect/vitest"
import { Option } from "effect"
import { Drawer, Figure, type Mark, Type } from "effect-diagram"
import { corpus } from "./harness.ts"
import { readMermaid } from "./reading.ts"

/** No room, a room wider than any drawing, a phone's, one narrower than a chart's least width, and one of 5. */
const ROOMS = [undefined, 2000, 360, 200, 5] as const

/** Each example of a corpus file the library reads: its type and its model, with its place in the file. */
const read = (name: string): ReadonlyArray<Readonly<{ index: number; type: Type.Any; model: unknown }>> =>
  corpus(name).flatMap((text, index) => readMermaid(text).entries.slice(0, 1).map(({ type, model }) => ({ index, type, model })))

const still = (type: Type.Any, model: unknown, room: number | undefined): Mark.Picture => Type.still(type, model, room === undefined ? {} : { room })

/** A model with the width its drawing gives up from set: the sankey chart's `width`, the wardley map's plot, its size less margins of 48. */
const NATURAL: Readonly<Record<string, (model: unknown, width: number) => unknown>> = {
  sankey: (model, width) => ({ ...(model as object), width }),
  wardley: (model, width) => ({ ...(model as object), size: { width: width + 96, height: 600 } })
}

describe.each(["sankey", "wardley"])("%s, which shrinks to its room", (name) => {
  it("gives one form, fitted, which every example is drawn in, in any room", () => {
    for (const { index, type, model } of read(name)) {
      expect(type.forms?.(model).map((form) => form.name), `${index}`).toEqual(["fitted"])
      expect(ROOMS.map((room) => still(type, model, room).form), `${index}`).toEqual(ROOMS.map(() => ({ name: "fitted" })))
    }
  })

  it("is banded by the drawer from 0 up, with no gap, and is the form a narrow room takes", () => {
    for (const { index, type, model } of read(name)) {
      expect(Drawer.DEFAULT.forms(Figure.make(type), model), `${index}`).toEqual([{ form: "fitted", from: 0, below: Infinity }])
      expect(Drawer.DEFAULT.formAt(Figure.make(type), model, { room: 200 }), `${index}`).toEqual(Option.some("fitted"))
    }
  })

  it("draws as with no room where its room holds the drawing, and narrower where it doesn't", () => {
    for (const { index, type, model } of read(name)) {
      const wide = still(type, model, undefined)
      for (const room of [2000, 360, 200]) {
        const narrow = still(type, model, room)
        if (wide.width <= room) expect(narrow, `${index} in ${room}`).toEqual(wide)
        else expect(narrow.width, `${index} in ${room}`).toBeLessThan(wide.width)
      }
    }
  })

  it("gives up width down to 160 and no further, however narrow its room", () => {
    const [first] = read(name)
    if (first === undefined) throw new Error(`The corpus has no ${name} example`)
    const drawn = (width: number, room: (wide: number) => number): Mark.Picture => {
      const model = NATURAL[name]?.(first.model, width)
      return still(first.type, model, room(still(first.type, model, undefined).width))
    }
    // 200 gives up 40 in a room of 5, more than a room a pixel too narrow for it takes.
    expect(drawn(200, () => 5).width).toBeLessThan(drawn(200, (wide) => wide - 1).width)
    // 160 gives up nothing: it's drawn in a room of 5 as in a room a pixel too narrow for it.
    expect(drawn(160, () => 5)).toEqual(drawn(160, (wide) => wide - 1))
  })
})
