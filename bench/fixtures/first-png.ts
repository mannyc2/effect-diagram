import * as BunServices from "@effect/platform-bun/BunServices"
import * as Diagram from "effect-diagram/Diagram"
import * as Layers from "effect-diagram/Layers"
import * as Png from "effect-diagram/Png"
import { Pie } from "effect-diagram/types/pie"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

// A pie as a PNG: `Layers.render` measures it and rasterizes it, and reads its fonts through the host's files.
export const petsPng = Diagram.draw(Pie, {
  title: "Pets adopted",
  slices: [{ label: "Dogs", value: 386 }, { label: "Cats", value: 85 }, { label: "Rats", value: 15 }]
}).pipe(
  Effect.flatMap(({ scene }) => Png.write(scene)),
  Effect.provide(Layer.provide(Layers.render, BunServices.layer))
)

// Effect.runPromise(petsPng).then((png) => Bun.write("pets.png", png))
