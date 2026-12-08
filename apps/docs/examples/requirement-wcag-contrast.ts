import * as Example from "../src/Example.ts"

export default Example.make({
  id: "requirement-wcag-contrast",
  title: "WCAG's contrast criteria, traced to the library's checks",
  types: ["requirement"],
  features: ["mermaid", "contrast", "a11y"],
  level: 2,
  source: {
    from: "spec",
    cite:
      "WCAG 2.2 (W3C Recommendation, 12 December 2024), SC 1.4.3 Contrast (Minimum) and SC 1.4.11 Non-text Contrast; the checks from packages/effect-diagram/src/Look.ts (audit, tint) and src/Scene.ts (lint) at aa05223d",
    url: "https://www.w3.org/TR/WCAG22/#contrast-minimum",
    at: "2026-12-03",
    licence: "W3C Document License"
  },
  story:
    "Two success criteria, each satisfied by the four looks, whose text keeps 4.5:1 and whose identifying lines keep 3:1 in light and dark, an author's colours washed by Look.tint until they do. Look.audit verifies both on a look's colour pairs; Scene.lint verifies the first on the drawing itself, every word against what it sits on, at 4.5:1 even where large text could take 3:1.",
  format: "mermaid",
  text: `requirementDiagram
  requirement "Contrast (Minimum)" {
    id: "SC 1.4.3"
    text: "Text has a contrast ratio of at least 4.5:1, large-scale text 3:1"
    risk: low
    verifymethod: test
  }
  requirement "Non-text Contrast" {
    id: "SC 1.4.11"
    text: "Parts of graphics required to understand the content have 3:1 against adjacent colours"
    risk: low
    verifymethod: test
  }
  element "The four looks" {
    type: "Look, and Look.tint for an author's colours"
  }
  element "Look.audit" {
    type: "function, on a look's colour pairs"
  }
  element "Scene.lint" {
    type: "function, on a drawing's words"
  }
  "The four looks" - satisfies -> "Contrast (Minimum)"
  "The four looks" - satisfies -> "Non-text Contrast"
  "Look.audit" - verifies -> "Contrast (Minimum)"
  "Look.audit" - verifies -> "Non-text Contrast"
  "Scene.lint" - verifies -> "Contrast (Minimum)"`
})
