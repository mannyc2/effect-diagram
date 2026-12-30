/** The two skills written from the types served: how to write a diagram (`skill`) and how to write a film (`motionSkill`). */
import * as Agent from "@effect-diagram/agent/Agent"
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Script from "@effect-diagram/motion/Script"
import { describe, expect, it } from "@effect/vitest"
import * as Skill from "effect/ai/Skill"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Order from "effect/Order"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { Boxes, named } from "./boxes.ts"
import { Dot } from "./dot.ts"

const readJson = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Unknown))
/** A skill's file, which is a text. */
const pageOf = (files: Readonly<Record<string, string | Uint8Array>>, path: string) => {
  const page = files[path]
  return typeof page === "string" ? page : expect.fail(`no text at ${path}`)
}
/** A page's text before its last block of JSON, and what that block says. */
const parted = (page: string) =>
  Effect.gen(function*() {
    const [last, ...before] = Array.reverse(String.split(page, "```json\n"))
    expect(last).toMatch(/\n```\n$/)
    return { before: Array.join(Array.reverse(before), "```json\n"), json: yield* readJson(String.slice(0, -5)(last)) }
  })

describe("skill", () => {
  it.effect("is how to go about it, a line a type, and a page a type with its example and its Schema", () =>
    Effect.gen(function*() {
      const files = Skill.toFiles(Agent.skill([Boxes, named("lanes", "Work by who does it.", "Dates.")]))
      expect(Array.sort(Record.keys(files), Order.String)).toEqual(["SKILL.md", "types/boxes.md", "types/lanes.md"])
      const skill = files["SKILL.md"]
      expect(skill).toMatch(/^---\n"name": "effect-diagram"\n/)
      expect(skill).toContain(
        `${Agent.instructions}\n\n- boxes: Boxes and the lines between them. See types/boxes.md.\n` +
          "- lanes: Work by who does it. See types/lanes.md."
      )
      const { before, json } = yield* parted(pageOf(files, "types/lanes.md"))
      expect(before).toBe(
        "# lanes\n\nUse: Work by who does it.\n\nAvoid: Dates.\n\nExample, in the line form:\n\n" +
          "```\nlanes\na \"Hi\"\nb\na -> b\n```\n\nJSON Schema:\n\n"
      )
      expect(json).toEqual(Diagram.toJsonSchema(Boxes))
    }))

  const names: ReadonlyArray<readonly [string, ReadonlyArray<string>, ReadonlyArray<string>]> = [
    ["its own where that is one", ["xy-chart_2"], ["xy-chart_2"]],
    ["its letters and digits, what stands between them one dash", ["a & b.c"], ["a-b-c"]],
    ["no way out of the folder", ["../../etc/passwd"], ["etc-passwd"]],
    ["`diagram` where nothing of it is left", ["…"], ["diagram"]],
    ["a number after it where it is taken", ["a", "a", " a."], ["a", "a-2", "a-3"]]
  ]
  for (const [name, types, pages] of names) {
    it(`names a type's page ${name}`, () => {
      const files = Skill.toFiles(Agent.skill(Array.map(types, (t) => named(t))))
      expect(new Set(Record.keys(files))).toEqual(new Set(["SKILL.md", ...Array.map(pages, (p) => `types/${p}.md`)]))
    })
  }
})

describe("motionSkill", () => {
  const files = Skill.toFiles(Agent.motionSkill([Boxes, Dot]))

  it("is how to go about it, the facts, the codes and a line a character, with the film's Schema beside", () => {
    expect(Array.sort(Record.keys(files), Order.String)).toEqual([
      "SKILL.md",
      "characters/boxes.md",
      "characters/dot.md",
      "film.schema.json"
    ])
    const lines = String.split(files["SKILL.md"], "\n")
    expect(files["SKILL.md"]).toContain(`${Agent.motionInstructions}\n\n## The facts every actor understands\n\n- `)
    expect(lines).toEqual(expect.arrayContaining([
      "- Arrived {on, near?, over?, by?, id?}: The actor is on a part of the page, beside or over another. A state.",
      "- Hovered {part, id?}: The actor is over a part. A contact.",
      expect.stringMatching(/^- LookedAt \{at, by\?, id\?\}: The camera looks at something from then on/),
      ...Array.map(Script.codes, (c) => `- \`${c.code}\` (${c.severity}): ${c.summary}`),
      "- boxes: Boxes and the lines between them. See characters/boxes.md.",
      "- dot: A dot that goes from part to part. See characters/dot.md."
    ]))
  })

  const pages: ReadonlyArray<readonly [string, string, unknown]> = [
    [
      "dot",
      "# dot\n\nUse: A dot that goes from part to part.\n\nIt moves by a manner of its own.\n\nFacts: Arrived, Posed, Pressed" +
      "\n\nPoses: rest, happy\n\nAn example first state:\n\n",
      { x: 20, y: 20, face: "rest" }
    ],
    [
      "boxes",
      "# boxes\n\nUse: Boxes and the lines between them.\n\nIt moves by patches to its model (Patched facts), blended.\n\n" +
      "Facts: Patched\n\nAn example first state:\n\n",
      { nodes: [{ id: "a", label: "Hi" }, { id: "b" }], links: [{ from: "a", to: "b" }] }
    ]
  ]
  for (const [name, start, first] of pages) {
    it.effect(`has a page for ${name}: how it moves, its facts and poses, a first state and its script's Schema`, () =>
      Effect.gen(function*() {
        const { before, json } = yield* parted(pageOf(files, `characters/${name}.md`))
        const [head, state = ""] = String.split(before, "```json\n")
        expect(head).toBe(start)
        const [example, rest] = String.split(state, "\n```\n")
        expect(yield* readJson(example)).toEqual(first)
        expect(rest).toBe("\nIts script's JSON Schema:\n\n")
        expect(json).toMatchObject({ dialect: "draft-2020-12", schema: { required: ["entries"] } })
      }))
  }

  it.effect("has the Schema of a film", () =>
    Effect.gen(function*() {
      expect(yield* readJson(pageOf(files, "film.schema.json"))).toMatchObject({
        dialect: "draft-2020-12",
        schema: { required: ["cast"], properties: { cast: { type: "array" }, rate: {}, page: {} } }
      })
    }))
})
