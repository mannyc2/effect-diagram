// A page that draws a flowchart with the layered algorithm alone, effect-diagram/layered's `algorithm()`, by a
// flowchart made with it in place of its own: what test/bytes.test.ts builds to see which layouts such a page
// carries. The fixture is built, never run.
import { algorithm } from "../../src/draw/Layered.ts"
import * as Flowchart from "../../src/types/Flowchart.ts"

const LAYERED = Flowchart.withAlgorithms([algorithm()])

export const picture = LAYERED.draw(Flowchart.make({ title: "Two", nodes: { a: { label: "A" }, b: { label: "B" } }, edges: [{ from: "a", to: "b" }] }))
