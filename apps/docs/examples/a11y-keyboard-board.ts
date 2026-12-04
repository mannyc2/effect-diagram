import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import uscis from "./flowchart-uscis-naturalization.ts"

export default Example.make({
  id: "a11y-keyboard-board",
  title: "Pin, zoom and walk a board from the keyboard",
  types: ["flowchart"],
  features: ["a11y", "keyboard", "pin", "zoom"],
  level: 2,
  source: { ...uscis.source, cite: `${uscis.source.cite} (the flow of flowchart-uscis-naturalization)` },
  story:
    "The naturalization flow on a board with pinning on, driven by keys alone: the arrows walk the steps and pin each one, Enter picks a part up and Escape puts it back, End and Home jump to the ends, + zooms and 0 resets. The live region says each step, as a screen reader hears it, a part put back and each zoom among them.",
  format: uscis.format,
  text: uscis.text,
  ...(uscis.data === undefined ? {} : { data: uscis.data }),
  code: code("a11y-keyboard-board.ts")
})
