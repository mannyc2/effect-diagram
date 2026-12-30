/** One flowchart in four styles: laid out once, then painted four times. A program gives it `Layers.headless`. */
import * as Diagram from "effect-diagram/Diagram"
import * as Scene from "effect-diagram/Scene"
import * as Svg from "effect-diagram/Svg"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Effect from "effect/Effect"
import * as Record from "effect/Record"
import { all } from "../src/looks.ts"

const order: Flowchart = {
  nodes: [
    { id: "order", label: "Order" },
    { id: "stock", label: "In stock?", shape: "diamond" },
    { id: "pack", label: "Pack it" },
    { id: "wait", label: "Wait for more" },
    { id: "ship", label: "Ship it" }
  ],
  edges: [
    { from: "order", to: "stock" },
    { from: "stock", to: "pack", label: "yes" },
    { from: "stock", to: "wait", label: "no" },
    { from: "wait", to: "stock" },
    { from: "pack", to: "ship" }
  ]
}

/** An SVG for each style, by its name. */
export const fourStyles = Effect.map(
  Diagram.draw(Flowchart, order),
  ({ scene }) => Record.map(all, (look) => Svg.write(Scene.repaint(scene, look)))
)
