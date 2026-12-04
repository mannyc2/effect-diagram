import * as Example from "../src/Example.ts"
import { faces, LINE, moods, REST } from "../src/character/Rig.ts"

const n = (v: number): string => String(Math.round(v * 100) / 100)

// The character's own rig, drawn: the three layers its poses blend, and the moods its face takes.
export default Example.make({
  id: "character-morph-split-merge",
  title: "Dot to line, split into stops, merge back",
  types: ["mindmap"],
  features: ["character", "morph"],
  level: 2,
  source: { from: "own", cite: "apps/docs/src/character/Rig.ts: REST, LINE, faces" },
  story: "The rig the character is drawn from. Its tour zips into a line, splits into the three layers, merges back and becomes a part.",
  format: "mermaid",
  text: [
    "mindmap",
    "  rig((\"the rig\"))",
    "    body[\"body\"]",
    `      radius[\"radius ${n(REST.radius)} px\"]`,
    `      squash[\"squash ${n(REST.squash)}, area kept\"]`,
    `      line[\"a line past ${LINE} radii\"]`,
    `      arrow[\"arrow ${n(REST.arrow)}\"]`,
    "    face[\"face\"]",
    `      lid[\"lid ${n(REST.lid)}\"]`,
    `      brows[\"brows ${n(REST.brows.lift)}, ${n(REST.brows.tilt)}\"]`,
    `      moods[\"${moods.length} moods\"]`,
    "    mouth[\"mouth\"]",
    `      open[\"open ${n(REST.mouth.open)}\"]`,
    `      curve[\"curve ${n(faces.neutral.mouth.curve)}\"]`
  ].join("\n")
})
