import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Picture, Type } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { Timeline as Types } from "effect-diagram/types"
import { encoded, wordsOnWords } from "../harness.ts"

const reader = Mermaid.Timeline
const read = (text: string): Types.Model => Result.getOrThrow(reader.decode(text))

describe("timeline", () => {
  const text = `timeline\n  title Social\n  2002 : LinkedIn\n  2004 : Facebook : Google\n       : More\n  section Later\n    2006 : Twitter`

  it("reads periods, events and sections", () => {
    const model = read(text)
    expect(model.title).toBe("Social")
    expect(model.groups.map((group) => [group.section ?? null, group.periods.map((period) => period.label)])).toEqual([[null, ["2002", "2004"]], ["Later", ["2006"]]])
    expect(model.groups[0]?.periods[1]?.events).toEqual(["Facebook", "Google", "More"])
  })

  it("names a section, a period and an event by its words, which a period moved to another section keeps, and two of one name apart", () => {
    const model = read(text)
    const ids = (groups: typeof model.groups, direction: Types.Model["direction"] = "LR") =>
      Types.type.draw({ ...model, direction, groups }).marks.filter((mark) => ["section", "period", "event"].includes(mark.role)).map((mark) => mark.id).sort()
    const [first, later] = model.groups
    if (first === undefined || later === undefined) throw new Error("The timeline has two groups")
    const ours = ["event:Facebook", "event:Google", "event:LinkedIn", "event:More", "event:Twitter", "period:2002", "period:2004", "period:2006", "section:Later"]
    expect(ids(model.groups)).toEqual(ours)
    expect(ids(model.groups, "TD")).toEqual(ours)
    expect(ids([{ ...first, periods: first.periods.slice(1) }, { ...later, periods: [...first.periods.slice(0, 1), ...later.periods] }])).toEqual(ours)
    const [p2002] = first.periods
    if (p2002 === undefined) throw new Error("The first group has a period")
    expect(ids([{ ...first, periods: [...first.periods, p2002] }, later])).toEqual(expect.arrayContaining(["period:2002", "period:2002#2", "event:LinkedIn", "event:LinkedIn#2"]))
  })

  it("refuses an event with no period, at its line", () => {
    const failed = reader.decode(`timeline\n  : Alone`)
    expect(Result.isFailure(failed)).toBe(true)
    if (Result.isFailure(failed)) expect(failed.failure.problems[0]?.at?.line).toBe(2)
  })

  it("reads the direction", () => {
    expect(read(`timeline TD\n 1 : a`).direction).toBe("TD")
    expect(read(`timeline\n 1 : a`).direction).toBe("LR")
  })

  it("checks a group with no section after the first", () => {
    const model = { ...read(text), groups: [{ periods: [] }, { periods: [{ label: "", events: [] }] }] }
    expect(Types.type.check(model).map((problem) => problem.code)).toEqual(["timeline-section-missing", "timeline-period-label"])
  })

  it("draws across, down, and down when across has no room, with nothing on anything", () => {
    const model = read(text.replace("More", "More, and a very long wordthatcannotbreakanywhereatall in it"))
    const across = Types.type.draw(model)
    const down = Types.type.draw({ ...model, direction: "TD" })
    const folded = Types.type.draw(model, { room: 320 })
    for (const picture of [across, down, folded]) {
      expect(Picture.problems(picture)).toEqual([])
      expect(wordsOnWords(picture)).toEqual([])
    }
    expect(folded.width).toBeLessThan(across.width)
    expect(folded.height).toBeGreaterThan(across.height)
  })

  it("says the timeline in words", () => {
    expect(Types.type.describe(read(text))).toContain("- 2004: Facebook; Google; More")
  })

  it("round trips", () => {
    for (const source of [text, `---\nconfig:\n  timeline:\n    disableMulticolor: true\n---\ntimeline TD\n  section A\n    x : y`]) {
      const model = read(source)
      expect(read(encoded(reader, model))).toEqual(model)
    }
  })

  it("passes the type's own checks", () => {
    expect(Type.problems(Types.type, read(text))).toEqual([])
  })
})
