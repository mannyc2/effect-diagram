import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "wcag22.json",
  Schema.Struct({
    items: Schema.Array(Schema.Struct({
      kind: Schema.Literals(["principle", "guideline", "criterion"]),
      number: Schema.String,
      title: Schema.String,
      level: Schema.optionalKey(Schema.Literals(["A", "AA", "AAA", ""]))
    }))
  })
)

// The Recommendation's numbering is its tree: 1.4.3 belongs to 1.4, which belongs to 1. A criterion says its level in
// words and a look rule tints it as well (AA in the accent, AAA muted), so colour is never the only sign of a level,
// as 1.4.1 asks. 4.1.1 has no level: it is obsolete and removed.
const id = (number: string) => `n${number}`
const levels = { A: 0, AA: 0, AAA: 0 }
const nodes = Array.map(value.items, (i) => {
  const parent = i.kind === "principle" ? "wcag" : id(String.replace(i.number, /\.\d+$/, ""))
  const level = i.level === undefined || i.level === "" ? undefined : i.level
  if (level !== undefined) levels[level] += 1
  const label = `${i.number} ${i.title}${level === undefined ? "" : `, ${level}`}`
  return [
    `  - id: ${id(i.number)}`,
    `    label: "${label}"`,
    `    parent: ${parent}`,
    ...(level === undefined ? [] : [`    class: ${level}`])
  ]
})

export default Example.make({
  id: "mindmap-wcag22",
  title: "WCAG 2.2: four principles, their guidelines, every success criterion by level",
  types: ["mindmap"],
  features: ["yaml", "look", "a11y"],
  level: 2,
  source: {
    from: "spec",
    cite:
      "W3C, Web Content Accessibility Guidelines (WCAG) 2.2, W3C Recommendation: its principles, guidelines and success criteria",
    url: "https://www.w3.org/TR/WCAG22/",
    at: "2026-12-04"
  },
  story:
    `Perceivable, Operable, Understandable and Robust, each guideline under its principle and each criterion under its guideline: ${levels.A} at level A, ${levels.AA} at AA and ${levels.AAA} at AAA, the level written beside each and tinted by a look rule.`,
  format: "yaml",
  data: [data],
  text: Array.join([
    "title: WCAG 2.2",
    "description: The principles, guidelines and success criteria of WCAG 2.2, each criterion with its conformance level.",
    "look:",
    "  rules:",
    "    - when: { collection: nodes, class: AA }",
    "      set: { color: accentText }",
    "    - when: { collection: nodes, class: AAA }",
    "      set: { color: text2 }",
    "nodes:",
    "  - id: wcag",
    "    label: WCAG 2.2",
    "    shape: circle",
    ...nodes.flat()
  ], "\n")
})
