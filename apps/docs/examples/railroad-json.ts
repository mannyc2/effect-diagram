import * as Example from "../src/Example.ts"

export default Example.make({
  id: "railroad-json",
  title: "JSON's grammar",
  types: ["railroad"],
  features: ["look"],
  level: 1,
  source: {
    from: "spec",
    cite: "RFC 8259 §2–7 (The JavaScript Object Notation (JSON) Data Interchange Format)",
    url: "https://www.rfc-editor.org/rfc/rfc8259"
  },
  story:
    "The railroads json.org made famous, written from RFC 8259 §2–7: a value branches across the three literals, objects, arrays, numbers and strings. A look rule accents the container rules (object, member and array), and at 390 px nested optional and repeating sequences break cleanly into stacked rows.",
  format: "mermaid",
  text: `---
look:
  rules:
    - { when: { ids: [object, member, array] }, set: { fill: accentTint, stroke: accentLine } }
---
railroad-abnf-beta
  title RFC 8259 JSON grammar
  value = "false" / "null" / "true" / object / array / number / string ;
  object = "{" [ member *( "," member ) ] "}" ;
  member = string ":" value ;
  array = "[" [ value *( "," value ) ] "]" ;
  number = [ "-" ] int [ frac ] [ exp ] ;
  exp = ( "e" / "E" ) [ "-" / "+" ] 1*DIGIT ;
  string = quotation-mark *char quotation-mark ;`
})
