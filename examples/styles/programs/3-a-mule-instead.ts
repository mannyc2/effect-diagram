/** A mule in the truck's place, the scene untouched: it asks for a `Carrier`, and only for where its load sits. */
import * as Shape from "effect-diagram/Shape"
import * as Effect from "effect/Effect"
import { Carrier, mule, parcel, truck } from "../src/cast.ts"
import { box } from "../src/forms.ts"

export const delivery = Effect.gen(function*() {
  const carrier = yield* Carrier
  return yield* Shape.scene({ width: 640, height: 320 }, (brush) => {
    brush.body("ground", box(0, 260, 640, 60), "ground")
    const stood = brush.place("carrier", carrier, { at: [320, 262] })
    brush.place("parcel", parcel, { at: stood.at("load") })
  })
})

export const byTruck = Effect.provideService(delivery, Carrier, truck)
export const byMule = Effect.provideService(delivery, Carrier, mule)
