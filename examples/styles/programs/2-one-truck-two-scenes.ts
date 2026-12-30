/** One truck in two scenes: on the road, and twice at a depot. */
import * as Shape from "effect-diagram/Shape"
import { parcel, truck } from "../src/cast.ts"
import { box } from "../src/forms.ts"

export const road = Shape.scene({ width: 640, height: 320 }, (brush) => {
  brush.body("ground", box(0, 260, 640, 60), "ground")
  brush.place("truck", truck, { at: [320, 262], scale: 1.2 })
})

export const depot = Shape.scene({ width: 640, height: 320 }, (brush) => {
  brush.body("hall", box(40, 40, 560, 220), "wall", "shade")
  brush.body("ground", box(0, 260, 640, 60), "ground")
  brush.place("waiting", truck, { at: [190, 262], scale: 0.8 })
  const loaded = brush.place("loaded", truck, { at: [450, 262], scale: 0.8 })
  brush.place("parcel", parcel, { at: loaded.at("load") })
  brush.words("sign", "Depot", [320, 60], { size: 26, strong: true, anchor: "middle" })
})
