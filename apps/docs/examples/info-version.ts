import * as Example from "../src/Example.ts"

export default Example.make({
  id: "info-version",
  title: "Which version drew this page",
  types: ["info"],
  features: ["mermaid"],
  level: 1,
  source: { from: "own", cite: "packages/effect-diagram/src/types/info (the version it draws)", at: "7501d5c2" },
  story: "The diagram a bug report pastes first: the library's version, drawn by the library.",
  format: "mermaid",
  text: `info showInfo`
})
