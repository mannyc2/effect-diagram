import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import { Mark, Paint, Picture, Svg } from "effect-diagram"
import { LabelsBank } from "effect-diagram/examples"
import { TestFont } from "effect-diagram/testing"
import { Flowchart } from "effect-diagram/types"

const box = (id: string, x: number, y: number, width = 40, height = 30): Mark.Mark => ({
  id,
  role: "node",
  of: ["nodes", id],
  shape: { type: "box", x, y, width, height },
  fill: "bg",
  stroke: "line"
})

const pictureOf = (marks: ReadonlyArray<Mark.Mark>, width = 200, height = 100): Mark.Picture => ({ title: "test", width, height, marks })

describe("Mark", () => {
  it("blends two boxes halfway", () => {
    const halfway = Mark.lerp(box("a", 0, 0), box("a", 100, 50, 60, 40), 0.5)
    expect(halfway.shape).toEqual({ type: "box", x: 50, y: 25, width: 50, height: 35 })
  })

  it("blends an angle the short way round, so a dial turns", () => {
    const a = { ...box("dial", 0, 0), turn: { angle: 350, x: 20, y: 15 } }
    const b = { ...box("dial", 0, 0), turn: { angle: 10, x: 20, y: 15 } }
    expect(Mark.lerp(a, b, 0.5).turn?.angle).toBeCloseTo(360, 6)
  })

  it("blends paths of different lengths by halving the shorter's curves", () => {
    const triangle = Mark.Path.polygon([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 10 }])
    const square = Mark.Path.polygon([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }])
    const matched = Mark.matchAll([triangle.segments, square.segments])
    expect(matched).toBeDefined()
    expect(matched?.[0]?.length).toBe(matched?.[1]?.length)
    const halfway = Mark.lerp({ ...box("p", 0, 0), shape: triangle }, { ...box("p", 0, 0), shape: square }, 0.5)
    expect(halfway.shape.type).toBe("path")
  })

  it("draws a quarter of a circle as one curve that ends on the circle", () => {
    const arc = Mark.Path.arc(50, 50, 10, 0, 90)
    expect(arc).toHaveLength(2)
    const last = arc[1]
    expect(last?.[0]).toBe("C")
    if (last?.[0] === "C") {
      expect(last[5]).toBeCloseTo(60, 6)
      expect(last[6]).toBeCloseTo(50, 6)
    }
  })

  it("bounds a slice of a pie or a ring inside its circle's box, its curves cut at each quarter turn", () => {
    // A curve across the bottom, from 135 to 225 degrees, has control points a tenth of the radius below the circle.
    for (const [from, to, inner] of [[135, 225, 0], [10, 350, 0], [100, 170, 0], [0, 359.99, 40], [300, 330, 60]] as const) {
      const bounds = Mark.bounds({ ...box("slice", 0, 0), shape: Mark.Path.wedge(200, 200, inner, 100, from, to) })
      expect(Math.min(bounds.x, bounds.y)).toBeGreaterThanOrEqual(100 - 1e-9)
      expect(Math.max(bounds.x + bounds.width, bounds.y + bounds.height)).toBeLessThanOrEqual(300 + 1e-9)
    }
  })

  it("puts a turned mark's box where its corners land", () => {
    const turned = { ...box("t", 0, 0, 20, 10), turn: { angle: 90, x: 0, y: 0 } }
    const bounds = Mark.bounds(turned)
    expect(bounds.width).toBeCloseTo(10, 6)
    expect(bounds.height).toBeCloseTo(20, 6)
  })
})

describe("Picture", () => {
  it("fades a mark that's in one picture and not the other", () => {
    const a = pictureOf([box("a", 0, 0), box("gone", 10, 10)])
    const b = pictureOf([box("a", 100, 0), box("new", 20, 20)])
    const halfway = Picture.lerp(a, b, 0.25)
    expect(halfway.marks.map((mark) => mark.id).sort()).toEqual(["a", "gone", "new"])
    expect(Picture.find(halfway, "gone")?.opacity).toBeCloseTo(0.75, 6)
    expect(Picture.find(halfway, "new")?.opacity).toBeCloseTo(0.25, 6)
    expect(Mark.shapeBox(Picture.find(halfway, "a")?.shape ?? { type: "box", x: 0, y: 0, width: 0, height: 0 }).x).toBeCloseTo(25, 6)
  })

  it("blends one mark as itself, and takes no list of none, since a blend's words come from its heaviest mark", () => {
    const one = box("a", 10, 0)
    expect(Mark.blend([one], [1])).toBe(one)
    const none: ReadonlyArray<Mark.Mark> = []
    // @ts-expect-error a list that may be empty has no heaviest mark to blend from
    expect(() => Mark.blend(none, [])).toBeTypeOf("function")
  })

  it("leaves out a mark that only a picture of no weight holds", () => {
    const a = pictureOf([box("a", 0, 0)])
    const b = pictureOf([box("b", 0, 0)])
    expect(Picture.blend([a, b], [1, 0]).marks.map((mark) => [mark.id, mark.opacity])).toEqual([["a", undefined]])
  })

  it("blends three pictures by weight", () => {
    const pictures = [0, 30, 90].map((x) => pictureOf([box("a", x, 0)]))
    const blended = Picture.blend(pictures, [0.5, 0.25, 0.25])
    expect(Mark.shapeBox(blended.marks[0]?.shape ?? { type: "box", x: 0, y: 0, width: 0, height: 0 }).x).toBeCloseTo(30, 6)
  })

  it("finds the topmost pressable mark under a point", () => {
    const picture = pictureOf([{ ...box("under", 0, 0, 100, 100), press: true }, { ...box("over", 10, 10), press: true }, box("unpressable", 10, 10)])
    expect(Picture.hit(picture, { x: 15, y: 15 })?.id).toBe("over")
    expect(Picture.hit(picture, { x: 80, y: 80 })?.id).toBe("under")
    expect(Picture.hit(picture, { x: 150, y: 80 })).toBeUndefined()
  })

  it("reports a press target under 24 pixels and a mark outside the drawing", () => {
    const codes = Picture.problems(pictureOf([{ ...box("tiny", 0, 0, 20, 12), press: true }, box("out", 180, 80)])).map((problem) => problem.code)
    expect(codes).toContain("target-size")
    expect(codes).toContain("off-picture")
  })

  it("holds a pressable line to the outline a reader presses it by, 24 pixels across with its ends squared off", () => {
    const line = (id: string, segments: ReadonlyArray<Mark.Segment>): Mark.Mark => ({ id, role: "line", of: ["edges", id], shape: { type: "path", segments }, stroke: "line", press: true })
    const straight = line("straight", [["M", 50, 50], ["L", 150, 50]])
    const down = line("down", [["M", 20, 20], ["L", 20, 30]])
    const curved = line("curved", [["M", 10, 150], ["C", 60, 100, 110, 200, 160, 150]])
    const bounds = (mark: Mark.Mark): ReadonlyArray<number> => {
      const box = Mark.bounds(Picture.target(mark))
      return [box.x, box.y, box.width, box.height].map(Mark.r)
    }
    expect(bounds(straight)).toEqual([38, 38, 124, 24])
    expect(bounds(down)).toEqual([8, 8, 24, 34])
    const reach = Mark.bounds(Picture.target(curved))
    expect(reach.height).toBeGreaterThan(24 + 20)
    expect(reach.width).toBeGreaterThan(150 + 12)
    // A filled shape is pressed by itself, and a line's own path is the hairline a browser would measure.
    const filled: Mark.Mark = { ...straight, id: "filled", fill: "bg" }
    expect(Picture.target(filled)).toBe(filled)
    expect(Mark.bounds(straight).height).toBe(0)
    expect(Picture.problems({ title: "Lines", width: 200, height: 200, marks: [straight, down, curved] })).toEqual([])
    // A pressable dot drawn as a stroke reaches 24 pixels too, and a tiny filled box still doesn't.
    const dot = line("dot", [["M", 100, 100], ["L", 100, 100]])
    expect(bounds(dot)).toEqual([88, 88, 24, 24])
    const codes = Picture.problems(pictureOf([{ ...box("tiny", 0, 0, 20, 12), press: true }])).map((problem) => problem.code)
    expect(codes).toEqual(["target-size"])
  })

  it("refuses two marks with one id, once for each id", () => {
    const problems = Picture.problems(pictureOf([box("a", 0, 0), box("a", 50, 0), box("a", 100, 0), box("b", 0, 50)]))
    expect(problems.map((problem) => [problem.code, problem.severity])).toEqual([["same-id", "error"]])
    expect(problems[0]?.what).toContain('"a"')
  })

  describe("words on words", () => {
    // Words of one line that fill their mark, as a type's label does. Each is of its own part of the model.
    const words = (id: string, x: number, y: number, width: number, height: number, turn?: Mark.Turn): Mark.Mark => ({
      id,
      role: "label",
      of: ["labels", id],
      shape: { type: "text", x, y, width, height },
      words: { size: 10, lineHeight: height, align: "start", lines: [{ runs: [{ text: id }], width, baseline: height }], width, height },
      ...(turn === undefined ? {} : { turn })
    })
    const onEachOther = (...marks: ReadonlyArray<Mark.Mark>): ReadonlyArray<string> =>
      Picture.problems(pictureOf(marks, 400, 400)).flatMap((problem) => (problem.code === "words-overlap" ? [`${problem.path}: ${problem.what}`] : []))

    it("reports words drawn on other words, and not words that only touch", () => {
      // "a" runs from 110 to 210 across and from 30 to 40 down.
      const a = words("a", 110, 30, 100, 10)
      expect(onEachOther(a, words("b", 160, 35, 100, 10))).toEqual(['labels.b: The words of "a" and "b" are drawn on each other'])
      expect(onEachOther(a, words("before", 10, 30, 100, 10))).toEqual([])
      expect(onEachOther(a, words("beside", 210, 30, 100, 10))).toEqual([])
      expect(onEachOther(a, words("above", 110, 20, 100, 10))).toEqual([])
      expect(onEachOther(a, words("below", 110, 40, 100, 10))).toEqual([])
    })

    it("judges words narrower than their mark by the side they are set to", () => {
      // The mark is 200 across and its words 50, so they run from 0 to 50, from 75 to 125 or from 150 to 200.
      const wide = (align: Mark.Align): Mark.Mark => {
        const mark = words("wide", 0, 0, 200, 10)
        return { ...mark, words: { ...mark.words ?? Picture.words([], { size: 10 }), align, width: 50 } }
      }
      const probes = [20, 95, 170].map((x) => words(`at ${x}`, x, 0, 10, 10))
      const under = (align: Mark.Align): ReadonlyArray<string> => probes.filter((probe) => onEachOther(wide(align), probe).length > 0).map((probe) => probe.id)
      expect(under("start")).toEqual(["at 20"])
      expect(under("middle")).toEqual(["at 95"])
      expect(under("end")).toEqual(["at 170"])
    })

    it("judges words shorter than their mark by its middle, from top to bottom", () => {
      // The mark is 100 down and its words 10, so they run from 45 to 55 down.
      const mark = words("tall", 0, 0, 50, 100)
      const tall: Mark.Mark = { ...mark, words: { ...mark.words ?? Picture.words([], { size: 10 }), height: 10 } }
      const under = [20, 48, 80].filter((y) => onEachOther(tall, words("probe", 0, y, 50, 4)).length > 0)
      expect(under).toEqual([48])
    })

    it("does not take labels that lean side by side for words on words", () => {
      // Each label is 100 long and leans at 45 degrees from its end, as a gitGraph's turned label does. The
      // ends are 44 apart across, so the labels' middles run 44 × sin 45° = 31.1 apart. Labels 30 tall leave
      // 1.1 between them, and labels 32 tall are 0.9 into each other.
      const leaning = (id: string, end: number, tall: number): Mark.Mark => words(id, end - 100, 105 - tall / 2, 100, tall, { angle: -45, x: end, y: 105 })
      expect(onEachOther(leaning("a", 100, 30), leaning("b", 144, 30))).toEqual([])
      expect(onEachOther(leaning("a", 100, 32), leaning("b", 144, 32))).toEqual(['labels.b: The words of "a" and "b" are drawn on each other'])
    })

    it("judges two labels at an angle of their own by the way each runs", () => {
      // Each label is 100 long and turned 30 degrees about its start. The starts are 44 apart across, so the
      // labels' middles run 44 × sin 30° = 22 apart. Labels 20 tall leave 2 between them, and labels 24 tall
      // are 2 into each other.
      const turned = (id: string, start: number, tall: number): Mark.Mark => words(id, start, 100 - tall / 2, 100, tall, { angle: 30, x: start, y: 100 })
      expect(onEachOther(turned("a", 50, 20), turned("b", 94, 20))).toEqual([])
      expect(onEachOther(turned("a", 50, 24), turned("b", 94, 24))).toHaveLength(1)
    })

    it("sees a label turned upright along its whole length", () => {
      // Turned a quarter about its top left corner at 50, 50, a label 100 by 10 runs from 40 to 50 across and
      // from 50 to 150 down.
      const upright = words("upright", 50, 50, 100, 10, { angle: 90, x: 50, y: 50 })
      expect(onEachOther(upright, words("across its far end", 30, 140, 30, 8))).toHaveLength(1)
      expect(onEachOther(upright, words("across its near end", 30, 52, 30, 8))).toHaveLength(1)
      expect(onEachOther(upright, words("beside it", 50, 90, 30, 8))).toEqual([])
      expect(onEachOther(upright, words("past its end", 30, 150, 30, 8))).toEqual([])
    })

    it("takes two labels turned to read upward that touch along their length for apart", () => {
      // Turned a quarter the other way about its top left corner, as a chart's upright title is, a label 100
      // by 10 runs 10 across from that corner and 100 up from it. So the first runs from 50 to 60 across and
      // the second from 60 to 70. At this height the turn's arithmetic puts the first one's far side at
      // 60.00000000000001, which is not an overlap.
      const upward = (id: string, x: number): Mark.Mark => words(id, x, 160, 100, 10, { angle: -90, x, y: 160 })
      expect(onEachOther(upward("first", 50), upward("second", 60))).toEqual([])
      expect(onEachOther(upward("second", 60), upward("first", 50))).toEqual([])
      expect(onEachOther(upward("first", 50), upward("second", 59))).toHaveLength(1)
    })

    it("sees a leaning label on each corner of level words, and not one just past a corner", () => {
      // The level words run from 110 to 210 across and from 30 to 40 down. A leaning label 100 by 10 reaches
      // 5 to each side of its middle line. A label whose middle line passes a corner 1.4 away, on the outside,
      // holds that corner and little else of the words. One whose middle line passes 5.7 away holds none.
      const level = words("level", 110, 30, 100, 10)
      const through = (x: number, y: number, angle: number): Mark.Mark => words("leaning", x - 50, y - 5, 100, 10, { angle, x, y })
      for (const [x, y, outX, outY, angle] of [[110, 30, -1, -1, -45], [210, 40, 1, 1, -45], [210, 30, 1, -1, 45], [110, 40, -1, 1, 45]] as const) {
        expect(onEachOther(level, through(x + outX, y + outY, angle)), `the corner at ${x}, ${y}`).toHaveLength(1)
        expect(onEachOther(level, through(x + 4 * outX, y + 4 * outY, angle)), `past the corner at ${x}, ${y}`).toEqual([])
      }
    })

    it("does not take level words in the empty corner of a leaning label's box for words on words", () => {
      // The label leans from 100, 105 down to 29.3, 175.7, so its middle runs where x + y is 205, and it is 10
      // tall, so it reaches 5 × √2 = 7.1 of x + y to each side. The first word's x + y is 190 at the most,
      // which is 15 short. The second word holds the point 60, 145, which is on the label's middle.
      const leaning = words("leaning", 0, 100, 100, 10, { angle: -45, x: 100, y: 105 })
      expect(onEachOther(leaning, words("in the corner", 30, 135, 15, 10))).toEqual([])
      expect(onEachOther(words("in the corner", 30, 135, 15, 10), leaning)).toEqual([])
      expect(onEachOther(leaning, words("on it", 55, 140, 15, 10))).toHaveLength(1)
    })

    it("judges words on a mark drawn larger at the size they are drawn", () => {
      // Drawn at twice its size from its corner, a label 50 by 10 runs from 0 to 100 across and 0 to 20 down.
      const large: Mark.Mark = { ...words("large", 0, 0, 50, 10), scale: { by: 2, x: 0, y: 0 } }
      expect(onEachOther(large, words("on its second half", 70, 12, 20, 6))).toHaveLength(1)
      expect(onEachOther(large, words("past it", 100, 12, 20, 6))).toEqual([])
    })
  })

  it("finds nothing wrong with the LabelsBank drawings' marks", () => {
    for (const diagram of [LabelsBank.links, LabelsBank.flowing, LabelsBank.explained]) {
      expect(Picture.problems(Flowchart.type.draw(diagram))).toEqual([])
    }
  })
})

describe("Picture.words", () => {
  it("reads bold, italic, code and line breaks", () => {
    expect(Picture.words("a **b** *c* `d`<br>e").lines.map((line) => line.runs)).toEqual([
      [{ text: "a " }, { text: "b", bold: true }, { text: " " }, { text: "c", italic: true }, { text: " " }, { text: "d", code: true }],
      [{ text: "e" }]
    ])
  })

  it("wraps at a space to the width given", () => {
    const words = Picture.words("one two three four five six", { size: 14, maxWidth: 60 })
    expect(words.lines.length).toBeGreaterThan(1)
    for (const line of words.lines) expect(line.width).toBeLessThanOrEqual(60)
    expect(words.height).toBe(words.lines.length * words.lineHeight)
  })

  it("lays a label out again as it did the first time, and at each width, size and weight as that one asks", () => {
    // A label given a resolver for its icons, here one that has none, is laid out afresh every time, by the same
    // measure. Each option is the one difference between two of the sets, so a label kept by a key that left one
    // out is caught.
    const afresh = (text: string, options: Picture.WordsOptions): Mark.Words => Picture.words(text, { ...options, icons: () => undefined })
    const texts = ["one two three four five six", "**Bold** and *italic* words", "Retail equipment", "abcdefghijklmnopqrstuvwxyz", "a|b", "a", "line<br>break"]
    const sets: ReadonlyArray<Picture.WordsOptions> = [{ size: 14 }, { size: 12 }, { size: 12, weight: 600 }, { size: 14, mono: true }, { size: 14, align: "start" }, { size: 14, align: "start", lineHeight: 20 }]
    for (let round = 0; round < 2; round++) {
      for (const text of texts) {
        for (const maxWidth of [undefined, 40, 41, 60, 400]) {
          for (const options of sets) {
            expect(Picture.words(text, { ...options, maxWidth })).toEqual(afresh(text, { ...options, maxWidth }))
          }
        }
      }
    }
    expect(Picture.words("one two three four", { size: 14, maxWidth: 40 }).lines.length).toBeGreaterThan(Picture.words("one two three four", { size: 14, maxWidth: 400 }).lines.length)
  })

  it("lays a label out by the measure it is given, whatever was laid out before", () => {
    // Each character is as wide as the measure says, so a line of plain words is its length times that.
    const text = "seven words no other test lays out"
    expect(Picture.words(text, { measure: TestFont.fixed(100).measure }).width).toBe(text.length * 100)
    // Geist's letters are about half as wide as its size, so the same words at 14 pixels are well under 14 a letter.
    expect(Picture.words(text, { size: 14 }).width).toBeLessThan(text.length * 14)
    expect(Picture.words(text, { size: 14, measure: TestFont.fixed(3).measure }).width).toBe(text.length * 3)
    expect(Picture.words(text, { measure: TestFont.fixed(3).measure }).width).toBe(text.length * 3)
  })

  it("splits a word too long for a line", () => {
    const words = Picture.words("abcdefghijklmnopqrstuvwxyz", { size: 14, maxWidth: 50 })
    for (const line of words.lines) expect(line.width).toBeLessThanOrEqual(50)
  })
})

describe("Svg", () => {
  const picture = Flowchart.type.draw(LabelsBank.flowing)

  it("writes the same string for the same picture", () => {
    expect(Svg.render(picture)).toBe(Svg.render(picture))
  })

  it("writes an SVG document with the title and every mark", () => {
    const svg = Svg.render(picture)
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true)
    expect(svg).toContain(`<title id="ed-title">${Svg.escape(LabelsBank.flowing.title)}</title>`)
    expect((svg.match(/data-mark=/g) ?? []).length).toBe(picture.marks.length)
  })

  it("writes colours themselves for a rasterizer", () => {
    const svg = Svg.render(picture, { theme: "light" })
    expect(svg).not.toContain("var(--ed-")
    expect(svg).toContain(Paint.TONES["bg"]?.[0] ?? "")
  })

  it("rounds every coordinate to a tenth", () => {
    const svg = Svg.render(picture)
    expect(svg).not.toMatch(/\d\.\d{2,}/)
  })

  it("escapes words", () => {
    expect(Svg.escape(`<a & "b">`)).toBe("&lt;a &amp; &quot;b&quot;&gt;")
  })
})

describe("Picture.Picture", () => {
  it("decodes a drawing's marks back from JSON", () => {
    const picture = Flowchart.type.draw(LabelsBank.links)
    const decoded = Schema.decodeUnknownSync(Picture.Picture)(JSON.parse(JSON.stringify(picture)))
    expect(decoded.marks.length).toBe(picture.marks.length)
  })
})
