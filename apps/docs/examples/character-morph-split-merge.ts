import * as Array from "effect/Array"
import * as Number from "effect/Number"
import { faces, LINE, moods, REST } from "../src/character/Rig.ts"
import * as Example from "../src/Example.ts"

const n = (v: number): string => String(Number.round(v, 2))

// The character's own rig, drawn: the three layers its poses blend, and the moods its face takes.
export default Example.make({
  id: "character-morph-split-merge",
  title: "Dot to line, split into stops, merge back",
  types: ["mindmap"],
  features: ["character", "morph"],
  level: 2,
  source: { from: "own", cite: "apps/docs/src/character/Rig.ts: REST, LINE, faces" },
  story:
    "The rig the character is drawn from. Its tour zips into a line, splits into the three layers, merges back and becomes a part.",
  format: "mermaid",
  text: Array.join([
    "mindmap",
    "  rig((\"the rig\"))",
    "    body[\"body\"]",
    `      radius["radius ${n(REST.radius)} px"]`,
    `      squash["squash ${n(REST.squash)}, area kept"]`,
    `      line["a line past ${LINE} radii"]`,
    `      arrow["arrow ${n(REST.arrow)}"]`,
    "    face[\"face\"]",
    `      lid["lid ${n(REST.lid)}"]`,
    `      brows["brows ${n(REST.brows.lift)}, ${n(REST.brows.tilt)}"]`,
    `      moods["${moods.length} moods"]`,
    "    mouth[\"mouth\"]",
    `      open["open ${n(REST.mouth.open)}"]`,
    `      curve["curve ${n(faces.neutral.mouth.curve)}"]`
  ], "\n")
})
