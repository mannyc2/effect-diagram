/**
 * The motion skill: how an agent writes a film, generated from the Schemas as the diagram skill is. The loop, the
 * shared facts and the camera's, when a fact lands, what each Problem code means, the film's JSON Schema, and a page
 * per character with its facts, poses and script's JSON Schema.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Script from "@effect-diagram/motion/Script"
import * as View from "@effect-diagram/motion/View"
import * as Skill from "effect/ai/Skill"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as SchemaAST from "effect/SchemaAST"
import type { CastResult } from "./filmTypes.ts"
import { FilmInput } from "./filmTypes.ts"
import { characterInFull, motionInstructions } from "./filmVerbs.ts"
import { prettyJson, safeSlug } from "./skill.ts"

const pretty = (u: unknown): string => Result.getOrElse(prettyJson(u), () => "{}")

/** A fact's tag: its `_tag` field's literal. */
const tagOf = (o: SchemaAST.Objects): string =>
  Option.match(Array.findFirst(o.propertySignatures, (p) => p.name === "_tag"), {
    onNone: () => "",
    onSome: (p) => (SchemaAST.isLiteral(p.type) ? globalThis.String(p.type.literal) : "")
  })

/** A union of facts, a line each: its tag, its fields (`?` when optional) and what it means. */
const factLines = (facts: Schema.Top): ReadonlyArray<string> =>
  Array.flatMap(SchemaAST.isUnion(facts.ast) ? facts.ast.types : [facts.ast], (m) => {
    if (!SchemaAST.isObjects(m)) return []
    const fields = Array.filterMap(m.propertySignatures, (p) =>
      p.name === "_tag"
        ? Result.failVoid
        : Result.succeed(`${globalThis.String(p.name)}${SchemaAST.isOptional(p.type) ? "?" : ""}`))
    return [`- ${tagOf(m)} {${Array.join(fields, ", ")}}: ${SchemaAST.resolveDescription(m) ?? ""}`]
  })

const TIMING = `## When a fact lands

- \`at\`: ms from the film's start. The fact's moment lands on the first frame at or after it.
- \`word\`: a word of the film's \`narration\`: the fact's moment lands when the narration says it. A word it
  never says is \`script/unknown-word\`, and its fact follows the one before it. Of a word said more than once, say which
  use: \`{"line": "L04", "word": "ask", "nth": 2}\`, by the \`line\` its narration names, its place there (1 the first),
  or both. Without, the fact lands on the first, with \`script/ambiguous-word\`.
- Neither: the fact follows the one before it, once that move is done and the actor's least hold has passed.
- A timed fact pins one moment of its move: the one its actor names (a press's contact, a hop's touchdown, a pose's
  start), else the move's end. The move's keys are fitted before it; a move that can't fit lands late
  (\`script/no-room\`, with how late and the moments it could pin instead).
- Entries go in time order: a fact pinned before the one before it is \`script/pin-order\`, and follows it instead.
- Moments, contacts and spans name the entry they came from (\`fact\`, \`index\`), and keep a fact's \`id\`.
- The page's scroll (\`scroll\`) takes Scrolled facts; the camera (\`camera.shots\`) takes LookedAt and Followed. The
  cast rides the scroll unless \`fixed\`, and the camera watches the cast.`

/** One code a line: its code, severity and meaning. */
const codeLines: ReadonlyArray<string> = /*#__PURE__*/ Array.map(
  Script.codes,
  (c) => `- \`${c.code}\` (${c.severity}): ${c.summary}`
)

/** A character's page: its use, how it moves, its facts and poses, an example first state and its script's Schema. */
const pageOf = (c: Extract<CastResult, { readonly _tag: "Character" }>): string =>
  Array.join([
    `# ${c.type}`,
    "",
    `Use: ${c.use}`,
    "",
    c.moving ? "It moves by a manner of its own." : "It moves by patches to its model (Patched facts), blended.",
    "",
    `Facts: ${Array.join(c.facts, ", ")}`,
    ...(c.poses.length === 0 ? [] : ["", `Poses: ${Array.join(c.poses, ", ")}`]),
    "",
    "An example first state:",
    "",
    "```json",
    pretty(c.first),
    "```",
    "",
    "Its script's JSON Schema:",
    "",
    "```json",
    pretty(c.script),
    "```",
    ""
  ], "\n")

/**
 * The motion skill for these types: how to write a film (the loop, the facts, when a fact lands and what each code
 * means), the film's JSON Schema, and a page per character, generated from the Schemas.
 * @stability unstable
 */
export const motionSkill = (types: ReadonlyArray<Diagram.Any>): Skill.Skill => {
  const used = new Set<string>()
  const characters = Array.map(
    types,
    (d) => ({ c: characterInFull(d), file: `characters/${safeSlug(d.name, used)}.md` })
  )
  return Skill.make({
    frontmatter: {
      name: "effect-diagram-motion",
      description:
        "Film diagrams and characters with effect-diagram: a script of facts for each line, planned, looked" +
        " at as stills, and recorded."
    },
    instructions: Array.join([
      motionInstructions,
      "",
      "## The facts every actor understands",
      "",
      ...factLines(Script.Fact),
      "",
      "## The camera's facts",
      "",
      ...factLines(View.Fact),
      "",
      TIMING,
      "",
      "## What each problem code means",
      "",
      ...codeLines,
      "",
      "## The film and its characters",
      "",
      "The film's JSON Schema is film.schema.json. Each character's page has its facts, poses and script:",
      "",
      ...Array.map(characters, ({ c, file }) => `- ${c.type}: ${c.use} See ${file}.`)
    ], "\n"),
    files: {
      "film.schema.json": `${pretty(Schema.toJsonSchemaDocument(FilmInput))}\n`,
      ...Record.fromEntries(Array.map(characters, ({ c, file }) => [file, pageOf(c)]))
    }
  })
}
