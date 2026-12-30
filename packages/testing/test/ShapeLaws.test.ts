/**
 * The law of a shape (`shapeSound`): it holds of a cart that keeps to its box and names each thing once, and fails on
 * the same cart with one fault at a time.
 */
import * as Shape from "@effect-diagram/scene/Shape"
import * as Testing from "@effect-diagram/testing/testing"
import { describe, expect, it } from "@effect/vitest"

const box = { width: 100, height: 60 }

/** A cart of wood with a wheel, and what a fault draws besides; its box and its point are the cart's unless given. */
const cart = (
  more: (brush: Shape.Brush) => void = () => {},
  given: { readonly width?: number; readonly load?: readonly [number, number] } = {}
) =>
  Shape.make({
    name: "cart",
    box: { ...box, width: given.width ?? box.width },
    anchors: { load: given.load ?? [50, 10] },
    draw: (brush) => {
      brush.body("bed", "M0 10H100V40H0Z", "wood")
      brush.part("wheel").body("rim", "M40 40H60V60H40Z", "rubber")
      more(brush)
    }
  })
const held = (shape: Shape.Shape<"load">) => {
  const result = Testing.shapeSound(shape, { materials: ["wood", "rubber"] })
  return result.ok ? "holds" : result.message
}

describe("shapeSound", () => {
  it("holds of a cart", () => {
    expect(held(cart())).toBe("holds")
  })

  it("lets a line reach past the box by its own width, and further where it is told to", () => {
    expect(held(cart((brush) => brush.line("rail", "M-4 10H104")))).toBe("holds")
    const long = cart((brush) => brush.line("rail", "M-9 10H100"))
    expect(held(long)).toBe("cart: it reaches past its box: cart/rail")
    expect(Testing.shapeSound(long, { spill: 10 })).toEqual({ law: "shapeSound", ok: true })
  })

  const faults: ReadonlyArray<readonly [name: string, shape: Shape.Shape<"load">, message: string]> = [
    [
      "draws nothing",
      Shape.make({ name: "cart", box, anchors: { load: [50, 10] }, draw: () => {} }),
      "it draws nothing"
    ],
    [
      "uses a name twice",
      cart((brush) => brush.body("bed", "M0 0H9V9H0Z", "wood")),
      "names used twice: cart/bed"
    ],
    [
      "names two parts alike",
      cart((brush) => brush.part("wheel").body("hub", "M48 48H52V52H48Z", "wood")),
      "names used twice: cart/wheel"
    ],
    [
      "is wider than its box",
      cart((brush) => brush.body("board", "M0 10H140V20H0Z", "wood")),
      "it reaches past its box: cart/board"
    ],
    ["has a point outside its box", cart(undefined, { load: [50, -20] }), "points outside its box: load"],
    ["has a point that is no number", cart(undefined, { load: [Number.NaN, 10] }), "points outside its box: load"],
    [
      "is made of what is no material",
      cart((brush) => brush.body("plate", "M0 0H9V9H0Z", "wodo")),
      "made of what is no material: wodo (cart/plate)"
    ]
  ]
  it.each(faults)("fails on a cart that %s", (_, shape, message) => {
    expect(held(shape)).toBe(`cart: ${message}`)
  })
})
