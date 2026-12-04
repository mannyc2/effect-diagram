import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import box from "./block-css-box-model.ts"

export default Example.make({
  id: "cli-types-marks-look",
  title: "List types, dump marks, look at a picture",
  types: ["block"],
  features: ["cli"],
  level: 1,
  source: box.source,
  story:
    "Three commands on the CSS box model: effect-diagram types lists the 33 types with what each draws; draw box.mmd --as parts gives every part's pointer, role and box, the content's inside the padding's inside the border's inside the margin's; draw box.mmd --png box.png writes the picture to look at.",
  format: "mermaid",
  text: box.text,
  code: code("cli-types-marks-look.ts")
})
