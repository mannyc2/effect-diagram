import * as Example from "../src/Example.ts"

export default Example.make({
  id: "state-promise",
  title: "A promise settles once",
  types: ["state"],
  features: ["mermaid"],
  level: 1,
  source: {
    from: "spec",
    cite: "ECMAScript 2025, §27.2 Promise Objects ([[PromiseState]], FulfillPromise, RejectPromise)",
    url: "https://tc39.es/ecma262/2025/#sec-promise-objects"
  },
  story: "Pending to fulfilled or rejected, and never back: the three values of a promise's [[PromiseState]].",
  format: "mermaid",
  text: `stateDiagram-v2
  [*] --> pending : new Promise
  pending --> fulfilled : FulfillPromise(value)
  pending --> rejected : RejectPromise(reason)
  fulfilled --> [*]
  rejected --> [*]`
})
