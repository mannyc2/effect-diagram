import * as Array from "effect/Array"
import * as Example from "../src/Example.ts"

// The six official languages of the United Nations, each named in itself as Unicode CLDR names it (a locale's name
// for its own language), with its English name under it.
const languages = [
  ["ar", "العربية", "Arabic"],
  ["zh", "中文", "Chinese"],
  ["en", "English", "English"],
  ["fr", "français", "French"],
  ["ru", "русский", "Russian"],
  ["es", "español", "Spanish"]
] as const

export default Example.make({
  id: "layout-scripts",
  title: "Labels in six scripts",
  types: ["mindmap"],
  features: ["room", "look"],
  level: 2,
  source: {
    from: "data",
    cite:
      "United Nations, Official Languages (Arabic, Chinese, English, French, Russian and Spanish); Unicode CLDR, each language's name in its own locale",
    url: "https://www.un.org/en/our-work/official-languages",
    at: "2026-12-04"
  },
  story:
    "The United Nations' six official languages, each named in itself: Arabic, written right to left, Chinese in Han characters, Russian in Cyrillic, and English, French and Spanish in Latin letters. Every label is measured in the look's font before layout, so each box is sized for its own script; Geist has no Arabic or Han letters, so those two are measured with the built-in tables' widths for them.",
  format: "mermaid",
  text: Array.join([
    "mindmap",
    "  root((The UN's official languages))",
    ...Array.flatMap(languages, ([code, own, english]) => [`    ${code}[${own}]`, `      ${code}_en(${english})`])
  ], "\n")
})
