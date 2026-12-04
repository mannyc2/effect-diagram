import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import uscis from "./flowchart-uscis-naturalization.ts"

export default Example.make({
  id: "room-phone-desktop",
  title: "The same flow at 390 and 1200 px",
  types: ["flowchart"],
  features: ["room"],
  level: 1,
  source: { ...uscis.source, cite: `${uscis.source.cite} (the model of flowchart-uscis-naturalization)` },
  story:
    "One model, the forms the room chooses: wide where there is width, and the narrow form, one column down a rail, on a phone. The first drawing re-forms as the window changes width; the second is fixed at 390 px.",
  format: uscis.format,
  text: uscis.text,
  ...(uscis.data === undefined ? {} : { data: uscis.data }),
  also: [{ caption: "Fixed at 390 px, a phone's width", width: 390 }],
  code: code("room-phone-desktop.ts")
})
