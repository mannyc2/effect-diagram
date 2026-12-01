import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Mark, Picture, Type } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { Ishikawa as Types } from "effect-diagram/types"
import { encoded, wordsOnWords } from "../harness.ts"

const reader = Mermaid.Ishikawa
const read = (text: string): Types.Model => Result.getOrThrow(reader.decode(text))

/** The one of a list that passes, and an error where none does or more than one. */
const only = <A>(items: ReadonlyArray<A>, is: (item: A) => boolean, what: string): A => {
  const [found, ...more] = items.filter(is)
  if (found === undefined || more.length > 0) throw new Error(`${found === undefined ? 0 : more.length + 1} of ${what} where one was asked for`)
  return found
}

const markOf = (picture: Mark.Picture, is: (mark: Mark.Mark) => boolean): Mark.Mark => only(picture.marks, is, `the marks ${picture.marks.map((mark) => mark.id).join(", ")}`)

const said = (mark: Mark.Mark): string => (mark.words?.lines ?? []).map((line) => line.runs.map((run) => run.text).join("")).join("\n")

type Line = Readonly<{ from: Mark.Point; to: Mark.Point }>

/** The straight lines a path draws, each from where the pen is set down to where it is drawn to. */
const linesOf = (picture: Mark.Picture, id: string): ReadonlyArray<Line> => {
  const shape = markOf(picture, (mark) => mark.id === id).shape
  if (shape.type !== "path") throw new Error(`${id} is no path`)
  const lines: Array<Line> = []
  let from: Mark.Point | undefined
  for (const segment of shape.segments) {
    if (segment[0] === "M") from = { x: segment[1], y: segment[2] }
    else if (segment[0] === "L" && from !== undefined) lines.push({ from, to: { x: segment[1], y: segment[2] } })
  }
  return lines
}

/** How far a point is from a line between its two ends. */
const off = (point: Mark.Point, line: Line): number => {
  const [dx, dy] = [line.to.x - line.from.x, line.to.y - line.from.y]
  const along = Math.max(0, Math.min(1, ((point.x - line.from.x) * dx + (point.y - line.from.y) * dy) / (dx * dx + dy * dy)))
  return Math.hypot(point.x - (line.from.x + along * dx), point.y - (line.from.y + along * dy))
}

describe("ishikawa", () => {
  const fish = `ishikawa-beta\n  Late delivery\n  People\n    Tired\n    Untrained\n      No manual\n  Process\n    Slow sign-off\n  Tools\n  Weather\n    Snow\n`

  it("reads the effect, the categories and the causes", () => {
    const model = read(fish)
    expect(model.effect?.text).toBe("Late delivery")
    expect(model.effect?.children.map((cause) => cause.text)).toEqual(["People", "Process", "Tools", "Weather"])
    expect(model.effect?.children[0]?.children[1]?.children[0]?.text).toBe("No manual")
  })

  it("reads a diagram with no effect, and refuses text before the keyword", () => {
    expect(read("ishikawa-beta\n").effect).toBeUndefined()
    const failed = reader.decode("hello\nishikawa-beta")
    expect(Result.isFailure(failed)).toBe(true)
    if (Result.isFailure(failed)) expect(failed.failure.problems[0]?.at?.line).toBe(1)
  })

  it("checks for an effect and for words", () => {
    expect(Types.type.check({ title: "" }).map((problem) => problem.code)).toEqual(["ishikawa-empty"])
    expect(Types.type.check(Types.make({ effect: { text: "E", children: [{ text: " " }] } })).map((problem) => problem.path)).toEqual(["effect.children[0].text"])
  })

  it("draws with nothing on anything, whole and as a list", () => {
    const model = read(fish.replace("Tired", "Tired out after a very long wordthatcannotbreakanywhereatall shift"))
    for (const room of [undefined, 300]) {
      const picture = Types.type.draw(model, { room })
      expect(Picture.problems(picture)).toEqual([])
      expect(wordsOnWords(picture)).toEqual([])
    }
    const narrow = Types.type.draw(model, { room: 300 })
    const whole = Types.type.draw(model)
    expect(narrow.width).toBeLessThan(whole.width)
  })

  it("names a category by its words and a cause by the words from its category down, in the fish and the list, which a reorder keeps", () => {
    const ids = (model: Types.Model, room?: number): ReadonlyArray<string> =>
      Types.type.draw(model, room === undefined ? {} : { room }).marks.map((mark) => mark.id).filter((id) => /^(head|category|cause)/.test(id)).sort()
    const model = Types.make({
      effect: { text: "Late", children: [{ text: "People", children: [{ text: "Tired", children: [{ text: "Shifts" }] }, { text: "Training" }] }, { text: "Methods", children: [{ text: "Training" }] }] }
    })
    const fish = ids(model)
    expect(fish).toEqual(expect.arrayContaining(["head", "category:People", "category:People:bones", "cause:People/Tired", "cause:People/Tired/Shifts", "cause:People/Training", "cause:Methods/Training"]))
    const effect = model.effect
    if (effect === undefined) throw new Error("The diagram has an effect")
    const [people, methods] = effect.children
    if (people === undefined || methods === undefined) throw new Error("The diagram has two categories")
    const turned = { ...model, effect: { ...effect, children: [methods, { ...people, children: [...people.children].reverse() }] } }
    expect(ids(turned)).toEqual(fish)
    // The list a narrow room gives names each part as the fish does.
    const list = ids(model, 200)
    expect(list).toEqual(expect.arrayContaining(["head", "head:label", "category:People", "category:People:label", "category:People:edge", "cause:People/Tired/Shifts", "cause:People/Tired/Shifts:edge"]))
    expect(ids(turned, 200)).toEqual(list)
    // Two causes under one category that say the same are numbered.
    const twice = Types.make({ effect: { text: "Late", children: [{ text: "People", children: [{ text: "Tired" }, { text: "Tired" }] }] } })
    expect(ids(twice)).toEqual(expect.arrayContaining(["cause:People/Tired", "cause:People/Tired#2"]))
  })

  it("starts each cause's line on the line of the cause it is under", () => {
    // One category with a chain of causes under it. `one` is a level line from the category's bone, `two` a twig
    // that hangs from `one` and runs beside the bone, and `three` a level line again, from the twig.
    const picture = Types.type.draw(Types.make({ effect: { text: "E", children: [{ text: "C", children: [{ text: "one", children: [{ text: "two", children: [{ text: "three" }] }] }] }] } }))
    const [bone, ...lines] = linesOf(picture, "category:C:bones")
    const heightOf = (words: string): number => Mark.middle(markOf(picture, (mark) => mark.role === "cause" && said(mark) === words)).y
    // A cause's line ends level with its words, and a level line starts there too.
    const lineOf = (words: string): Line => only(lines, (line) => Math.abs(line.to.y - heightOf(words)) < 0.2, `the lines that end level with ${words}`)
    const [one, two, three] = [lineOf("one"), lineOf("two"), lineOf("three")]
    expect([one.from.y === one.to.y, two.from.y === two.to.y, three.from.y === three.to.y]).toEqual([true, false, true])
    if (bone === undefined) throw new Error("the category has no bone")
    expect(off(one.from, bone)).toBeLessThan(0.2)
    expect(off(two.from, one)).toBeLessThan(0.2)
    expect(off(three.from, two)).toBeLessThan(0.2)
    // Each line runs from where it starts out towards the tail, with its words past its end.
    expect([one.to.x < one.from.x, three.to.x < three.from.x]).toEqual([true, true])
  })

  it.each([3, 4, 5])("keeps the boxes of %i categories on one side of the spine clear of each other", (count) => {
    const names = Array.from({ length: count }, (_, index) => `A category with a long name, number ${index + 1}`)
    const picture = Types.type.draw(Types.make({ effect: { text: "E", children: names.map((text) => ({ text, children: [{ text: "cause" }] })) } }))
    const boxes = names.map((name) => Mark.bounds(markOf(picture, (mark) => mark.id === `category:${name}`)))
    const spine = Mark.middle(markOf(picture, (mark) => mark.id === "spine")).y
    // Categories take turns above and below the spine, and each is further from the head than the one two before it.
    expect(boxes.map((box) => box.y + box.height / 2 < spine)).toEqual(names.map((_, index) => index % 2 === 0))
    boxes.forEach((box, index) => {
      const before = boxes[index - 2]
      if (before !== undefined) expect(before.x - (box.x + box.width)).toBeGreaterThan(0)
    })
  })

  it("draws a diagram with no effect as nothing but its title", () => {
    expect(Types.type.draw({ title: "T" }).marks.map((mark) => mark.role)).toEqual(["title"])
  })

  it("says the diagram in words", () => {
    expect(Types.type.describe(read(fish))).toContain("    - No manual")
  })

  it("round trips", () => {
    for (const text of [fish, `---\ntitle: Why\n---\nishikawa\n      Effect\n  Cat\n    cause`]) {
      const model = read(text)
      expect(read(encoded(reader, model))).toEqual(model)
    }
  })

  it("passes the type's own checks", () => {
    expect(Type.problems(Types.type, read(fish))).toEqual([])
  })
})
