/** The Agent Skill: the loop an agent follows and a page per type, generated from the types' Schemas. */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Skill from "effect/ai/Skill"
import * as Array from "effect/Array"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { linesOf } from "./read.ts"
import { instructions } from "./verbs.ts"

export const prettyJson = /*#__PURE__*/ Schema.encodeUnknownResult(
  /*#__PURE__*/ Schema.fromJsonString(Schema.Unknown, { space: 2 })
)

/** A name as one safe file name: its own when it is one, else its letters, digits, `_` and `-`, numbered once taken. */
export const safeSlug = (name: string, used: Set<string>): string => {
  const base = /^[A-Za-z0-9_-]+$/.test(name)
    ? name
    : String.replace(String.replace(name, /[^A-Za-z0-9_-]+/g, "-"), /^-+|-+$/g, "") || "diagram"
  let candidate = base
  for (let n = 2; used.has(candidate); n++) candidate = `${base}-${n}`
  used.add(candidate)
  return candidate
}

/**
 * An Agent Skill generated from the Schemas: the loop to follow and one page per type.
 * Sanitizes diagram names to single safe filename segments under `types/` (never allowing path traversal).
 * @stability unstable
 */
export const skill = (types: ReadonlyArray<Diagram.Any>): Skill.Skill => {
  const used = new Set<string>()
  const entries = Array.map(types, (d) => ({ d, file: `types/${safeSlug(d.name, used)}.md` }))
  return Skill.make({
    frontmatter: {
      name: "effect-diagram",
      description: "Draw, check and edit diagrams (flowcharts, sequences, charts, maps) as data with effect-diagram."
    },
    instructions: Array.join([
      instructions,
      "",
      ...Array.map(entries, ({ d, file }) => `- ${d.name}: ${d.guide.use} See ${file}.`)
    ], "\n"),
    files: Record.fromEntries(Array.map(entries, ({ d, file }) => [
      file,
      `# ${d.name}\n\nUse: ${d.guide.use}\n\nAvoid: ${d.guide.avoid}\n\nExample, in the line form:\n\n\`\`\`\n${
        String.trimEnd(linesOf(d, d.guide.example))
      }\n\`\`\`\n\nJSON Schema:\n\n\`\`\`json\n${
        Result.getOrElse(prettyJson(Diagram.toJsonSchema(d)), () => "{}")
      }\n\`\`\`\n`
    ]))
  })
}
