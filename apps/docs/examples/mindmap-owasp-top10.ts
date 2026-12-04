import * as Example from "../src/Example.ts"

// The list as the release's index page gives it, A01 to A10, under the release's name.
const top10 = [
  "Broken Access Control",
  "Security Misconfiguration",
  "Software Supply Chain Failures",
  "Cryptographic Failures",
  "Injection",
  "Insecure Design",
  "Authentication Failures",
  "Software or Data Integrity Failures",
  "Security Logging and Alerting Failures",
  "Mishandling of Exceptional Conditions"
]

export default Example.make({
  id: "mindmap-owasp-top10",
  title: "The OWASP Top 10:2025",
  types: ["mindmap"],
  features: ["yaml"],
  level: 1,
  source: {
    from: "docs",
    cite: "OWASP Top 10 Team, OWASP Top 10:2025, the Top 10:2025 List",
    url: "https://owasp.org/Top10/2025/",
    at: "2026-12-04",
    licence: "CC BY 3.0"
  },
  story: "The ten risk categories of the 2025 release, A01 to A10, as OWASP publishes them.",
  format: "yaml",
  text: [
    "title: OWASP Top 10:2025",
    "nodes:",
    "  - id: top10",
    "    label: OWASP Top 10:2025",
    "    shape: circle",
    ...top10.flatMap((name, i) => {
      const a = `A${String(i + 1).padStart(2, "0")}`
      return [`  - id: ${a.toLowerCase()}`, `    label: "${a} ${name}"`, "    parent: top10"]
    })
  ].join("\n")
})
