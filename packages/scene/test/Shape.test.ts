/**
 * Shapes (`Shape`): stood by the middle of their foot, asked for their points, named by the parts they are in, and one
 * put in another's place by a service. Every expected value is worked by hand.
 */
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Shape from "@effect-diagram/scene/Shape"
import * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"

const van = Shape.make({
  name: "van",
  box: { width: 200, height: 100 },
  anchors: { load: [70, 80] },
  draw: (brush) => {
    brush.body("side", "M0 10H150V85H0Z", "wall")
    const front = brush.part("front")
    front.body("cab", "M150 30H200V85H150Z", "metal", "shade")
    front.line("door", "M160 40V80", { weight: "fine" })
  }
})
const mule = Shape.make({
  name: "mule",
  box: { width: 100, height: 100 },
  anchors: { load: [50, 40] },
  draw: (brush) => brush.body("barrel", "M0 0H100V100H0Z", "hide")
})
class Carrier extends Context.Service<Carrier, Shape.Shape<"load">>()("test/Carrier") {}

const size = { width: 640, height: 360 }

describe("Shape", () => {
  it("stands a shape by the middle of its foot, and answers where its points went", () => {
    let load: readonly [number, number] = [0, 0]
    const scene = Shape.drawn(size, (brush) => {
      const it = brush.place("van", van, { at: [320, 300], scale: 0.5 })
      // Half as big: 100 wide and 50 high, so its corner is at (270, 250).
      expect(it.box).toEqual({ x: 270, y: 250, width: 100, height: 50 })
      load = it.at("load")
    })
    expect(load).toEqual([270 + 35, 250 + 40])
    // The side is from (0, 10) to (150, 85) in the van's own px.
    expect(Scene.boundsOf(scene, ["van/side"])).toEqual({ x: 270, y: 255, width: 75, height: 37.5 })
  })

  it("names what it draws by the parts it is in, and says what it is made of, not a colour", () => {
    const { marks } = Shape.drawn(size, (brush) => brush.place("van", van, { at: [320, 300] }))
    expect(Array.map(marks, (m) => [m.id, m.made])).toEqual([
      ["van/side", { of: "wall" }],
      ["van/front/cab", { of: "metal", light: "shade" }],
      ["van/front/door", undefined]
    ])
  })

  it("carries the title a screen reader says", () => {
    expect(Shape.drawn({ ...size, title: "A van at the kerb" }, () => {})).toMatchObject({
      type: "shapes",
      title: "A van at the kerb"
    })
  })

  it.effect("puts one shape in another's place by a service, the scene untouched", () =>
    Effect.gen(function*() {
      const street = Effect.gen(function*() {
        const carrier = yield* Carrier
        return yield* Shape.scene(size, (brush) => {
          const it = brush.place("carrier", carrier, { at: [320, 300] })
          const [x, y] = it.at("load")
          brush.body("parcel", `M${x - 10} ${y - 20}h20v20h-20Z`, "kraft")
        })
      })
      const by = (shape: Shape.Shape<"load">) =>
        Effect.map(Effect.provideService(street, Carrier, shape), (s) => Scene.boundsOf(s, ["parcel"]))
      // The van's load is 30 left of its middle and 20 up from its foot; the mule's over its middle and 60 up.
      expect(yield* by(van)).toEqual({ x: 280, y: 260, width: 20, height: 20 })
      expect(yield* by(mule)).toEqual({ x: 310, y: 220, width: 20, height: 20 })
    }).pipe(Effect.provide(Text.layerBuiltin)))

  it.effect("draws in the look around it, its finish on the scene", () =>
    Effect.gen(function*() {
      const flat = Look.merge(Look.standard, {
        name: "flat",
        finish: {
          surfaces: { surface: "#cccccc", metal: "#335577" },
          line: { stroke: "#111111" },
          words: { fill: "#111111" }
        }
      })
      const scene = yield* Shape.scene(size, (brush) => brush.place("van", van, { at: [320, 300] })).pipe(
        Effect.provideService(Look.Current, flat)
      )
      const fill = (id: string) => Option.map(Scene.find(Scene.finished(scene), id), (m) => m.paint?.fill)
      expect(scene.look).toBe("flat")
      expect(fill("van/front/cab")).toEqual(Option.some("#335577"))
      expect(fill("van/side")).toEqual(Option.some("#cccccc"))
    }).pipe(Effect.provide(Text.layerBuiltin)))

  it("keeps what stays put over what the camera moves", () => {
    const scene = Shape.drawn(size, (brush, over) => {
      over.words("say", "Out for delivery", [40, 300], { size: 24 })
      brush.body("road", "M0 340H640V360H0Z", "metal")
    })
    expect(Array.map(scene.marks, (m) => m.id)).toEqual(["road", "over/say"])
    expect(scene.groups).toEqual([{ id: "over", space: "viewport" }])
  })
})
