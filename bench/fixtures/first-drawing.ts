import * as Diagram from "effect-diagram/Diagram"
import * as Svg from "effect-diagram/Svg"
import * as Text from "effect-diagram/Text"
import { Pie } from "effect-diagram/types/pie"
import * as Effect from "effect/Effect"

// A pie, drawn at the room's width and written as SVG, with the built-in text metrics.
export const pets = Diagram.draw(Pie)({
  title: "Pets adopted",
  slices: [{ label: "Dogs", value: 386 }, { label: "Cats", value: 85 }, { label: "Rats", value: 15 }]
}).pipe(
  Effect.map(({ problems, scene }) => ({ problems, svg: Svg.write(scene) })),
  Effect.provide(Text.layerBuiltin)
)

// Effect.runPromise(pets).then(({ svg }) => console.log(svg))
