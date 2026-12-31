/** A style of one's own, on a flowchart and on the truck: both are drawn in the look around them. */
import * as Diagram from "effect-diagram/Diagram"
import * as Look from "effect-diagram/Look"
import * as Svg from "effect-diagram/Svg"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Effect from "effect/Effect"
import { chalkboard } from "../src/looks/chalkboard.ts"
import { road } from "./2-one-truck-two-scenes.ts"

const lesson: Flowchart = {
  nodes: [{ id: "read", label: "Read" }, { id: "try", label: "Try it" }, { id: "ask", label: "Ask" }],
  edges: [{ from: "read", to: "try" }, { from: "try", to: "ask", label: "stuck" }, { from: "ask", to: "try" }]
}

export const onTheBoard = Effect.gen(function*() {
  const { scene } = yield* Diagram.draw(Flowchart, lesson)
  return { flowchart: Svg.write(scene), truck: Svg.write(yield* road) }
}).pipe(Effect.provideService(Look.Current, chalkboard))
