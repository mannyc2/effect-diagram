import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Picture, Type } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { Journey as Types } from "effect-diagram/types"
import { encoded, wordsOnWords } from "../harness.ts"
import { wordsOf } from "../labelled.ts"

const reader = Mermaid.Journey
const read = (text: string): Types.Model => Result.getOrThrow(reader.decode(text))

describe("journey", () => {
  const text = `journey\n  title Day\n  Wake: 2: Me\n  section Work\n    Tea: 5: Me, Cat\n    Email: 1: Me\n    Lunch: 3`

  it("reads tasks, scores and people, and the tasks before a section", () => {
    const model = read(text)
    expect(model.groups.map((group) => [group.section ?? null, group.tasks.map((task) => task.label)])).toEqual([[null, ["Wake"]], ["Work", ["Tea", "Email", "Lunch"]]])
    expect(model.groups[1]?.tasks[0]).toEqual({ label: "Tea", score: 5, people: ["Me", "Cat"] })
    expect(Types.actors(model)).toEqual(["Cat", "Me"])
  })

  it("refuses a task with no score, at its line", () => {
    const failed = reader.decode(`journey\n  Tea`)
    expect(Result.isFailure(failed)).toBe(true)
    if (Result.isFailure(failed)) expect(failed.failure.problems[0]?.at?.line).toBe(2)
  })

  it("keeps a score that isn't a number and checks it", () => {
    const model = read(`journey\n  Tea: lots: Me\n  Bun: 9`)
    expect(Types.type.check(model).map((problem) => problem.code)).toEqual(["journey-score", "journey-score-range"])
    expect(Types.type.check(model)[1]?.change).toMatchObject({ value: 5 })
  })

  it("draws across and down, with nothing on anything", () => {
    const model = read(text.replace("Lunch", "Lunch at a very long wordthatcannotbreakanywhereatall place"))
    const across = Types.type.draw(model)
    const down = Types.type.draw(model, { room: 320 })
    for (const picture of [across, down]) {
      expect(Picture.problems(picture)).toEqual([])
      expect(wordsOnWords(picture)).toEqual([])
    }
    expect(down.width).toBeLessThan(across.width)
    expect(across.marks.filter((mark) => mark.role === "face").map((mark) => mark.kind)).toEqual(["sad", "happy", "sad", "neutral"])
  })

  it("names a task by its label, a section by its name and a person by theirs, across and down, which a reorder keeps", () => {
    const ids = (journey: string, room?: number): ReadonlyArray<string> =>
      Types.type.draw(read(journey), room === undefined ? {} : { room }).marks.map((mark) => mark.id).filter((id) => /^(task|face|section):/.test(id)).sort()
    const across = ids(text)
    expect(across).toEqual(expect.arrayContaining(["task:Wake", "face:Tea", "task:Tea:actor:Cat", "task:Email:label", "section:Work", "section:Work:label"]))
    const reordered = `journey\n  title Day\n  Wake: 2: Me\n  section Work\n    Lunch: 3\n    Email: 1: Me\n    Tea: 5: Cat, Me`
    expect(ids(reordered)).toEqual(across)
    const down = ids(text, 320)
    // Down, a section's name is under the id of its name across, as no band is drawn to take `section:Work`.
    expect(down).toEqual(expect.arrayContaining(["task:Wake", "face:Tea", "task:Tea:actor:Cat:label", "task:Tea:score", "section:Work:label"]))
    // Every task but the last has a link to the next, in the order the tasks are written.
    expect(down.filter((id) => id.endsWith(":next"))).toEqual(["task:Email:next", "task:Tea:next", "task:Wake:next"])
    // Two tasks of one label, or two people of one name on a task, are numbered in order.
    expect(ids(`journey\n  section Work\n    Tea: 5: Me, Me\n    Tea: 1`)).toEqual(expect.arrayContaining(["task:Tea", "task:Tea#2", "task:Tea:actor:Me", "task:Tea:actor:Me#2"]))
  })

  /**
   * Mermaid hides a code such as `#quot;` behind characters of its own before it parses, so the `#` and `;` that
   * end a journey's texts end none at a code, and it draws the character.
   */
  const coded = "journey\n  title My day #quot;off#quot;\n  section Go #quot;home#quot;\n    Make tea #quot;hot#quot;: 5: Me #amp; you, Cat\n"

  it("keeps a code as it is written, in a title, a section, a task and a person", () => {
    expect(read(coded)).toEqual({
      title: "My day #quot;off#quot;",
      groups: [{ section: "Go #quot;home#quot;", tasks: [{ label: "Make tea #quot;hot#quot;", score: 5, people: ["Me #amp; you", "Cat"] }] }]
    })
    // A code at the start of a line is a task's first character, where a `#` alone starts a comment.
    expect(read("journey\n  #quot;Make#quot; tea: 5\n").groups[0]?.tasks[0]?.label).toBe("#quot;Make#quot; tea")
  })

  it("draws the character a code stands for", () => {
    expect(wordsOf(Types.type.draw(read(coded)))).toEqual(expect.arrayContaining(['My day "off"', 'Go "home"', 'Make tea "hot"', "Me & you", "Cat"]))
  })

  it("still ends a text at a `#` or a `;` that is no code's", () => {
    expect(read("journey\n  title My day # off\n  Make tea: 5: Me # and you\n")).toEqual({ title: "My day", groups: [{ tasks: [{ label: "Make tea", score: 5, people: ["Me"] }] }] })
    const line = "  Make #quot;hot#quot; tea: 5: Me; Cat"
    const refused = reader.decode(`journey\n${line}\n`)
    expect(Result.isFailure(refused) ? refused.failure.problems[0]?.at : undefined).toEqual({ line: 2, column: line.indexOf("; Cat") + 1, source: line })
  })

  it("says the journey in words", () => {
    expect(Types.type.describe(read(text))).toContain("- Tea: 5, Me, Cat")
  })

  it("round trips", () => {
    const model = read(text)
    expect(read(encoded(reader, model))).toEqual(model)
  })

  it("passes the type's own checks", () => {
    expect(Type.problems(Types.type, read(text))).toEqual([])
  })
})
