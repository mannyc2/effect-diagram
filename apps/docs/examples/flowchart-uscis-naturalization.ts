import * as Example from "../src/Example.ts"

export default Example.make({
  id: "flowchart-uscis-naturalization",
  title: "Ten steps to US citizenship",
  types: ["flowchart"],
  features: ["yaml"],
  level: 1,
  source: {
    from: "docs",
    cite: "USCIS, 10 Steps to Naturalization",
    url: "https://www.uscis.gov/citizenship/learn-about-citizenship/10-steps-to-naturalization"
  },
  story: "USCIS's ten steps, with its two early checks (already a citizen? eligible?) as decisions.",
  format: "yaml",
  text: `title: 10 Steps to Naturalization
layout:
  direction: TB
nodes:
  - id: s1
    label: "1. Determine if you are already a U.S. citizen"
    shape: diamond
  - id: already
    label: No need to apply
    shape: stadium
  - id: s2
    label: "2. Determine if you are eligible"
    shape: diamond
  - id: wait
    label: Not yet eligible
    shape: stadium
  - id: s3
    label: "3. Prepare your Form N-400"
  - id: s4
    label: "4. Submit your Form N-400 and pay your fees"
  - id: s5
    label: "5. Go to your biometrics appointment, if applicable"
  - id: s6
    label: "6. Complete the interview"
  - id: s7
    label: "7. Receive a decision from USCIS on your Form N-400"
  - id: s8
    label: "8. Receive a notice to take the Oath of Allegiance"
  - id: s9
    label: "9. Take the Oath of Allegiance to the United States"
  - id: s10
    label: "10. Understand your rights and responsibilities as a U.S. citizen"
    shape: stadium
edges:
  - { from: s1, to: already, label: "yes" }
  - { from: s1, to: s2, label: "no" }
  - { from: s2, to: wait, label: "no" }
  - { from: s2, to: s3, label: "yes" }
  - { from: s3, to: s4 }
  - { from: s4, to: s5 }
  - { from: s5, to: s6 }
  - { from: s6, to: s7 }
  - { from: s7, to: s8 }
  - { from: s8, to: s9 }
  - { from: s9, to: s10 }`
})
