import * as Array from "effect/Array"
import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import edit from "./motion-edit-plays.ts"

export default Example.make({
  id: "motion-reduced",
  title: "The same change for a reader who asks for less motion",
  types: ["flowchart"],
  features: ["motion", "a11y"],
  level: 1,
  source: { ...edit.source, cite: `${edit.source.cite} (the edit of motion-edit-plays)` },
  story:
    "The edit of motion-edit-plays, planned twice. Motion.reduced keeps where everything ends and how long it takes, but nothing travels: each moved part fades out where it was and in where it lands. The board plays this form when the reader's system asks for reduced motion.",
  format: edit.format,
  text: edit.text,
  ...(edit.data === undefined ? {} : { data: edit.data }),
  also: Array.map(edit.also ?? [], (a) => ({ ...a, caption: "After the edit" })),
  code: code("motion-reduced.ts")
})
