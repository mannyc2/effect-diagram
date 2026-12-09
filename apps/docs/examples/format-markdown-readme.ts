import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import { fences, pages } from "./code/format-markdown-readme.ts"

const block = (page: string) => {
  const first = Option.flatMap(Array.findFirst(pages, ([path]) => path === page), ([, md]) => Array.head(fences(md)))
  if (Option.isNone(first)) throw new Error(`no fenced block in ${page}`)
  return String.trimEnd(first.value.text)
}

export default Example.make({
  id: "format-markdown-readme",
  title: "Every diagram in a README",
  types: ["flowchart", "pie"],
  features: ["markdown", "check"],
  level: 2,
  source: {
    from: "own",
    cite:
      "the Agent Skill's pages for flowchart and pie (Agent.skill, as effect-diagram types --skill writes them); at rewrite README.md holds no diagram and docs/GUIDE.md is gone",
    command:
      "bun --conditions=@effect-diagram/source node_modules/effect-diagram-cli/bin/effect-diagram.ts types --skill <folder>",
    at: "8d9c1637"
  },
  story:
    "The Agent Skill's pages for flowchart and pie, read as Markdown: each has two fenced blocks. The first, untagged, reads as the line form, so it is typed (a flowchart, a pie), checked (no problems) and drawn, here and in words; the second, tagged json, is the type's JSON Schema and names no diagram type, which the check says. The repository's README holds no diagram, so the skill's pages stand in for it.",
  format: "lines",
  text: block("types/flowchart.md"),
  also: [{ caption: "The pie page's block", text: block("types/pie.md") }],
  code: code("format-markdown-readme.ts")
})
