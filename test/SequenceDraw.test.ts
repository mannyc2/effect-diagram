/**
 * Where the parts of a drawn sequence belong. Each case draws a small diagram from its Mermaid text and says where
 * a part is by the sequence's own rules: which lifeline an arrow leaves and which it reaches, where a note, a bar
 * or a frame sits beside what it belongs to, and what comes under what. The rules are Mermaid's. Where a case
 * names a place Mermaid's words leave open, Pele 1.13.0 draws it there, and the comment says so.
 */
import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Mark, Picture } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { TestFont } from "effect-diagram/testing"
import { Sequence } from "effect-diagram/types"

/** A sequence's model, read from its Mermaid text by the grammar the mermaid entry gives. */
const decode = (text: string) => Mermaid.Sequence.decode(text)

/** A sequence drawn from the lines of its Mermaid text, with the options given, in a room so wide where one is given. */
const draw = (lines: string, options?: Sequence.Options, room?: number): Mark.Picture => {
  const model = Result.getOrThrow(decode(`sequenceDiagram\n${lines}`))
  return Sequence.type.draw(options === undefined ? model : { ...model, options }, room === undefined ? {} : { room })
}

/** The mark with an id, which the drawing must have. */
const the = (picture: Mark.Picture, id: string): Mark.Mark => {
  const found = Picture.find(picture, id)
  if (found === undefined) throw new Error(`no mark ${id} among ${picture.marks.map((mark) => mark.id).join(", ")}`)
  return found
}

const box = (picture: Mark.Picture, id: string): Mark.Box => Mark.bounds(the(picture, id))

const right = (of: Mark.Box): number => of.x + of.width

const bottom = (of: Mark.Box): number => of.y + of.height

const centre = (of: Mark.Box): Mark.Point => ({ x: of.x + of.width / 2, y: of.y + of.height / 2 })

/** The box around some marks. */
const around = (marks: ReadonlyArray<Mark.Mark>): Mark.Box => Picture.bounds({ title: "", width: 0, height: 0, marks })

/** What a mark's words say, a line break between its lines. */
const said = (mark: Mark.Mark): string => (mark.words?.lines ?? []).map((line) => line.runs.map((run) => run.text).join("")).join("\n")

/**
 * Two numbers name one place. A drawing's numbers are kept to a tenth of a pixel, so two parts that meet may be
 * written that far apart.
 */
const meets = (found: number, expected: number): void => {
  expect(Math.abs(found - expected), `${found} is not at ${expected}`).toBeLessThanOrEqual(0.15)
}

/** The points a path goes through: where each of its segments ends. */
const points = (mark: Mark.Mark): ReadonlyArray<Mark.Point> =>
  mark.shape.type !== "path"
    ? []
    : mark.shape.segments.flatMap((segment): ReadonlyArray<Mark.Point> =>
      segment[0] === "Z" ? [] : segment[0] === "C" ? [{ x: segment[5], y: segment[6] }] : [{ x: segment[1], y: segment[2] }]
    )

/** A participant's lifeline: where it is across the page, and where it starts and ends down it. */
const lifeline = (picture: Mark.Picture, id: string): Readonly<{ x: number; top: number; bottom: number }> => {
  const [from, to] = points(the(picture, `lifeline:${id}`))
  if (from === undefined || to === undefined || from.x !== to.x) throw new Error(`the lifeline of ${id} is no line straight down`)
  return { x: from.x, top: from.y, bottom: to.y }
}

/** The participants a drawing shows, left to right. */
const shown = (picture: Mark.Picture): ReadonlyArray<string> =>
  Picture.withRole(picture, "lifeline")
    .map((mark) => mark.id.slice("lifeline:".length))
    .sort((a, b) => lifeline(picture, a).x - lifeline(picture, b).x)

/** The marks of a participant's head, of its foot, or of the cross that ends it. */
const partOf = (picture: Mark.Picture, id: string, part: "head" | "foot" | "destroy"): ReadonlyArray<Mark.Mark> => {
  const own = `participant:${id}`
  const partOfMark = (mark: Mark.Mark): string => (mark.id.startsWith(`${own}:foot`) ? "foot" : mark.id.startsWith(`${own}:destroy`) ? "destroy" : "head")
  return picture.marks.filter((mark) => (mark.id === own || mark.id.startsWith(`${own}:`)) && partOfMark(mark) === part)
}

/** The box around a participant's head, or around its foot. */
const head = (picture: Mark.Picture, id: string, part: "head" | "foot" = "head"): Mark.Box => {
  const marks = partOf(picture, id, part)
  if (marks.length === 0) throw new Error(`${id} has no ${part}`)
  return around(marks)
}

/**
 * A message's line, by the message's name (who sends it, who it reaches and what it says, as `A>B:hi`): the point
 * it leaves, the point its line stops at, and how far down the page it runs.
 */
const message = (picture: Mark.Picture, name: string): Readonly<{ from: Mark.Point; to: Mark.Point; y: number }> => {
  const [from, to] = points(the(picture, `message:${name}`))
  if (from === undefined || to === undefined || from.y !== to.y) throw new Error(`message ${name} is no level line`)
  return { from, to, y: from.y }
}

describe("a participant", () => {
  it("stands in the order written, left to right, whichever way the messages run", () => {
    expect(shown(draw("participant A\nparticipant B\nparticipant C\nC->>A: back"))).toEqual(["A", "B", "C"])
    // A participant no line declares takes its place where a message first names it.
    expect(shown(draw("B->>A: hi\nA->>C: yo"))).toEqual(["B", "A", "C"])
  })

  it("has its head centred on its lifeline, and the lifeline starts where the head ends", () => {
    const picture = draw("participant A\nactor B\nA->>B: hi")
    for (const id of ["A", "B"]) {
      const top = head(picture, id)
      meets(centre(top).x, lifeline(picture, id).x)
      meets(lifeline(picture, id).top, bottom(top))
    }
  })

  it("stands on one line with the rest: a tall head and a short one end at one height, where every lifeline starts", () => {
    // Pele draws a head of three lines from 0 to 83 and a head of one from 39 to 83, with both lifelines from 83.
    const picture = draw("participant A as Alice<br/>the first<br/>of three\nparticipant B\nA->>B: hi")
    expect(the(picture, "participant:A").words?.lines).toHaveLength(3)
    expect(head(picture, "A").height).toBeGreaterThan(head(picture, "B").height + 10)
    meets(bottom(head(picture, "A")), bottom(head(picture, "B")))
    meets(lifeline(picture, "A").top, lifeline(picture, "B").top)
    meets(lifeline(picture, "B").top, bottom(head(picture, "B")))
  })

  it("shows its label, or its id where it has none", () => {
    const picture = draw("participant A as Alice\nparticipant B\nA->>B: hi")
    expect([said(the(picture, "participant:A")), said(the(picture, "participant:B"))]).toEqual(["Alice", "B"])
  })

  it("holds its words with room to spare, across and down", () => {
    const picture = draw("participant A as A participant with a long name<br/>on three lines<br/>of words")
    const words = the(picture, "participant:A").words
    expect(box(picture, "participant:A").width).toBeGreaterThan((words?.width ?? Infinity) + 4)
    expect(box(picture, "participant:A").height).toBeGreaterThan((words?.height ?? Infinity) + 4)
  })

  it("stands clear of the next, with nothing said between them", () => {
    const picture = draw("participant A\nparticipant B")
    expect(head(picture, "B").x).toBeGreaterThan(right(head(picture, "A")) + 1)
  })

  it("is drawn again at the foot of its lifeline, the size of its head, clear of the last message", () => {
    const picture = draw("participant A\nparticipant B as Bob the builder\nA->>B: hi")
    for (const id of ["A", "B"]) {
      const foot = head(picture, id, "foot")
      meets(foot.y, lifeline(picture, id).bottom)
      meets(centre(foot).x, lifeline(picture, id).x)
      meets(foot.width, head(picture, id).width)
      meets(foot.height, head(picture, id).height)
      expect(foot.y).toBeGreaterThan(bottom(box(picture, "message:A>B:hi:head")) + 1)
    }
  })

  it("has no foot where the diagram says not to mirror, and its lifeline still runs past the last message", () => {
    const picture = draw("participant A\nactor B\nA->>B: hi", { mirror: false })
    expect(picture.marks.filter((mark) => mark.id.includes(":foot"))).toEqual([])
    expect(lifeline(picture, "A").bottom).toBeGreaterThan(bottom(box(picture, "message:A>B:hi:head")) + 1)
  })

  it("is left out where the diagram hides the unused and nothing names it: a receiver and a note's participant are named", () => {
    const lines = "participant A\nparticipant B\nparticipant C\nparticipant D\nA->>B: hi\nNote over C: seen"
    expect(shown(draw(lines, { hideUnused: true }))).toEqual(["A", "B", "C"])
    expect(shown(draw(lines))).toEqual(["A", "B", "C", "D"])
  })

  it("comes into being beside the message that creates it: its head's middle on the line, the arrow's point at its side", () => {
    // Pele draws the created head from 176 to 240 across and 102 to 146 down, the message at 124 with its point at 175.
    const picture = draw("A->>B: hi\ncreate participant C\nA->>C: hello\nC->>A: back")
    const created = head(picture, "C")
    meets(centre(created).y, message(picture, "A>C:hello").y)
    const point = right(box(picture, "message:A>C:hello:head"))
    expect(point).toBeLessThanOrEqual(created.x)
    expect(point).toBeGreaterThan(created.x - 2)
    // Its lifeline starts under its own head, lower than the others, and the next message, words and all, is under the head.
    meets(lifeline(picture, "C").top, bottom(created))
    expect(lifeline(picture, "C").top).toBeGreaterThan(lifeline(picture, "A").top + 10)
    expect(box(picture, "message:C>A:back:label").y).toBeGreaterThanOrEqual(bottom(created) - 0.15)
  })

  it.each([
    ["sends", "B-->>A: bye", "B>A:bye"],
    ["receives", "A-xB: go", "A>B:go"]
  ])("ends at a cross under the message that destroys it, when it %s that message, and has no foot", (_, last, name) => {
    // Pele draws the cross 12 pixels square, its middle 16 under the message, and ends the lifeline at that middle.
    const picture = draw(`A->>B: hi\ndestroy B\n${last}\nA->>A: after`)
    const cross = around(partOf(picture, "B", "destroy"))
    meets(centre(cross).x, lifeline(picture, "B").x)
    expect(cross.y).toBeGreaterThan(message(picture, name).y)
    meets(lifeline(picture, "B").bottom, centre(cross).y)
    expect(partOf(picture, "B", "foot")).toEqual([])
    // The other participant lives on to its foot, and what it does next is under the cross.
    expect(partOf(picture, "A", "destroy")).toEqual([])
    meets(lifeline(picture, "A").bottom, head(picture, "A", "foot").y)
    expect(box(picture, "message:A>A:after").y).toBeGreaterThan(bottom(cross))
  })
})

/** The corner of a head that is furthest along the way given: its point, where it points that way. */
const pointOf = (mark: Mark.Mark, way: number): Mark.Point => {
  const [first, ...rest] = points(mark)
  if (first === undefined) throw new Error(`${mark.id} is no path`)
  return rest.reduce((furthest, each) => (each.x * way > furthest.x * way ? each : furthest), first)
}

describe("a message", () => {
  it.each([
    ["left to right", "A->>B: hi", "A", "B"],
    ["right to left", "B->>A: hi", "B", "A"]
  ])("runs level %s from its sender's lifeline, its head's point on its receiver's", (_, line, sender, receiver) => {
    // Pele draws `A->>B` from A's lifeline to a pixel inside the head, and the head 8 long with its point on B's.
    const picture = draw(`participant A\nparticipant B\n${line}`)
    const name = `${sender}>${receiver}:hi`
    const { from, to, y } = message(picture, name)
    const start = lifeline(picture, sender).x
    const end = lifeline(picture, receiver).x
    const way = Math.sign(end - start)
    meets(from.x, start)
    const point = pointOf(the(picture, `message:${name}:head`), way)
    meets(point.x, end)
    meets(point.y, y)
    // The head lies back from its point toward the sender, and the line stops inside it, short of the point.
    const drawn = box(picture, `message:${name}:head`)
    expect(drawn.width).toBeGreaterThan(4)
    expect(drawn.x).toBeGreaterThanOrEqual(Math.min(start, end) - 0.15)
    expect(right(drawn)).toBeLessThanOrEqual(Math.max(start, end) + 0.15)
    expect(to.x * way).toBeLessThan(point.x * way - 0.5)
    expect(to.x * way).toBeGreaterThanOrEqual((point.x - way * drawn.width) * way)
    // It crosses the lifelines between their two ends.
    expect(y).toBeGreaterThan(lifeline(picture, sender).top)
    expect(y).toBeLessThan(lifeline(picture, sender).bottom)
  })

  it("comes under the one written before it, and the first under the heads", () => {
    const picture = draw("A->>B: one\nB->>A: two\nA->>A: three\nA->>B: four")
    expect(box(picture, "message:A>B:one:label").y).toBeGreaterThanOrEqual(bottom(head(picture, "A")))
    const lines = ["A>B:one", "B>A:two", "A>A:three", "A>B:four"].map((name) => box(picture, `message:${name}`))
    lines.slice(1).forEach((each, index) => {
      expect(each.y, `message ${index + 1}`).toBeGreaterThan(bottom(lines[index] ?? each))
    })
  })

  it("has its words over its line, midway between the two lifelines, and under the line before", () => {
    const picture = draw("participant A\nparticipant B\nA->>B: first\nB->>A: the second message")
    const middle = (lifeline(picture, "A").x + lifeline(picture, "B").x) / 2
    for (const name of ["A>B:first", "B>A:the second message"]) {
      const label = box(picture, `message:${name}:label`)
      meets(centre(label).x, middle)
      expect(bottom(label)).toBeLessThanOrEqual(message(picture, name).y)
    }
    expect([said(the(picture, "message:A>B:first:label")), said(the(picture, "message:B>A:the second message:label"))]).toEqual(["first", "the second message"])
    expect(box(picture, "message:B>A:the second message:label").y).toBeGreaterThanOrEqual(message(picture, "A>B:first").y)
  })

  it("has its words at the left or the right of its line where the diagram says, as far in from that end either way", () => {
    // The first message is long, so the second has room to spare on its line.
    const lines = "participant A\nparticipant B\nA->>B: a message a good deal longer than the other\nA->>B: hi"
    const placed = (align: "left" | "center" | "right"): Readonly<{ left: number; right: number; middle: number }> => {
      const picture = draw(lines, { align })
      const label = box(picture, "message:A>B:hi:label")
      const start = lifeline(picture, "A").x
      const end = lifeline(picture, "B").x
      return { left: label.x - start, right: end - right(label), middle: centre(label).x - (start + end) / 2 }
    }
    meets(placed("center").middle, 0)
    expect(placed("left").middle).toBeLessThan(-10)
    expect(placed("right").middle).toBeGreaterThan(10)
    meets(placed("left").left, placed("right").right)
    expect(placed("left").left).toBeGreaterThan(0)
  })

  it("is a solid line, or a line of dashes where its arrow has two dashes", () => {
    const picture = draw("A->>B: asks\nB-->>A: answers")
    expect([the(picture, "message:A>B:asks").dash, the(picture, "message:B>A:answers").dash]).toEqual([undefined, "dashed"])
  })

  it("ends in the head its arrow names: filled, open, a cross, or none", () => {
    const picture = draw("participant A\nparticipant B\nA->>B: filled\nA-)B: open\nA-xB: lost\nA->B: plain")
    const end = lifeline(picture, "B").x
    expect(the(picture, "message:A>B:filled:head").fill).toBeDefined()
    // An open head is two strokes from its point and no more.
    expect(the(picture, "message:A>B:open:head").fill).toBeUndefined()
    expect(the(picture, "message:A>B:open:head").stroke).toBeDefined()
    const open = pointOf(the(picture, "message:A>B:open:head"), 1)
    meets(open.x, end)
    meets(open.y, message(picture, "A>B:open").y)
    // Pele draws a cross 7 pixels square that stops half a pixel short of the lifeline, and the line to its middle.
    const cross = box(picture, "message:A>B:lost:head")
    expect(the(picture, "message:A>B:lost:head").fill).toBeUndefined()
    expect(end - right(cross)).toBeGreaterThanOrEqual(0)
    expect(end - right(cross)).toBeLessThanOrEqual(1)
    meets(centre(cross).y, message(picture, "A>B:lost").y)
    meets(message(picture, "A>B:lost").to.x, centre(cross).x)
    // A line with no head runs all the way.
    expect(Picture.find(picture, "message:A>B:plain:head")).toBeUndefined()
    meets(message(picture, "A>B:plain").to.x, end)
  })

  it("has a head at each end where its arrow points both ways, each with its point on its own lifeline", () => {
    const picture = draw("participant A\nparticipant B\nA<<->>B: both")
    const { from, to, y } = message(picture, "A>B:both")
    const start = lifeline(picture, "A").x
    const end = lifeline(picture, "B").x
    const atReceiver = pointOf(the(picture, "message:A>B:both:head"), 1)
    const atSender = pointOf(the(picture, "message:A>B:both:tail"), -1)
    meets(atReceiver.x, end)
    meets(atSender.x, start)
    meets(atReceiver.y, y)
    meets(atSender.y, y)
    for (const part of ["head", "tail"]) {
      expect(box(picture, `message:A>B:both:${part}`).x).toBeGreaterThanOrEqual(start - 0.15)
      expect(right(box(picture, `message:A>B:both:${part}`))).toBeLessThanOrEqual(end + 0.15)
    }
    expect(from.x).toBeGreaterThan(start + 0.5)
    expect(to.x).toBeLessThan(end - 0.5)
  })

  it("has its one head at its sender where its arrow is written the other way round", () => {
    const picture = draw("participant A\nparticipant B\nA/|-B: back")
    expect(Picture.find(picture, "message:A>B:back:head")).toBeUndefined()
    meets(pointOf(the(picture, "message:A>B:back:tail"), -1).x, lifeline(picture, "A").x)
    expect(right(box(picture, "message:A>B:back:tail"))).toBeLessThan(lifeline(picture, "B").x - 10)
  })

  it.each([
    ["-|\\", "over"],
    ["-|/", "under"],
    ["-\\\\", "over"],
    ["-//", "under"]
  ])("with the half head %s has it %s a line that runs left to right, and on the other side of one that runs back", (arrow, side) => {
    // Pele draws `A-|\B` with its half head over the line and `B-|\A` with it under: a half head is the side of an
    // arrow that is on the left of the way it points.
    const picture = draw(`participant A\nparticipant B\nA${arrow}B: there\nB${arrow}A: back`)
    const sides = ["A>B:there", "B>A:back"].map((name) => {
      const drawn = box(picture, `message:${name}:head`)
      const y = message(picture, name).y
      expect(drawn.height).toBeGreaterThan(3)
      return bottom(drawn) <= y + 0.15 ? "over" : drawn.y >= y - 0.15 ? "under" : "across"
    })
    expect(sides).toEqual(side === "over" ? ["over", "under"] : ["under", "over"])
    meets(pointOf(the(picture, "message:A>B:there:head"), 1).x, lifeline(picture, "B").x)
    meets(pointOf(the(picture, "message:B>A:back:head"), -1).x, lifeline(picture, "A").x)
  })

  it("has room for its words between the lifelines it joins, whether they are next to each other or not", () => {
    const near = draw("participant A\nparticipant B\nA->>B: a message a good deal longer than two heads are wide")
    expect(the(near, "message:A>B:a message a good deal longer than two heads are wide:label").words?.lines).toHaveLength(1)
    expect(box(near, "message:A>B:a message a good deal longer than two heads are wide:label").x).toBeGreaterThan(lifeline(near, "A").x)
    expect(right(box(near, "message:A>B:a message a good deal longer than two heads are wide:label"))).toBeLessThan(lifeline(near, "B").x)
    const far = draw("participant A\nparticipant B\nparticipant C\nA->>C: a message a good deal longer than three heads are wide, to the far side")
    expect(the(far, "message:A>C:a message a good deal longer than three heads are wide, to the far side:label").words?.lines).toHaveLength(1)
    expect(box(far, "message:A>C:a message a good deal longer than three heads are wide, to the far side:label").x).toBeGreaterThan(lifeline(far, "A").x)
    expect(right(box(far, "message:A>C:a message a good deal longer than three heads are wide, to the far side:label"))).toBeLessThan(lifeline(far, "C").x)
  })

  it("starts or ends at a circle on the lifeline where its arrow has one, the line from the circle's edge", () => {
    // Pele draws the circle 4 in radius on the lifeline, and the line or the head's point from its near edge.
    const picture = draw("participant A\nparticipant B\nA()->>B: out\nA->>()B: in")
    const out = box(picture, "message:A>B:out:connect:sender")
    meets(out.width, 2 * 4)
    meets(out.height, 2 * 4)
    meets(centre(out).x, lifeline(picture, "A").x)
    meets(centre(out).y, message(picture, "A>B:out").y)
    meets(message(picture, "A>B:out").from.x, right(out))
    expect(Picture.find(picture, "message:A>B:out:connect:receiver")).toBeUndefined()
    const into = box(picture, "message:A>B:in:connect:receiver")
    meets(into.width, 2 * 4)
    meets(into.height, 2 * 4)
    meets(centre(into).x, lifeline(picture, "B").x)
    meets(centre(into).y, message(picture, "A>B:in").y)
    meets(pointOf(the(picture, "message:A>B:in:head"), 1).x, into.x)
    expect(Picture.find(picture, "message:A>B:in:connect:sender")).toBeUndefined()
  })
})

describe("a message to its own sender", () => {
  const picture = draw("participant A\nparticipant B\nA->>A: think it over carefully\nA->>B: next")
  const loop = points(the(picture, "message:A>A:think it over carefully"))
  const [first] = loop
  const last = loop[loop.length - 1]
  const own = lifeline(picture, "A").x
  const out = Math.max(...loop.map((point) => point.x))

  it("leaves the lifeline to the right and comes back to it lower down", () => {
    // Pele draws the loop 28 out and 22 down.
    meets(first?.x ?? NaN, own)
    expect(last?.y).toBeGreaterThan((first?.y ?? NaN) + 10)
    expect(Math.min(...loop.map((point) => point.x))).toBeGreaterThanOrEqual(own - 0.15)
    expect(out).toBeGreaterThan(own + 10)
  })

  it("has its head's point on the lifeline where it comes back, the head to the right of it", () => {
    const point = pointOf(the(picture, "message:A>A:think it over carefully:head"), -1)
    meets(point.x, own)
    meets(point.y, last?.y ?? NaN)
    expect(box(picture, "message:A>A:think it over carefully:head").x).toBeGreaterThanOrEqual(own - 0.15)
    expect(last?.x).toBeGreaterThan(own + 0.5)
    expect(last?.x).toBeLessThanOrEqual(right(box(picture, "message:A>A:think it over carefully:head")))
  })

  it("has its words to the right of the loop, clear of the next lifeline", () => {
    const label = box(picture, "message:A>A:think it over carefully:label")
    expect(label.x).toBeGreaterThanOrEqual(out)
    expect(right(label)).toBeLessThan(lifeline(picture, "B").x)
    expect(label.y).toBeLessThan(last?.y ?? NaN)
    expect(bottom(label)).toBeGreaterThan(first?.y ?? NaN)
  })

  it("has the next message, words and all, under its loop", () => {
    expect(box(picture, "message:A>B:next:label").y).toBeGreaterThanOrEqual((last?.y ?? NaN) - 0.15)
  })

  it("turns its corners round, or square where the diagram asks for right angles", () => {
    const curves = (options?: Sequence.Options): number => {
      const { shape } = the(draw("A->>A: think", options), "message:A>A:think")
      return shape.type === "path" ? shape.segments.filter((segment) => segment[0] === "C").length : NaN
    }
    expect(curves()).toBe(2)
    expect(curves({ rightAngles: true })).toBe(0)
  })
})

describe("a message's number", () => {
  it("is on its sender's lifeline, on its message's line, and the line starts at its far side", () => {
    // Pele draws the number's badge with its middle on the sender's lifeline and the line from the badge's edge.
    const picture = draw("participant A\nparticipant B\nautonumber\nA->>B: one\nB->>A: two")
    const cases: ReadonlyArray<readonly [string, string, number]> = [["A>B:one", "A", 1], ["B>A:two", "B", -1]]
    for (const [name, sender, way] of cases) {
      const badge = box(picture, `number:${name}`)
      meets(centre(badge).x, lifeline(picture, sender).x)
      meets(centre(badge).y, message(picture, name).y)
      meets(message(picture, name).from.x, way > 0 ? right(badge) : badge.x)
    }
    expect([said(the(picture, "number:A>B:one")), said(the(picture, "number:B>A:two"))]).toEqual(["1", "2"])
  })

  it("counts from the start by the step", () => {
    const picture = draw("autonumber 10 5\nA->>B: one\nB->>A: two\nA->>A: three")
    expect(["A>B:one", "B>A:two", "A>A:three"].map((name) => said(the(picture, `number:${name}`)))).toEqual(["10", "15", "20"])
  })

  it("counts the messages it is not shown on, before the numbering starts and after it stops", () => {
    // Pele numbers these four 2 and 4.
    const picture = draw("A->>B: one\nautonumber\nB->>A: two\nautonumber off\nA->>B: three\nautonumber\nA->>B: four")
    expect(Picture.withRole(picture, "number").map((mark) => [mark.id, said(mark)])).toEqual([["number:B>A:two", "2"], ["number:A>B:four", "4"]])
  })

  it("is on every message where the diagram asks for numbers", () => {
    const picture = draw("A->>B: one\nB->>A: two", { numbered: true })
    expect(Picture.withRole(picture, "number").map(said)).toEqual(["1", "2"])
  })
})

describe("an activation", () => {
  it("starts at the message that opens it and ends at the one that closes it, on its participant's lifeline", () => {
    // Pele draws the bar of `A->>+B` and `B-->>-A` from the first message's line to the second's.
    const picture = draw("participant A\nparticipant B\nA->>+B: do\nB->>A: tell\nB-->>-A: done")
    const bar = box(picture, "activation:B:A>B:do")
    meets(bar.y, message(picture, "A>B:do").y)
    meets(bottom(bar), message(picture, "B>A:done").y)
    meets(centre(bar).x, lifeline(picture, "B").x)
    expect(Picture.withRole(picture, "activation").map((mark) => mark.id)).toEqual(["activation:B:A>B:do"])
  })

  it("is opened and closed by a line of its own as by a plus and a minus", () => {
    const signs = draw("participant A\nparticipant B\nA->>+B: do\nB-->>-A: done")
    const lines = draw("participant A\nparticipant B\nA->>B: do\nactivate B\nB-->>A: done\ndeactivate B")
    // A bar a line opens is named by its participant, and one a plus opens by the message the plus is on.
    expect(box(lines, "activation:B")).toEqual(box(signs, "activation:B:A>B:do"))
  })

  it("has each message to it or from it meet its near side, the message that opens it too", () => {
    // Pele ends `A->>+B` with its point on the bar's left side, 5 short of the lifeline, and starts the answer there.
    const picture = draw("participant A\nparticipant B\nparticipant C\nA->>+B: do\nA->>B: more\nB->>A: tell\nB->>C: ask\nC->>B: answer\nB-->>-A: done")
    const bar = box(picture, "activation:B:A>B:do")
    meets(pointOf(the(picture, "message:A>B:do:head"), 1).x, bar.x)
    meets(pointOf(the(picture, "message:A>B:more:head"), 1).x, bar.x)
    meets(message(picture, "B>A:tell").from.x, bar.x)
    meets(message(picture, "B>C:ask").from.x, right(bar))
    meets(pointOf(the(picture, "message:C>B:answer:head"), -1).x, right(bar))
    meets(message(picture, "B>A:done").from.x, bar.x)
  })

  it("inside another is a step to the right of it and drawn over it, each from its own message to its own", () => {
    // Pele draws the inner bar 4 to the right of the outer, and a message to the right from the inner bar's side.
    const picture = draw("participant A\nparticipant B\nparticipant C\nA->>+B: one\nA->>+B: two\nB->>C: out\nB-->>-A: three\nB-->>-A: four")
    const outer = box(picture, "activation:B:A>B:one")
    const inner = box(picture, "activation:B:A>B:two")
    meets(outer.y, message(picture, "A>B:one").y)
    meets(bottom(outer), message(picture, "B>A:four").y)
    meets(inner.y, message(picture, "A>B:two").y)
    meets(bottom(inner), message(picture, "B>A:three").y)
    expect(inner.x).toBeGreaterThan(outer.x + 1)
    expect(inner.x).toBeLessThan(right(outer))
    const ids = picture.marks.map((mark) => mark.id)
    expect(ids.indexOf("activation:B:A>B:two")).toBeGreaterThan(ids.indexOf("activation:B:A>B:one"))
    meets(message(picture, "B>C:out").from.x, right(inner))
  })

  it("that nothing closes runs to the end of its lifeline", () => {
    // Pele draws it from its message to where the foot starts.
    const picture = draw("participant A\nparticipant B\nA->>+B: do\nB->>A: tell")
    meets(box(picture, "activation:B:A>B:do").y, message(picture, "A>B:do").y)
    meets(bottom(box(picture, "activation:B:A>B:do")), lifeline(picture, "B").bottom)
  })

  it("closed as soon as it is opened is still a bar, and the next message is under it", () => {
    // Pele draws it 10 wide and 14 tall.
    const picture = draw("participant A\nparticipant B\nA->>B: do\nactivate B\ndeactivate B\nB->>A: done")
    const bar = box(picture, "activation:B")
    meets(bar.y, message(picture, "A>B:do").y)
    expect(bar.height).toBeGreaterThanOrEqual(bar.width)
    expect(message(picture, "B>A:done").y).toBeGreaterThan(bottom(bar))
  })
})

describe("a note", () => {
  it("left of a participant is wholly left of its lifeline, and right of it wholly right, as near one way as the other", () => {
    const picture = draw("participant A\nparticipant B\nparticipant C\nNote left of B: a long note on the left of the middle one\nNote right of B: a long note on the right of the middle one")
    const own = lifeline(picture, "B").x
    const [onLeft, onRight] = [box(picture, "note:a long note on the left of the middle one"), box(picture, "note:a long note on the right of the middle one")]
    expect(right(onLeft)).toBeLessThan(own)
    expect(onRight.x).toBeGreaterThan(own)
    meets(own - right(onLeft), onRight.x - own)
    // Each has room: it stops short of the next lifeline.
    expect(onLeft.x).toBeGreaterThan(lifeline(picture, "A").x)
    expect(right(onRight)).toBeLessThan(lifeline(picture, "C").x)
    expect(said(the(picture, "note:a long note on the left of the middle one"))).toBe("a long note on the left of the middle one")
  })

  it("over a participant has its middle on that lifeline, and room on both sides", () => {
    const picture = draw("participant A\nparticipant B\nparticipant C\nNote over B: a long note over the one in the middle of the three")
    const note = box(picture, "note:a long note over the one in the middle of the three")
    meets(centre(note).x, lifeline(picture, "B").x)
    expect(note.x).toBeGreaterThan(lifeline(picture, "A").x)
    expect(right(note)).toBeLessThan(lifeline(picture, "C").x)
  })

  it("over two participants covers both lifelines, its middle midway between them", () => {
    const picture = draw("participant A\nparticipant B\nparticipant C\nNote over A,B: both")
    const note = box(picture, "note:both")
    expect(note.x).toBeLessThan(lifeline(picture, "A").x)
    expect(right(note)).toBeGreaterThan(lifeline(picture, "B").x)
    expect(right(note)).toBeLessThan(lifeline(picture, "C").x)
    meets(centre(note).x, (lifeline(picture, "A").x + lifeline(picture, "B").x) / 2)
  })

  it("comes under the message written before it, and the message written after comes under it, words and all", () => {
    const picture = draw("A->>B: before\nNote over A: between\nB->>A: after")
    const note = box(picture, "note:between")
    expect(note.y).toBeGreaterThan(message(picture, "A>B:before").y)
    expect(box(picture, "message:B>A:after:label").y).toBeGreaterThanOrEqual(bottom(note) - 0.15)
  })

  it("beside an active participant is as far from its bar as a note is from a bare lifeline", () => {
    // Pele draws a note 10 from a lifeline and, beside a bar, 10 from the bar's side.
    const picture = draw("participant A\nparticipant B\nNote right of B: before\nNote left of B: before\nA->>+B: do\nNote right of B: during\nNote left of B: during\nB-->>-A: done")
    const bar = box(picture, "activation:B:A>B:do")
    const own = lifeline(picture, "B").x
    meets(box(picture, "note:during").x - right(bar), box(picture, "note:before").x - own)
    meets(bar.x - right(box(picture, "note:during#2")), own - right(box(picture, "note:before#2")))
  })
})

/** A box is wholly inside another. */
const holds = (outer: Mark.Box, inner: Mark.Box): boolean =>
  inner.x >= outer.x - 0.15 && inner.y >= outer.y - 0.15 && right(inner) <= right(outer) + 0.15 && bottom(inner) <= bottom(outer) + 0.15

describe("a block", () => {
  const LOOP = "participant A\nparticipant B\nparticipant C\nA->>B: before\nloop daily\nA->>B: ping\nB-->>A: pong\nend\nA->>B: after"

  it("has a frame that holds the messages in it, words and all, and none of the others", () => {
    // Pele draws the frame 20 past the two lifelines its messages join, and so 84 short of a third.
    const picture = draw(LOOP)
    const frame = box(picture, "block:loop daily")
    for (const id of ["message:A>B:ping", "message:A>B:ping:label", "message:A>B:ping:head", "message:B>A:pong", "message:B>A:pong:label", "message:B>A:pong:head"]) {
      expect(holds(frame, box(picture, id)), id).toBe(true)
    }
    expect(bottom(box(picture, "message:A>B:before:head"))).toBeLessThan(frame.y)
    expect(box(picture, "message:A>B:after:label").y).toBeGreaterThanOrEqual(bottom(frame) - 0.15)
    expect(frame.x).toBeLessThan(lifeline(picture, "A").x)
    expect(right(frame)).toBeGreaterThan(lifeline(picture, "B").x)
    expect(right(frame)).toBeLessThan(lifeline(picture, "C").x)
    meets(lifeline(picture, "A").x - frame.x, right(frame) - lifeline(picture, "B").x)
  })

  it("has a tab at its top left corner that names its kind, its label beside the tab, and its first message under both", () => {
    const picture = draw(LOOP)
    const frame = box(picture, "block:loop daily")
    const tab = box(picture, "block:loop daily:tab")
    meets(tab.x, frame.x)
    meets(tab.y, frame.y)
    expect(said(the(picture, "block:loop daily:kind"))).toBe("loop")
    expect(holds(tab, box(picture, "block:loop daily:kind"))).toBe(true)
    // Mermaid writes a block's label in square brackets.
    expect(said(the(picture, "block:loop daily:label"))).toBe("[daily]")
    expect(box(picture, "block:loop daily:label").x).toBeGreaterThanOrEqual(right(tab))
    expect(holds(frame, box(picture, "block:loop daily:label"))).toBe(true)
    expect(box(picture, "message:A>B:ping:label").y).toBeGreaterThanOrEqual(bottom(tab) - 0.15)
  })

  it("grows to the right to hold a label longer than its messages are wide", () => {
    const picture = draw("participant A\nparticipant B\nloop a condition a good deal longer than the short message\nA->>B: hi\nend")
    expect(box(picture, "block:loop a condition a good deal longer than the short message:label").width).toBeGreaterThan(lifeline(picture, "B").x - lifeline(picture, "A").x)
    expect(holds(box(picture, "block:loop a condition a good deal longer than the short message"), box(picture, "block:loop a condition a good deal longer than the short message:label"))).toBe(true)
  })

  it("inside another is wholly inside its frame, clear of its sides and under its tab", () => {
    // Pele draws the outer frame 10 past the inner on each side.
    const picture = draw("participant A\nparticipant B\nloop outer\nopt inner\nA->>B: hi\nend\nend")
    const outer = box(picture, "block:loop outer")
    const inner = box(picture, "block:opt inner")
    expect(inner.x).toBeGreaterThan(outer.x + 1)
    expect(right(inner)).toBeLessThan(right(outer) - 1)
    expect(inner.y).toBeGreaterThanOrEqual(bottom(box(picture, "block:loop outer:tab")) - 0.15)
    expect(bottom(inner)).toBeLessThan(bottom(outer) - 1)
  })

  it("with nothing in it is drawn across every lifeline", () => {
    // Pele draws an empty loop from 20 left of the first lifeline to 20 right of the last.
    const picture = draw("participant A\nparticipant B\nparticipant C\nloop nothing\nend")
    const frame = box(picture, "block:loop nothing")
    expect(frame.x).toBeLessThan(lifeline(picture, "A").x)
    expect(right(frame)).toBeGreaterThan(lifeline(picture, "C").x)
    meets(lifeline(picture, "A").x - frame.x, right(frame) - lifeline(picture, "C").x)
  })

  it("has a line of dashes across it at an else, under the branch before, with the else's condition under the line", () => {
    // Pele draws the line from one side of the frame to the other, 12 under the last message of the first branch.
    const picture = draw("participant A\nparticipant B\nalt it worked\nA->>B: yes\nelse it failed\nB->>A: no\nend")
    const frame = box(picture, "block:alt it worked")
    const [from, to] = points(the(picture, "block:alt it worked:divider:it failed"))
    if (from === undefined || to === undefined) throw new Error("the divider is no line")
    meets(from.x, frame.x)
    meets(to.x, right(frame))
    meets(from.y, to.y)
    expect(the(picture, "block:alt it worked:divider:it failed").dash).toBe("dashed")
    expect(from.y).toBeGreaterThan(bottom(box(picture, "message:A>B:yes:head")))
    const condition = box(picture, "block:alt it worked:branch:it failed")
    expect([said(the(picture, "block:alt it worked:label")), said(the(picture, "block:alt it worked:branch:it failed"))]).toEqual(["[it worked]", "[it failed]"])
    expect(condition.y).toBeGreaterThanOrEqual(from.y)
    expect(holds(frame, condition)).toBe(true)
    expect(box(picture, "message:B>A:no:label").y).toBeGreaterThanOrEqual(bottom(condition) - 0.15)
  })
})

describe("a highlight", () => {
  it("is a box of its colour around the messages in it, drawn under the lifelines", () => {
    const picture = draw("participant A\nparticipant B\nA->>B: before\nrect rgb(200, 255, 200)\nA->>B: in\nend\nA->>B: after")
    const frame = box(picture, "block:highlight")
    expect(the(picture, "block:highlight").style?.["fill"]).toBe("rgb(200, 255, 200)")
    for (const id of ["message:A>B:in", "message:A>B:in:label", "message:A>B:in:head"]) expect(holds(frame, box(picture, id)), id).toBe(true)
    expect(bottom(box(picture, "message:A>B:before:head"))).toBeLessThan(frame.y)
    expect(box(picture, "message:A>B:after:label").y).toBeGreaterThanOrEqual(bottom(frame) - 0.15)
    const ids = picture.marks.map((mark) => mark.id)
    expect(ids.indexOf("block:highlight")).toBeLessThan(ids.indexOf("lifeline:A"))
    expect(ids.indexOf("lifeline:A")).toBeLessThan(ids.indexOf("message:A>B:in"))
  })

  it("inside another is inside its box and drawn over it", () => {
    // Pele writes the outer box first and the inner after it, 10 inside on each side.
    const picture = draw("participant A\nparticipant B\nrect rgb(200, 255, 200)\nA->>B: out\nrect rgb(255, 200, 200)\nB->>A: in\nend\nend")
    expect(holds(box(picture, "block:highlight"), box(picture, "block:highlight#2"))).toBe(true)
    expect(box(picture, "block:highlight#2").x).toBeGreaterThan(box(picture, "block:highlight").x + 1)
    const ids = picture.marks.map((mark) => mark.id)
    expect(ids.indexOf("block:highlight#2")).toBeGreaterThan(ids.indexOf("block:highlight"))
  })
})

describe("a box of participants", () => {
  it("holds its participants' heads and feet with room to spare, its title over the heads, and no other participant", () => {
    const picture = draw("box Front\nparticipant A\nparticipant B\nend\nbox Back\nparticipant C\nend\nA->>C: hi")
    const front = box(picture, "box:Front")
    for (const id of ["A", "B"]) {
      expect(holds(front, head(picture, id)), id).toBe(true)
      expect(holds(front, head(picture, id, "foot")), id).toBe(true)
    }
    expect(front.x).toBeLessThan(head(picture, "A").x - 1)
    expect(right(front)).toBeGreaterThan(right(head(picture, "B")) + 1)
    expect(right(front)).toBeLessThan(head(picture, "C").x)
    expect(said(the(picture, "box:Front:label"))).toBe("Front")
    expect(holds(front, box(picture, "box:Front:label"))).toBe(true)
    expect(bottom(box(picture, "box:Front:label"))).toBeLessThanOrEqual(head(picture, "A").y + 0.15)
    expect(holds(box(picture, "box:Back"), head(picture, "C"))).toBe(true)
  })

  it("stands as far from the next box, or from the next participant, as two participants stand from each other", () => {
    // Pele leaves 40 between two boxes, between a box and a head, and between two heads.
    const picture = draw("box Front\nparticipant A\nend\nbox Back\nparticipant B\nend\nparticipant C\nparticipant D")
    const apart = head(picture, "D").x - right(head(picture, "C"))
    meets(box(picture, "box:Back").x - right(box(picture, "box:Front")), apart)
    meets(head(picture, "C").x - right(box(picture, "box:Back")), apart)
  })

  it("is as wide as its title needs, its participant still in the middle and the next one clear of it", () => {
    const picture = draw("box A title a good deal longer than one participant is wide\nparticipant A\nend\nparticipant B")
    const title = the(picture, "box:A title a good deal longer than one participant is wide:label").words
    expect(title?.lines).toHaveLength(1)
    expect(box(picture, "box:A title a good deal longer than one participant is wide").width).toBeGreaterThanOrEqual(title?.width ?? Infinity)
    meets(centre(box(picture, "box:A title a good deal longer than one participant is wide")).x, lifeline(picture, "A").x)
    expect(head(picture, "B").x).toBeGreaterThan(right(box(picture, "box:A title a good deal longer than one participant is wide")) + 1)
  })

  it("is filled with its colour, and one that is transparent is drawn as a box with no colour is", () => {
    // Pele fills `box transparent Back` as it fills `box Back`. The reader gives such a box no colour, and a model
    // made by hand may still say transparent in so many words.
    const boxed = (color?: string): Mark.Picture =>
      Sequence.type.draw({ participants: [{ id: "A" }], boxes: [{ label: "Back", members: ["A"], ...(color === undefined ? {} : { color }) }], items: [] })
    const painted = (picture: Mark.Picture): ReadonlyArray<unknown> =>
      picture.marks.filter((mark) => mark.role === "box" || mark.role === "box-label").map(({ fill, stroke, style, ink }) => ({ fill, stroke, style, ink }))
    expect(painted(boxed("transparent"))).toEqual(painted(boxed()))
    expect(painted(boxed())).toHaveLength(2)
    expect(the(boxed("rgb(200, 220, 255)"), "box:Back").style?.["fill"]).toBe("rgb(200, 220, 255)")
    expect(the(draw("box rgb(200, 220, 255) Back\nparticipant A\nend"), "box:Back").style?.["fill"]).toBe("rgb(200, 220, 255)")
  })
})

describe("a sequence's title", () => {
  it("is over the heads, its middle over the middle of the drawing", () => {
    const picture = draw("title Ordering\nparticipant A\nparticipant B\nA->>B: hi")
    const title = box(picture, "title")
    expect(said(the(picture, "title"))).toBe("Ordering")
    expect(bottom(title)).toBeLessThan(head(picture, "A").y)
    meets(centre(title).x, (head(picture, "A").x + right(head(picture, "B"))) / 2)
  })
})

describe("a sequence", () => {
  it("reads down the page in the order written: each message, note and block starts under the start of the one before", () => {
    const picture = draw("participant A\nparticipant B\nA->>B: one\nNote over A: two\nloop three\nB->>A: four\nend\nA->>A: five\nNote right of B: six\nB->>A: seven")
    const tops = ["message:A>B:one", "note:two", "block:loop three", "message:B>A:four", "message:A>A:five", "note:six", "message:B>A:seven"].map((id) => box(picture, id).y)
    expect(tops).toEqual([...tops].sort((a, b) => a - b))
    expect(new Set(tops).size).toBe(tops.length)
  })

  it.each([
    ["plain", "participant A\nparticipant B\nA->>B: hi"],
    ["with a title", "title A title a good deal wider than the two participants under it\nparticipant A\nparticipant B\nA->>B: hi"],
    ["with a box", "box Front\nparticipant A\nend\nparticipant B\nA->>B: hi"],
    ["with no feet", "participant A\nparticipant B\nA->>B: hi\nNote right of B: at the edge"]
  ])("has one margin all round its marks, %s", (name, lines) => {
    const picture = draw(lines, name === "with no feet" ? { mirror: false } : undefined)
    const all = around(picture.marks)
    expect(all.x).toBeGreaterThan(4)
    meets(all.y, all.x)
    // A picture's size is a whole number of pixels, so the far margins may be up to a pixel more.
    for (const far of [picture.width - right(all), picture.height - bottom(all)]) {
      expect(far).toBeGreaterThanOrEqual(all.x - 0.15)
      expect(far).toBeLessThan(all.x + 1.15)
    }
  })

  it("is drawn narrower in a room too narrow for it, its words wrapped, where each lifeline still has room for a line of them", () => {
    const lines = "participant A\nparticipant B\nA->>B: a message long enough that the two lifelines stand far apart to hold it on one line"
    const natural = draw(lines)
    const narrow = draw(lines, undefined, 400)
    expect(natural.width).toBeGreaterThan(400)
    expect(the(natural, "message:A>B:a message long enough that the two lifelines stand far apart to hold it on one line:label").words?.lines).toHaveLength(1)
    expect(narrow.width).toBeLessThanOrEqual(400)
    expect(the(narrow, "message:A>B:a message long enough that the two lifelines stand far apart to hold it on one line:label").words?.lines.length).toBeGreaterThan(1)
    // The words are still between the two lifelines, where a drawing in rows sets them across the whole room.
    expect(box(narrow, "message:A>B:a message long enough that the two lifelines stand far apart to hold it on one line:label").x).toBeGreaterThan(lifeline(narrow, "A").x)
    expect(right(box(narrow, "message:A>B:a message long enough that the two lifelines stand far apart to hold it on one line:label"))).toBeLessThan(lifeline(narrow, "B").x)
    expect(draw(lines, undefined, natural.width)).toEqual(natural)
  })
})

/** A width for words that a case can work out: 7 pixels a character at any size, and 9 a character in bold. */
const SEVEN = TestFont.fixed(7, 9).measure

/** Twelve words of four letters. By SEVEN a word is 28 across and the space between two is 7. */
const TWELVE = "aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj kkkk llll"

/** A sequence drawn with its words measured by SEVEN, in a room so wide where one is given. */
const measured = (lines: string, room?: number): Mark.Picture =>
  Sequence.type.draw(Result.getOrThrow(decode(`sequenceDiagram\n${lines}`)), { measure: SEVEN, ...(room === undefined ? {} : { room }) })

/** What each line of a mark's words says. */
const lined = (picture: Mark.Picture, id: string): ReadonlyArray<string> => said(the(picture, id)).split("\n")

describe("a sequence at its natural width", () => {
  it("has heads 64 wide at the least, 40 apart where nothing is said between them", () => {
    // Pele draws two participants alone as heads 64 wide, the first from -32 and the second from 72.
    const picture = draw("participant A\nparticipant B")
    meets(head(picture, "A").width, 64)
    meets(head(picture, "B").width, 64)
    meets(head(picture, "B").x - right(head(picture, "A")), 40)
  })

  it("gives a head 16 of room at each side of words wider than that leaves", () => {
    // Twenty letters are 140 across, and Pele's head is its words' width and 16 at each side.
    meets(head(measured("participant A as abcdefghijklmnopqrst"), "A").width, 140 + 2 * 16)
  })

  it("holds two lifelines apart by the words of a message between them, 12 clear at each end and a bar's width", () => {
    // Forty letters are 280 across. Pele asks for the words, 12 at each end of them, and the 10 of an activation's bar.
    const picture = measured(`participant A\nparticipant B\nA->>B: ${"abcdefghij".repeat(4)}`)
    meets(lifeline(picture, "B").x - lifeline(picture, "A").x, 280 + 2 * 12 + 10)
  })

  it("draws a block's frame 20 past the lifelines its messages join", () => {
    // Pele draws this loop from 20 left of the first lifeline to 20 right of the second.
    const picture = draw("participant A\nparticipant B\nloop x\nA->>B: hi\nend")
    meets(lifeline(picture, "A").x - box(picture, "block:loop x").x, 20)
    meets(right(box(picture, "block:loop x")) - lifeline(picture, "B").x, 20)
  })

  it("wraps the words of a message that asks for it at 160 across, and leaves any other message on one line", () => {
    // Mermaid wraps a message written with `wrap:`, and Pele wraps it at 160. Four words and their three spaces are
    // 133 across, and a fifth would make 168.
    const wrapped = measured(`participant A\nparticipant B\nA->>B: wrap: ${TWELVE}`)
    expect(lined(wrapped, "message:A>B:aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj kkkk llll:label")).toEqual(["aaaa bbbb cccc dddd", "eeee ffff gggg hhhh", "iiii jjjj kkkk llll"])
    expect(lined(measured(`participant A\nparticipant B\nA->>B: ${TWELVE}`), "message:A>B:aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj kkkk llll:label")).toEqual([TWELVE])
  })

  it("gives a block's label 240 across before it wraps, each line set from the left", () => {
    // Pele lets a block grow to the right to give its label 240. With the bracket Mermaid writes before it, six words
    // and their spaces are 210 across, and a seventh would make 245. Ours starts the label beside the tab, so each of
    // its lines starts there, where Pele sets each in the middle of the room right of the tab.
    const picture = measured(`participant A\nparticipant B\nloop ${TWELVE}\nA->>B: hi\nend`)
    expect(lined(picture, "block:loop aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj kkkk llll:label")).toEqual(["[aaaa bbbb cccc dddd eeee ffff", "gggg hhhh iiii jjjj kkkk llll]"])
    expect(the(picture, "block:loop aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj kkkk llll:label").words?.align).toBe("start")
  })
})

describe("a sequence drawn tight", () => {
  // Three participants in a room of 500 have 476 between its margins of 12, so each lifeline has 158 and a third.
  // That is room for a line of words, so the drawing is tight and not in rows. Its sizes are those of Pele's drawing
  // in a `maxWidth`: 48, 8, 8, 6 and 12 where the natural drawing has 64, 40, 16, 12 and 20. Pele then breaks a
  // long word and spreads its lifelines over the room, and ours does neither. So the places here are worked out from
  // the sizes, and Pele's own drawing of these lines has other numbers.
  it("has heads 48 wide at the least and 8 apart, 8 at each side of their words, the sizes of Pele's tight drawing", () => {
    const lines = `participant A\nparticipant B\nparticipant C as abcdefghijklmnopqrst\nloop x\nA->>B: ${"abcdefghij".repeat(4)}\nend`
    const picture = measured(lines, 500)
    expect(picture.width).toBeLessThan(measured(lines).width)
    meets(head(picture, "A").width, 48)
    meets(head(picture, "C").x - right(head(picture, "B")), 8)
    // Twenty letters are 140 across.
    meets(head(picture, "C").width, 140 + 2 * 8)
    // A message's words keep 6 clear at each end, with the 10 of a bar, and a frame is 12 past its lifelines.
    meets(lifeline(picture, "B").x - lifeline(picture, "A").x, 280 + 2 * 6 + 10)
    meets(lifeline(picture, "A").x - box(picture, "block:loop x").x, 12)
    meets(right(box(picture, "block:loop x")) - lifeline(picture, "B").x, 12)
  })

  it("wraps a message's words and a block's label at a lifeline's share of the room, less the 8 between two heads and 24", () => {
    // The width is the first one Pele wraps at, with our margin: a share of 158 and a third, less 32, is 126 and a
    // third. Three words and their two spaces are 98 across, and a fourth would make 133. Pele goes on to wrap again
    // at the room its lifelines end with, and ours keeps this width.
    const picture = measured(`participant A\nparticipant B\nparticipant C\nloop ${TWELVE}\nA->>B: ${TWELVE}\nend`, 500)
    expect(lined(picture, "message:A>B:aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj kkkk llll:label")).toEqual(["aaaa bbbb cccc", "dddd eeee ffff", "gggg hhhh iiii", "jjjj kkkk llll"])
    // With the bracket Mermaid writes before it, three words of the label are 105 across, and a fourth would make 140.
    expect(lined(picture, "block:loop aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj kkkk llll:label")).toEqual(["[aaaa bbbb cccc", "dddd eeee ffff", "gggg hhhh iiii", "jjjj kkkk llll]"])
  })
})

describe("a sequence in rows", () => {
  // Three participants in a room of 340 have 316 between its margins of 12, so each lifeline has 105 and a third:
  // too little for a line of words, so the drawing is in rows.
  const ROWS = `participant A\nparticipant B\nparticipant C\nA->>B: ${TWELVE}\nB->>C: hi`

  it("is as wide as its room, its outer heads at the room's margins and its lifelines evenly apart", () => {
    const picture = measured(ROWS, 340)
    expect(picture.width).toBe(340)
    meets(head(picture, "A").x, 12)
    meets(right(head(picture, "C")), 340 - 12)
    // The long message holds its lifelines no further apart than the short one holds its own.
    meets(lifeline(picture, "B").x - lifeline(picture, "A").x, lifeline(picture, "C").x - lifeline(picture, "B").x)
  })

  it("sets a message's words across the room over its arrow, inside the room's margins", () => {
    // The words keep the 12 clear at each end that a message's words keep at natural width, so they have 316 less 24.
    // Eight words and their seven spaces are 273 across, and a ninth would make 308.
    const picture = measured(ROWS, 340)
    expect(lined(picture, "message:A>B:aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj kkkk llll:label")).toEqual(["aaaa bbbb cccc dddd eeee ffff gggg hhhh", "iiii jjjj kkkk llll"])
    const words = box(picture, "message:A>B:aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj kkkk llll:label")
    expect(words.x).toBeGreaterThanOrEqual(12)
    expect(right(words)).toBeLessThanOrEqual(340 - 12)
    expect(right(words)).toBeGreaterThan(lifeline(picture, "B").x)
    expect(bottom(words)).toBeLessThanOrEqual(message(picture, "A>B:aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj kkkk llll").y)
  })
})

describe("a sequence's words", () => {
  const SIZED = "participant A\nparticipant B\nautonumber\nA->>B: hi\nNote over A: so\nloop x\nB->>A: yo\nend"
  /** The sizes of a participant's words, a message's, a note's, a number's and a block's kind, drawn at a size. */
  const sizes = (size?: number): ReadonlyArray<number | undefined> => {
    const picture = Sequence.type.draw(Result.getOrThrow(decode(`sequenceDiagram\n${SIZED}`)), size === undefined ? {} : { size })
    return ["participant:A", "message:A>B:hi:label", "note:so", "number:A>B:hi", "block:loop x:kind"].map((id) => the(picture, id).words?.size)
  }

  it("are the size a label is laid out at where none is given, and the size given where one is", () => {
    expect(sizes()[0]).toBe(Picture.words("a").size)
    expect(sizes(20)[0]).toBe(20)
  })

  it.each([undefined, 20])("are smaller for a message and a note than for a participant, and smaller again for a number and a block's kind, at size %s", (size) => {
    const [name = 0, said = 0, note, number = 0, kind] = sizes(size)
    expect(said).toBeLessThan(name)
    expect(note).toBe(said)
    expect(number).toBeLessThan(said)
    expect(kind).toBe(number)
  })

  it.each([undefined, 10, 20])("are largest in the title, bold and 1.15 times a participant's, 16 at the default 14, at size %s", (size) => {
    const picture = Sequence.type.draw(Result.getOrThrow(decode(`sequenceDiagram\ntitle Plan\n${SIZED}`)), size === undefined ? {} : { size })
    const name = the(picture, "participant:A").words?.size ?? NaN
    const title = the(picture, "title").words
    expect([title?.size, title?.weight]).toEqual([Math.round(name * 1.15), 600])
    // Pele sets its title at the names' size. Ours stands over every other word of the drawing.
    for (const mark of picture.marks) if (mark.id !== "title" && mark.words !== undefined) expect(mark.words.size, mark.id).toBeLessThan(title?.size ?? 0)
  })

  it("are never under 9 pixels, the least the library shrinks words to, at a size of 10", () => {
    for (const size of sizes(10)) expect(size).toBeGreaterThanOrEqual(9)
  })

  it("take no room where nothing is written: no title, and no label on a block or a box that has none", () => {
    const picture = Sequence.type.draw({
      participants: [{ id: "A" }, { id: "B" }],
      boxes: [{ members: ["A"] }],
      items: [{ type: "block", kind: "loop", items: [{ type: "message", from: "A", to: "B", text: "hi" }] }]
    })
    for (const id of ["title", "block:loop:label", "box::label"]) expect(Picture.find(picture, id), id).toBeUndefined()
    expect(said(the(picture, "block:loop:kind"))).toBe("loop")
  })

  it("break inside a word only where it is wider than a line can ever be, twice the 160 they wrap at", () => {
    // Thirty letters are 210 across: wider than the 160 a message wraps at, and still one line, as Pele sets it.
    const long = "abcdefghij".repeat(3)
    expect(lined(measured(`participant A\nparticipant B\nA->>B: wrap: ${long}`), "message:A>B:abcdefghijabcdefghijabcdefghij:label")).toEqual([long])
    // Sixty letters are 420 across. Forty-five of them are 315, and a forty-sixth would make 322. The 320 is the
    // library's own limit: Pele leaves a word whole however long it is.
    const longer = "abcdefghij".repeat(6)
    expect(lined(measured(`participant A\nparticipant B\nA->>B: wrap: ${longer}`), "message:A>B:abcdefghijabcdefghijabcdefghijabcdefghijabcdefghijabcdefghij:label")).toEqual([longer.slice(0, 45), longer.slice(45)])
  })

  it("are bold for a title and a block's kind, and as wide as bold words are", () => {
    // Four letters in bold are 36 across by SEVEN, where four regular ones are 28.
    const picture = measured("title Plan\nparticipant A\nparticipant B\nloop x\nA->>B: hi\nend")
    for (const id of ["title", "block:loop x:kind"]) {
      expect(the(picture, id).words?.weight, id).toBe(600)
      expect(the(picture, id).words?.width, id).toBe(36)
    }
  })

  it("keep a bold word whole in a room narrower than it", () => {
    // In a room of 100 words wrap at 52. `critical` in bold is 72 across, wider than that and no wider than a line
    // can be, so it stays on one line.
    expect(lined(measured("participant A\nparticipant B\ncritical x\nA->>B: hi\nend", 100), "block:critical x:kind")).toEqual(["critical"])
  })

  it("show the icon and the formula a caller draws for what they name", () => {
    const picture = Sequence.type.draw(Result.getOrThrow(decode("sequenceDiagram\nparticipant A as fa:fa-user Ann\nparticipant B\nA->>B: $$x^2$$")), {
      icons: (name) => (name === "fa:fa-user" ? { path: "M0 0h24v24H0z" } : undefined),
      math: (tex) => (tex === "x^2" ? { svg: "<g/>", width: 30, height: 12 } : undefined)
    })
    const inlines = (id: string): ReadonlyArray<Mark.Inline | undefined> => (the(picture, id).words?.lines ?? []).flatMap((line) => line.runs.map((run) => run.inline))
    expect(inlines("participant:A").map((inline) => inline?.path)).toContain("M0 0h24v24H0z")
    expect(inlines("message:A>B:$$x^2$$:label").map((inline) => inline?.svg)).toContain("<g/>")
  })
})

/** One participant of a kind, drawn alone with its words measured by SEVEN. */
const alone = (kind: Sequence.Kind, label?: string): Mark.Picture =>
  Sequence.type.draw({ participants: [{ id: "A", kind, ...(label === undefined ? {} : { label }) }], items: [] }, { measure: SEVEN })

/** The nth point a mark's path goes through, which it must have. */
const pointAt = (picture: Mark.Picture, id: string, index: number): Mark.Point => {
  const found = points(the(picture, id))[index]
  if (found === undefined) throw new Error(`${id} has no point ${index}`)
  return found
}

describe("a participant drawn as a figure", () => {
  it.each(["actor", "boundary", "control", "entity", "database"] as const)("has its %s in the 34 pixels over its name, and its name on its lifeline", (kind) => {
    // Pele draws each of the five figures between its head's top and 34 under it, and the name under that.
    const picture = alone(kind)
    const top = head(picture, "A").y
    const figure = around(partOf(picture, "A", "head").filter((mark) => mark.id !== "participant:A:label"))
    const name = box(picture, "participant:A:label")
    expect(figure.y).toBeGreaterThanOrEqual(top - 0.15)
    expect(bottom(figure)).toBeLessThanOrEqual(top + 34.15)
    expect(name.y).toBeGreaterThanOrEqual(bottom(figure))
    meets(centre(name).x, lifeline(picture, "A").x)
    expect(said(the(picture, "participant:A:label"))).toBe("A")
  })

  it("is an actor with a head over a body, arms across the body and legs from its end", () => {
    // Pele's actor has a round head on the lifeline, a body straight down from under it, arms level across the body
    // as far to one side as the other, and two legs from the body's end to the figure's foot.
    const picture = alone("actor")
    const own = lifeline(picture, "A").x
    const face = box(picture, "participant:A")
    const at = (index: number): Mark.Point => pointAt(picture, "participant:A:lines", index)
    const [neck, hips, hand, otherHand, foot, fork, otherFoot] = [at(0), at(1), at(2), at(3), at(4), at(5), at(6)]
    meets(centre(face).x, own)
    meets(neck.x, own)
    meets(neck.y, bottom(face))
    meets(hips.x, own)
    expect(hips.y).toBeGreaterThan(neck.y)
    meets(hand.y, otherHand.y)
    expect(hand.y).toBeGreaterThan(neck.y)
    expect(hand.y).toBeLessThan(hips.y)
    expect(hand.x).toBeLessThan(own)
    meets(own - hand.x, otherHand.x - own)
    expect(fork).toEqual(hips)
    meets(foot.y, otherFoot.y)
    expect(foot.y).toBeGreaterThan(hips.y)
    expect(foot.x).toBeLessThan(own)
    meets(own - foot.x, otherFoot.x - own)
  })

  it("is a boundary with a circle and a bar left of it, as tall as the circle and joined to its side at its middle", () => {
    // Pele's boundary has a circle 22 across over the lifeline, a bar 11 left of it, and a line from the bar's
    // middle to the circle's near side.
    const picture = alone("boundary")
    const own = lifeline(picture, "A").x
    const circle = box(picture, "participant:A")
    const at = (index: number): Mark.Point => pointAt(picture, "participant:A:lines", index)
    const [barTop, barEnd, joinStart, joinEnd] = [at(0), at(1), at(2), at(3)]
    expect(circle.x).toBeLessThan(own)
    expect(right(circle)).toBeGreaterThan(own)
    meets(barTop.x, barEnd.x)
    expect(barTop.x).toBeLessThan(circle.x - 1)
    meets(barTop.y, circle.y)
    meets(barEnd.y, bottom(circle))
    meets(joinStart.x, barTop.x)
    meets(joinEnd.x, circle.x)
    meets(joinStart.y, centre(circle).y)
    meets(joinEnd.y, centre(circle).y)
  })

  it("is a control with a circle on the lifeline and an arrow's head on the circle's top", () => {
    // Pele's control has a circle 22 across and an open head that points left, its point on the top of the circle
    // within a pixel of the lifeline, and its two ends as far over the point as under it.
    const picture = alone("control")
    const own = lifeline(picture, "A").x
    const circle = box(picture, "participant:A")
    const at = (index: number): Mark.Point => pointAt(picture, "participant:A:lines", index)
    const [upper, point, lower] = [at(0), at(1), at(2)]
    meets(centre(circle).x, own)
    meets(point.y, circle.y)
    expect(Math.abs(point.x - own)).toBeLessThanOrEqual(1.15)
    expect(upper.x).toBeGreaterThan(point.x + 1)
    meets(lower.x, upper.x)
    expect(upper.y).toBeLessThan(point.y)
    meets(point.y - upper.y, lower.y - point.y)
  })

  it("is an entity with a circle on the lifeline and a line under it, as wide as the circle", () => {
    // Pele's entity has a circle 22 across and a level line 4 under it, from under one side to under the other.
    const picture = alone("entity")
    const circle = box(picture, "participant:A")
    const [from, to] = [pointAt(picture, "participant:A:lines", 0), pointAt(picture, "participant:A:lines", 1)]
    meets(centre(circle).x, lifeline(picture, "A").x)
    meets(from.y, to.y)
    expect(from.y).toBeGreaterThan(bottom(circle))
    expect(from.y).toBeLessThan(bottom(circle) + 6)
    meets(from.x, circle.x)
    meets(to.x, right(circle))
  })

  it("is a database with a drum on the lifeline: two sides of one height, and a rim from one side's top to the other's", () => {
    // Pele's database has two straight sides 28 apart, a curve under them, a curve over them, and the near half of
    // the top's rim drawn from the top of one side to the top of the other.
    const picture = alone("database")
    const at = (index: number): Mark.Point => pointAt(picture, "participant:A", index)
    // The drum's path goes down the left side, round under to the right side's foot, and up that side.
    const [leftTop, leftFoot, rightFoot, rightTop] = [at(0), at(1), at(4), at(5)]
    meets(centre(box(picture, "participant:A")).x, lifeline(picture, "A").x)
    meets(leftTop.x, leftFoot.x)
    meets(rightTop.x, rightFoot.x)
    expect(rightTop.x).toBeGreaterThan(leftTop.x + 10)
    meets(leftTop.y, rightTop.y)
    meets(leftFoot.y, rightFoot.y)
    expect(leftFoot.y).toBeGreaterThan(leftTop.y + 10)
    const rim = points(the(picture, "participant:A:lines"))
    expect(rim[0]).toEqual(leftTop)
    expect(rim[rim.length - 1]).toEqual(rightTop)
  })

  it("is 40 across at the least, and its name's width and 4 at each side where that is more", () => {
    // Pele stands two actors 80 apart: 20 for each one's half, and the 40 between any two participants. With a
    // name of twenty letters, 140 across, the first is 148 wide, and they stand 74, 40 and 20 apart.
    const apart = (lines: string): number => lifeline(measured(lines), "B").x - lifeline(measured(lines), "A").x
    meets(apart("actor A\nactor B"), 20 + 40 + 20)
    meets(apart("actor A as abcdefghijklmnopqrst\nactor B"), 74 + 40 + 20)
  })
})

describe("a participant drawn as a box", () => {
  it("is half as tall again as its words and 20, where it has one line of them", () => {
    // Pele draws a head of one line 44 tall at 16 pixels: 24 and 20. At the library's own 14 that is 21 and 20.
    const sized = (size?: number): number =>
      head(Sequence.type.draw({ participants: [{ id: "A" }], items: [] }, size === undefined ? {} : { size }), "A").height
    expect(sized(16)).toBe(44)
    expect(sized()).toBe(41)
  })

  it("has 10 over its words and 10 under them, where it has more lines than one", () => {
    // Pele draws a head of three lines, 63 of words, 83 tall.
    const picture = draw("participant A as one<br/>two<br/>three\nparticipant B\nA->>B: hi")
    expect(the(picture, "participant:A").words?.lines).toHaveLength(3)
    meets(head(picture, "A").height, (the(picture, "participant:A").words?.height ?? NaN) + 2 * 10)
  })

  it("is two boxes for collections, each the size of a plain participant's, the one behind 5 up and 5 to the right", () => {
    // Pele's collections are two boxes 64 by 44 at 16 pixels, as its plain participant is, the back one set off by 5
    // each way and written first, with the name in the front one and the lifeline under the middle of the two.
    const picture = alone("collections")
    const plain = head(alone("participant"), "A")
    const [front, back] = [box(picture, "participant:A"), box(picture, "participant:A:back")]
    expect([front.width, front.height]).toEqual([plain.width, plain.height])
    expect([back.width, back.height]).toEqual([plain.width, plain.height])
    meets(back.x - front.x, 5)
    meets(front.y - back.y, 5)
    expect(said(the(picture, "participant:A"))).toBe("A")
    const ids = picture.marks.map((mark) => mark.id)
    expect(ids.indexOf("participant:A:back")).toBeLessThan(ids.indexOf("participant:A"))
    meets(lifeline(picture, "A").x, (front.x + right(back)) / 2)
    meets(lifeline(picture, "A").top, bottom(front))
  })

  it("is a drum on its side for a queue, its straight edges as long as a plain participant is wide and an end 6 past each", () => {
    // Pele's queue has a top and a bottom edge 64 long, as wide as its plain participant, with an end that bulges
    // 6 past each, the right end's rim drawn again inside it, and the name between the ends.
    const picture = alone("queue")
    const plain = head(alone("participant"), "A")
    const drum = box(picture, "participant:A")
    const [topLeft, topRight] = [pointAt(picture, "participant:A", 0), pointAt(picture, "participant:A", 1)]
    meets(drum.width, plain.width + 2 * 6)
    meets(drum.height, plain.height)
    meets(centre(drum).x, lifeline(picture, "A").x)
    meets(topLeft.y, drum.y)
    meets(topRight.y, drum.y)
    meets(topLeft.x, drum.x + 6)
    meets(topRight.x, right(drum) - 6)
    const rim = box(picture, "participant:A:lines")
    meets(right(rim), topRight.x)
    meets(rim.x, topRight.x - 6)
    meets(rim.height, drum.height)
    const name = box(picture, "participant:A:label")
    expect(said(the(picture, "participant:A:label"))).toBe("A")
    expect(name.x).toBeGreaterThanOrEqual(topLeft.x - 0.15)
    expect(right(name)).toBeLessThanOrEqual(topRight.x + 0.15)
    expect(name.y).toBeGreaterThanOrEqual(drum.y - 0.15)
    expect(bottom(name)).toBeLessThanOrEqual(bottom(drum) + 0.15)
  })
})

describe("the participants a sequence shows", () => {
  it("include one that only an activate line names, where the diagram hides the unused", () => {
    // Pele shows A and B of these three, and leaves out C.
    expect(shown(draw("participant A\nparticipant B\nparticipant C\nA->>A: x\nactivate B", { hideUnused: true }))).toEqual(["A", "B"])
  })

  it("are each drawn once, where a model made by hand lists one twice", () => {
    // The reader lists a participant once however often the text names it. A mark's id is its participant's, so
    // two heads for one would be two marks of one id.
    const picture = Sequence.type.draw({ participants: [{ id: "A" }, { id: "B" }, { id: "A" }], items: [] })
    expect(shown(picture)).toEqual(["A", "B"])
    const ids = picture.marks.map((mark) => mark.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it("have a name that asks to wrap set at 160 across, in a head that holds it", () => {
    // Pele sets these eight words on two lines of four, 133 across, in a head 165 wide.
    const picture = measured("participant A as wrap: aaaa bbbb cccc dddd eeee ffff gggg hhhh\nparticipant B")
    expect(lined(picture, "participant:A")).toEqual(["aaaa bbbb cccc dddd", "eeee ffff gggg hhhh"])
    meets(head(picture, "A").width, 133 + 2 * 16)
  })

  it("stand at the top of the page, however tall a head made later is", () => {
    // Pele draws A's head from 0 to 44 beside a created head of four lines, where it draws A's head alone.
    const lines = "participant A\nA->>A: x"
    const later = draw(`${lines}\ncreate participant B as one<br/>two<br/>three<br/>four\nA->>B: hi`)
    expect(head(later, "B").height).toBeGreaterThan(head(later, "A").height + 10)
    meets(head(later, "A").y, head(draw(lines), "A").y)
    meets(lifeline(later, "A").top, bottom(head(later, "A")))
  })
})

describe("the room a sequence makes", () => {
  it("gives a number a badge as wide as its digits and 4 at each side, 16 at the least and 16 tall", () => {
    // Pele draws the badge of 1000, 28 across, 36 wide and 16 tall, and the badge of 1 16 wide.
    const badge = (start: string): Mark.Box => box(measured(`autonumber${start}\nparticipant A\nparticipant B\nA->>B: hi`), "number:A>B:hi")
    expect(badge(" 1000")).toMatchObject({ width: 28 + 2 * 4, height: 16 })
    expect(badge("")).toMatchObject({ width: 16, height: 16 })
  })

  it("gives a note 10 at each side of its words, and 6 over and under them", () => {
    // Pele draws a note of ten letters, 70 across, 90 wide and 12 taller than its line of words.
    const picture = measured("participant A\nparticipant B\nNote right of A: abcdefghij")
    meets(box(picture, "note:abcdefghij").width, 70 + 2 * 10)
    meets(box(picture, "note:abcdefghij").height, (the(picture, "note:abcdefghij").words?.height ?? NaN) + 2 * 6)
  })

  it("gives a note of a letter 40 across, wider than its words and 10 at each side, which Pele draws it", () => {
    // By SEVEN "a" is 7 across, so its words and 10 a side are 27, the width Pele gives the note. Ours keeps a note 40 wide at the least.
    for (const side of ["right of", "left of", "over"]) {
      const picture = measured(`participant A\nparticipant B\nNote ${side} A: a`)
      expect(the(picture, "note:a").words?.width, side).toBe(7)
      meets(box(picture, "note:a").width, 40)
    }
  })

  it("holds two lifelines apart for a note over both, so that the note ends 16 past each", () => {
    // Pele draws a note of forty letters over A and B 300 wide, from 16 left of A to 16 right of B.
    const picture = measured(`participant A\nparticipant B\nNote over A,B: ${"abcdefghij".repeat(4)}`)
    const note = box(picture, "note:abcdefghijabcdefghijabcdefghijabcdefghij")
    meets(note.width, 280 + 2 * 10)
    meets(lifeline(picture, "A").x - note.x, 16)
    meets(right(note) - lifeline(picture, "B").x, 16)
  })

  it("holds a creating message's lifelines apart by its words and half the new head as well", () => {
    // Pele stands these two 276 apart: thirty letters at 210, 12 clear at each end, a bar's 10, and half of the
    // new head's 64. So the words end before the head starts.
    const picture = measured(`participant A\ncreate participant B\nA->>B: ${"abcdefghij".repeat(3)}`)
    meets(lifeline(picture, "B").x - lifeline(picture, "A").x, 210 + 2 * 12 + 10 + 32)
    expect(box(picture, "message:A>B:abcdefghijabcdefghijabcdefghij:label").x).toBeGreaterThan(lifeline(picture, "A").x)
    expect(right(box(picture, "message:A>B:abcdefghijabcdefghijabcdefghij:label"))).toBeLessThan(head(picture, "B").x)
  })

  it("holds a message's lifelines apart by its words and its two circles as well", () => {
    // Pele stands these two 260 apart: 210, 12 clear at each end, a bar's 10, and 16 for a circle at each end.
    const picture = measured(`participant A\nparticipant B\nA()->>()B: ${"abcdefghij".repeat(3)}`)
    meets(lifeline(picture, "B").x - lifeline(picture, "A").x, 210 + 2 * 12 + 10 + 16)
  })

  it("moves no lifeline for a long message that the room made for a shorter one inside it already holds, whichever is written first", () => {
    // Pele stands A and C 314 apart for forty letters from one to the other, with B midway, and C and D the 104 any
    // two heads are apart. That is 418 from A to D, more than the 384 that fifty letters between those two ask for.
    const [forty, fifty] = ["abcdefghij".repeat(4), "abcdefghij".repeat(5)]
    for (const lines of [`A->>C: ${forty}\nA->>D: ${fifty}`, `A->>D: ${fifty}\nA->>C: ${forty}`]) {
      const picture = measured(`participant A\nparticipant B\nparticipant C\nparticipant D\n${lines}`)
      const at = (id: string): number => lifeline(picture, id).x
      meets(at("B") - at("A"), (280 + 2 * 12 + 10) / 2)
      meets(at("C") - at("B"), (280 + 2 * 12 + 10) / 2)
      meets(at("D") - at("C"), 64 + 40)
    }
  })

  it("wraps a message that asks for it at the room between its lifelines, where that is more than 160", () => {
    // Pele sets both of these on one line. The first, sixty letters, holds the lifelines 454 apart, and the
    // second's twelve words are 413 across.
    const picture = measured(`participant A\nparticipant B\nA->>B: ${"abcdefghij".repeat(6)}\nA->>B: wrap: ${TWELVE}`)
    expect(lined(picture, "message:A>B:aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj kkkk llll:label")).toEqual([TWELVE])
  })

  it("wraps a note over two participants that asks for it at the room between them, where that is more than 160", () => {
    // Pele sets this note on one line, in a box from 16 left of A to 16 right of B.
    const picture = measured(`participant A\nparticipant B\nA->>B: ${"abcdefghij".repeat(6)}\nNote over A,B: wrap: ${TWELVE}`)
    expect(lined(picture, "note:aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj kkkk llll")).toEqual([TWELVE])
    meets(lifeline(picture, "A").x - box(picture, "note:aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj kkkk llll").x, 16)
  })
})

describe("the room a block makes", () => {
  it("gives its tab its kind's words and 7 at each side, 20 tall", () => {
    // Pele's tab for a loop is 50 by 20: `loop` in bold is 36 across.
    expect(box(measured("participant A\nparticipant B\nloop x\nA->>B: hi\nend"), "block:loop x:tab")).toMatchObject({ width: 36 + 2 * 7, height: 20 })
  })

  it("grows to the right to hold its label 8 from its tab, with 16 after it", () => {
    // Pele draws this frame 298 wide: the tab's 50, 8, the label's thirty-two characters at 224, and 16. It starts
    // 20 left of A's lifeline, as a frame with a short label does.
    const picture = measured(`participant A\nparticipant B\nloop ${"abcdefghij".repeat(3)}\nA->>B: hi\nend`)
    const label = box(picture, "block:loop abcdefghijabcdefghijabcdefghij:label")
    meets(lifeline(picture, "A").x - box(picture, "block:loop abcdefghijabcdefghijabcdefghij").x, 20)
    meets(label.x - right(box(picture, "block:loop abcdefghijabcdefghijabcdefghij:tab")), 8)
    meets(right(box(picture, "block:loop abcdefghijabcdefghijabcdefghij")) - right(label), 16)
    meets(box(picture, "block:loop abcdefghijabcdefghijabcdefghij").width, 50 + 8 + 224 + 16)
  })

  it("wraps its label at the room its frame has, where that is more than 240", () => {
    // Pele sets this label on two lines, eleven words and one. The frame is 494 wide for its message of sixty
    // letters, which leaves the label 420. Eleven words with their bracket are 385 across, and the twelfth with its
    // bracket would make 427.
    const picture = measured(`participant A\nparticipant B\nloop ${TWELVE}\nA->>B: ${"abcdefghij".repeat(6)}\nend`)
    expect(lined(picture, "block:loop aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj kkkk llll:label")).toEqual(["[aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj kkkk", "llll]"])
  })

  it("holds the loop and the words of a message to its own sender, and ends 20 past their room", () => {
    // Pele draws this frame from 20 left of the lifeline to 206 right of it: a bar's 10, the loop's 28, 8, the
    // words' 140, and 20.
    const picture = measured(`participant A\nparticipant B\nloop x\nA->>A: ${"abcdefghij".repeat(2)}\nend`)
    const frame = box(picture, "block:loop x")
    for (const id of ["message:A>A:abcdefghijabcdefghij", "message:A>A:abcdefghijabcdefghij:head", "message:A>A:abcdefghijabcdefghij:label"]) expect(holds(frame, box(picture, id)), id).toBe(true)
    meets(lifeline(picture, "A").x - frame.x, 20)
    meets(right(frame) - lifeline(picture, "A").x, 10 + 28 + 8 + 140 + 20)
  })

  it("holds the head its message creates, and ends 20 past it", () => {
    // Pele draws this frame from 20 left of A's lifeline to 20 right of the new head.
    const picture = measured("participant A\nloop x\ncreate participant B\nA->>B: hi\nend")
    expect(holds(box(picture, "block:loop x"), head(picture, "B"))).toBe(true)
    meets(right(box(picture, "block:loop x")) - right(head(picture, "B")), 20)
  })
})

describe("a message's ends", () => {
  it("reach its receiver's lifeline where the bar that starts under it is its sender's", () => {
    // Pele draws `A->>B` with `activate A` under it from A's lifeline to B's, and the answer to the side of A's bar.
    const picture = draw("participant A\nparticipant B\nA->>B: x\nactivate A\nB->>A: y")
    const bar = box(picture, "activation:A")
    meets(bar.y, message(picture, "A>B:x").y)
    meets(message(picture, "A>B:x").from.x, lifeline(picture, "A").x)
    meets(pointOf(the(picture, "message:A>B:x:head"), 1).x, lifeline(picture, "B").x)
    meets(pointOf(the(picture, "message:B>A:y:head"), -1).x, right(bar))
  })

  it("meet the side of a bar that starts under it, though a line that ends its sender's bar comes between", () => {
    // Pele draws this message from the right side of A's bar, which ends at it, to the left side of B's, which
    // starts at it.
    const picture = draw("participant A\nparticipant B\nactivate A\nA->>B: one\ndeactivate A\nactivate B\nB->>A: two\ndeactivate B")
    const [ending, starting] = [box(picture, "activation:A"), box(picture, "activation:B")]
    meets(bottom(ending), message(picture, "A>B:one").y)
    meets(starting.y, message(picture, "A>B:one").y)
    meets(message(picture, "A>B:one").from.x, right(ending))
    meets(pointOf(the(picture, "message:A>B:one:head"), 1).x, starting.x)
  })

  it("are each at a circle's edge where its arrow has a circle at both", () => {
    // Pele draws a circle on each lifeline, the line from the first one's edge and the head's point at the second's.
    const picture = draw("participant A\nparticipant B\nA()->>()B: both")
    const [out, into] = [box(picture, "message:A>B:both:connect:sender"), box(picture, "message:A>B:both:connect:receiver")]
    meets(centre(out).x, lifeline(picture, "A").x)
    meets(centre(into).x, lifeline(picture, "B").x)
    meets(message(picture, "A>B:both").from.x, right(out))
    meets(pointOf(the(picture, "message:A>B:both:head"), 1).x, into.x)
  })

  it("have its number at the end with no head, where its arrow is written the other way round", () => {
    // Pele draws `A/|-B` with its half head at A and its number on B's lifeline, the line ending at the badge's side.
    const picture = draw("autonumber\nparticipant A\nparticipant B\nA/|-B: back")
    const badge = box(picture, "number:A>B:back")
    meets(centre(badge).x, lifeline(picture, "B").x)
    meets(centre(badge).y, message(picture, "A>B:back").y)
    meets(message(picture, "A>B:back").to.x, badge.x)
    meets(pointOf(the(picture, "message:A>B:back:tail"), -1).x, lifeline(picture, "A").x)
  })

  it("stop 18 short of the lifeline of an actor it creates, clear of the figure", () => {
    // Pele ends a message that creates an actor 18 from the actor's lifeline, where its arms reach 10.
    const picture = draw("participant A\ncreate actor C\nA->>C: hi")
    const point = pointOf(the(picture, "message:A>C:hi:head"), 1)
    meets(lifeline(picture, "C").x - point.x, 18)
    expect(point.x).toBeLessThan(box(picture, "participant:C:lines").x)
  })

  it("say in its kind whether its line is solid or dotted, with its head's name", () => {
    // A page styles a message by its kind, which is written as a class.
    const picture = draw("A->>B: asks\nB-->>A: answers\nA-xB: lost")
    expect(["message:A>B:asks", "message:B>A:answers", "message:A>B:lost"].map((id) => the(picture, id).kind)).toEqual(["solid-arrow", "dotted-arrow", "solid-cross"])
    expect(the(picture, "message:B>A:answers:head").kind).toBe("dotted-arrow")
  })
})

describe("what follows in a sequence", () => {
  it("is under a bar that is closed as soon as it is opened, a note on that lifeline too", () => {
    // Pele draws the bar 14 tall and the note 10 under its end.
    const picture = draw("participant A\nparticipant B\nA->>B: do\nactivate B\ndeactivate B\nNote over B: x")
    meets(box(picture, "note:x").y - bottom(box(picture, "activation:B")), 10)
  })

  it("is under the head a message creates, and that head is under the message before, though it has no words", () => {
    // Pele draws the new head from 93 to 137 down, with the message that creates it at 115 and the one before at 87.
    const picture = draw("participant A\nparticipant B\nA->>B: hi\ncreate participant C\nA->>C:")
    expect(Picture.find(picture, "message:A>C::label")).toBeUndefined()
    expect(head(picture, "C").y).toBeGreaterThan(message(picture, "A>B:hi").y)
    meets(centre(head(picture, "C")).y, message(picture, "A>C:").y)
  })

  it("is a message with no words 8 and 6 under the line before, nearer than the 20 Pele leaves", () => {
    // Every message has 8 over the room for its words. One with words keeps 24 or more there, and one with none 6.
    const picture = draw("participant A\nparticipant B\nA->>B: hi\nB->>A:\nA->>B:")
    expect(["B>A:", "A>B:"].map((name) => Picture.find(picture, `message:${name}:label`))).toEqual([undefined, undefined])
    meets(message(picture, "B>A:").y - message(picture, "A>B:hi").y, 8 + 6)
    meets(message(picture, "A>B:").y - message(picture, "B>A:").y, 8 + 6)
  })
})

/** The loop of a message to its own sender, by the message's name: where it leaves, where it comes back, and how far out it goes. */
const loopOf = (picture: Mark.Picture, name: string): Readonly<{ leaves: Mark.Point; returns: Mark.Point; out: number }> => {
  const through = points(the(picture, `message:${name}`))
  const [leaves] = through
  const returns = through[through.length - 1]
  if (leaves === undefined || returns === undefined) throw new Error(`message ${name} is no path`)
  return { leaves, returns, out: Math.max(...through.map((point) => point.x)) }
}

describe("a message to its own sender, with more on it", () => {
  it("has its words' middle level with the middle of its loop", () => {
    // Pele sets one line of words with its middle at 75, beside a loop that leaves at 64 and comes back at 86.
    const picture = draw("participant A\nparticipant B\nA->>A: think it over")
    const { leaves, returns } = loopOf(picture, "A>A:think it over")
    meets(centre(box(picture, "message:A>A:think it over:label")).y, (leaves.y + returns.y) / 2)
  })

  it("starts its words under the line before, where they are taller than its loop", () => {
    // Pele draws the loop 22 tall beside three lines of words, 54 tall, that start 14 under the message before.
    const picture = draw("participant A\nparticipant B\nA->>B: before\nA->>A: one<br/>two<br/>three\nA->>B: after")
    const { leaves, returns } = loopOf(picture, "A>A:one<br/>two<br/>three")
    const words = box(picture, "message:A>A:one<br/>two<br/>three:label")
    expect(words.height).toBeGreaterThan(returns.y - leaves.y)
    expect(words.y).toBeGreaterThanOrEqual(message(picture, "A>B:before").y)
    meets(centre(words).y, (leaves.y + returns.y) / 2)
    expect(box(picture, "message:A>B:after:label").y).toBeGreaterThanOrEqual(bottom(words) - 0.15)
  })

  it("comes back to the side of the bar it starts, which starts where the message's row ends", () => {
    // Pele draws `A->>+A` out from the lifeline and back to the right side of the new bar. The bar starts where the
    // loop comes back, or under the message's words where those end lower: beside three lines of words Pele's loop
    // comes back at 102 and its bar starts at 118.
    for (const text of ["think", "one<br/>two<br/>three"]) {
      const picture = draw(`participant A\nparticipant B\nA->>+A: ${text}\nA->>B: go`)
      const name = `A>A:${text}`
      const bar = box(picture, `activation:A:${name}`)
      const { leaves, returns } = loopOf(picture, name)
      meets(leaves.x, lifeline(picture, "A").x)
      meets(pointOf(the(picture, `message:${name}:head`), -1).x, right(bar))
      meets(bar.y, Math.max(returns.y, bottom(box(picture, `message:${name}:label`))))
    }
  })

  it("has a circle where it leaves and one where it comes back, where its arrow has both", () => {
    // Pele draws both circles on the lifeline, one at each end of the loop, and the head's point at the lower one's edge.
    const picture = draw("participant A\nparticipant B\nA()->>()A: think")
    const { leaves, returns } = loopOf(picture, "A>A:think")
    const [out, into] = [box(picture, "message:A>A:think:connect:sender"), box(picture, "message:A>A:think:connect:receiver")]
    meets(centre(out).x, lifeline(picture, "A").x)
    meets(centre(out).y, leaves.y)
    meets(centre(into).x, lifeline(picture, "A").x)
    meets(centre(into).y, returns.y)
    meets(leaves.x, right(out))
    meets(pointOf(the(picture, "message:A>A:think:head"), -1).x, right(into))
  })

  it("has its number where it leaves, on the lifeline, and its line from the badge's far side", () => {
    // Pele draws the badge with its middle on the lifeline at the height the loop leaves at, and the loop from the
    // badge's right side.
    const picture = draw("autonumber\nparticipant A\nparticipant B\nA->>A: think")
    const badge = box(picture, "number:A>A:think")
    const { leaves } = loopOf(picture, "A>A:think")
    meets(centre(badge).x, lifeline(picture, "A").x)
    meets(centre(badge).y, leaves.y)
    meets(leaves.x, right(badge))
  })

  it("has a head where it leaves and a head where it comes back, where its arrow points both ways", () => {
    // Pele draws both heads with their points on the lifeline and lying to its right.
    const picture = draw("participant A\nparticipant B\nA<<->>A: think")
    const { leaves, returns } = loopOf(picture, "A>A:think")
    const own = lifeline(picture, "A").x
    for (const [part, end] of [["tail", leaves], ["head", returns]] as const) {
      const point = pointOf(the(picture, `message:A>A:think:${part}`), -1)
      meets(point.x, own)
      meets(point.y, end.y)
      expect(right(box(picture, `message:A>A:think:${part}`))).toBeGreaterThan(own + 4)
    }
    expect(leaves.x).toBeGreaterThan(own + 0.5)
  })
})

describe("a box of participants, in more than one place", () => {
  it("is drawn around each stretch of its members that stand together, and around no one between them", () => {
    // Pele draws this box twice, around A and around C, each with the title, and B outside both.
    const picture = draw("participant A\nparticipant B\nbox Group\nparticipant A\nparticipant C\nend\nA->>C: hi")
    const boxes = Picture.withRole(picture, "box")
    expect(boxes).toHaveLength(2)
    const [first, second] = boxes.map((mark) => Mark.bounds(mark))
    if (first === undefined || second === undefined) throw new Error("no two boxes")
    expect(holds(first, head(picture, "A"))).toBe(true)
    expect(holds(second, head(picture, "C"))).toBe(true)
    expect(right(first)).toBeLessThan(head(picture, "B").x)
    expect(second.x).toBeGreaterThan(right(head(picture, "B")))
    expect(Picture.withRole(picture, "box-label").map(said)).toEqual(["Group", "Group"])
    // Each mark has an id of its own, so the two stretches and their titles are four ids.
    const ids = picture.marks.map((mark) => mark.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it("stands as far from the participant before it as from the one after, where its title makes it wide", () => {
    // Pele draws this box 300 wide for its title of forty letters, 40 from A's head and 40 from C's.
    const picture = measured(`participant A\nbox ${"abcdefghij".repeat(4)}\nparticipant B\nend\nparticipant C`)
    const wide = box(picture, "box:abcdefghijabcdefghijabcdefghijabcdefghij")
    meets(wide.width, 280 + 2 * 10)
    meets(wide.x - right(head(picture, "A")), 40)
    meets(head(picture, "C").x - right(wide), 40)
  })
})

describe("words a lifeline runs through", () => {
  it("are on a plate that covers the lifeline behind them, 3 past each end of the words, and other words have none", () => {
    // Pele draws a plate 139 wide behind `over the middle one`, 133 across by SEVEN, where B's lifeline runs
    // through it, and none behind `no`, which sits between two lifelines.
    const picture = measured("participant A\nparticipant B\nparticipant C\nA->>C: over the middle one\nA->>B: no")
    const plate = box(picture, "message:A>C:over the middle one:label:plate")
    const words = the(picture, "message:A>C:over the middle one:label").words
    meets(plate.width, 19 * 7 + 2 * 3)
    meets(centre(plate).x, lifeline(picture, "B").x)
    meets(centre(plate).y, centre(box(picture, "message:A>C:over the middle one:label")).y)
    expect(plate.height).toBeGreaterThan((words?.height ?? Infinity) - 4)
    expect(plate.height).toBeLessThanOrEqual(words?.height ?? 0)
    // The plate is the page's colour, written after the lifelines and before its words.
    expect(the(picture, "message:A>C:over the middle one:label:plate").fill).toBe("bg")
    const ids = picture.marks.map((mark) => mark.id)
    expect(ids.indexOf("message:A>C:over the middle one:label:plate")).toBeGreaterThan(ids.indexOf("lifeline:B"))
    expect(ids.indexOf("message:A>C:over the middle one:label:plate")).toBeLessThan(ids.indexOf("message:A>C:over the middle one:label"))
    expect(Picture.find(picture, "message:A>B:no:label:plate")).toBeUndefined()
  })

  it("are on a plate where they are a block's label, too", () => {
    // Pele draws a plate 230 wide behind this label of thirty-two characters, which B's lifeline runs through.
    const picture = measured(`participant A\nparticipant B\nloop ${"abcdefghij".repeat(3)}\nA->>B: hi\nend`)
    meets(box(picture, "block:loop abcdefghijabcdefghijabcdefghij:label:plate").width, 224 + 2 * 3)
    meets(centre(box(picture, "block:loop abcdefghijabcdefghijabcdefghij:label:plate")).x, centre(box(picture, "block:loop abcdefghijabcdefghijabcdefghij:label")).x)
  })
})

describe("a sequence's picture", () => {
  const named = (lines: string): Mark.Picture => draw(`${lines}\nA->>B: hi`)

  it("is called by its accessible title, else by the title it shows, else a sequence diagram", () => {
    // Mermaid's accTitle names a diagram for a reader who can't see it. Pele writes it as the SVG's title.
    expect(named("accTitle: The name\ntitle Shown").title).toBe("The name")
    expect(named("title Shown").title).toBe("Shown")
    expect(named("participant A").title).toBe("Sequence diagram")
  })

  it("carries its accessible description, and none where the diagram gives none", () => {
    // Pele writes Mermaid's accDescr as the SVG's desc.
    expect(named("accDescr: What it shows").description).toBe("What it shows")
    expect(Object.keys(named("participant A"))).not.toContain("description")
  })
})

describe("a sequence in a narrow room", () => {
  // Two participants in a room have its width less two margins of 12, halved, for each lifeline. A lifeline's words
  // get that less the 8 between two heads and 24, as in a tight drawing, and under 120 for them the drawing is in rows.
  const LINES = `participant A\nparticipant B\nA->>B: ${TWELVE}`

  it("is drawn tight where each lifeline's words have 120, and in rows where they have less", () => {
    // In a room of 328 each lifeline has 152 and its words 120. In a room of 326 the words have 119.
    const tight = measured(LINES, 328)
    expect(lined(tight, "message:A>B:aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj kkkk llll:label")).toEqual(["aaaa bbbb cccc", "dddd eeee ffff", "gggg hhhh iiii", "jjjj kkkk llll"])
    expect(right(box(tight, "message:A>B:aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj kkkk llll:label"))).toBeLessThan(lifeline(tight, "B").x)
    // In rows the words are set across the room: 326 less 24 and 24 is 278, and eight words are 273 across.
    const inRows = measured(LINES, 326)
    expect(lined(inRows, "message:A>B:aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj kkkk llll:label")).toEqual(["aaaa bbbb cccc dddd eeee ffff gggg hhhh", "iiii jjjj kkkk llll"])
    expect(inRows.width).toBe(326)
  })

  it("keeps a note in rows inside the room, though it is right of the last participant", () => {
    const picture = measured(`${LINES}\nNote right of B: aaaa bbbb`, 300)
    expect(picture.width).toBe(300)
    expect(right(box(picture, "note:aaaa bbbb"))).toBeLessThanOrEqual(300 - 12 + 0.15)
    expect(box(picture, "note:aaaa bbbb").x).toBeGreaterThanOrEqual(12 - 0.15)
  })

  it("keeps a note's middle on its participant's lifeline in rows, where the note is wider than all the heads", () => {
    // Pele's narrow drawing of one participant with a note over it has the note's middle on the lifeline.
    const picture = measured("participant A\nNote over A: aaaa bbbb cccc dddd eeee ffff", 150)
    expect(box(picture, "note:aaaa bbbb cccc dddd eeee ffff").width).toBeGreaterThan(head(picture, "A").width)
    meets(centre(box(picture, "note:aaaa bbbb cccc dddd eeee ffff")).x, lifeline(picture, "A").x)
  })
})

/** What a path names in a model: what is reached by following the path's keys from the model. */
const reach = (model: unknown, path: Mark.Of): unknown =>
  path.reduce<unknown>((node, key) => (typeof node === "object" && node !== null ? Reflect.get(node, key) : undefined), model)

describe("what a sequence's mark names in its model", () => {
  // A mark's `of` is the path of what it draws, so that a page pressed on a mark finds the item to show or change.
  // Following the path from the model must reach that item.
  /** A sequence read and drawn: what each of its marks, by id, names in its model. */
  const named = (lines: string, options?: Sequence.Options): ((id: string) => unknown) => {
    const read = Result.getOrThrow(decode(`sequenceDiagram\n${lines}`))
    const model = options === undefined ? read : { ...read, options }
    const picture = Sequence.type.draw(model)
    return (id) => reach(model, the(picture, id).of)
  }

  it("is the message, the note or the block it draws, inside a block or a branch as outside one", () => {
    const of = named("participant A\nparticipant B\nautonumber\nA->>B: one\nNote over A: first\nloop daily\nB->>A: two\nNote over B: second\nend\nalt x\nA->>B: three\nelse y\nB->>A: four\nend")
    expect(of("message:A>B:one")).toMatchObject({ type: "message", text: "one" })
    expect(of("message:B>A:two")).toMatchObject({ type: "message", text: "two" })
    expect(of("message:A>B:three")).toMatchObject({ type: "message", text: "three" })
    for (const part of ["message:B>A:four", "message:B>A:four:label", "message:B>A:four:head", "number:B>A:four"]) expect(of(part), part).toMatchObject({ type: "message", text: "four" })
    expect(of("note:first")).toMatchObject({ type: "note", text: "first" })
    expect(of("note:second")).toMatchObject({ type: "note", text: "second" })
    expect(of("block:loop daily")).toMatchObject({ type: "block", kind: "loop", label: "daily" })
    for (const part of ["block:alt x", "block:alt x:tab", "block:alt x:kind", "block:alt x:label"]) expect(of(part), part).toMatchObject({ type: "block", kind: "alt", label: "x" })
  })

  it("is the branch, for an else's line and its condition", () => {
    const of = named("participant A\nparticipant B\nalt x\nA->>B: three\nelse y\nB->>A: four\nend")
    for (const part of ["block:alt x:divider:y", "block:alt x:branch:y"]) expect(of(part), part).toMatchObject({ label: "y", items: [{ type: "message", text: "four" }] })
  })

  it("is the participant, for its head, its foot, its lifeline and its cross, though one before it is hidden", () => {
    // A is hidden as unused, so B is the first participant drawn and the second in the model.
    const of = named("participant A\nparticipant B\nactor C\nB->>C: hi\ndestroy C\nB-xC: go", { hideUnused: true })
    for (const part of ["participant:B", "participant:B:foot", "lifeline:B"]) expect(of(part), part).toMatchObject({ id: "B" })
    for (const part of ["participant:C", "participant:C:lines", "participant:C:label", "lifeline:C", "participant:C:destroy"]) expect(of(part), part).toMatchObject({ id: "C", kind: "actor" })
  })

  it("is the line that opens a bar: the message with a plus, or the activate line", () => {
    const of = named("participant A\nparticipant B\nA->>+B: do\nactivate A\nB-->>-A: done\ndeactivate A")
    expect(of("activation:B:A>B:do")).toMatchObject({ type: "message", text: "do" })
    expect(of("activation:A")).toMatchObject({ type: "activate", participant: "A" })
  })

  it("is the box for a box and its title, and the title for the diagram's title", () => {
    const of = named("title Plan\nbox Group\nparticipant A\nend\nparticipant B\nA->>B: hi")
    for (const part of ["box:Group", "box:Group:label"]) expect(of(part), part).toMatchObject({ label: "Group", members: ["A"] })
    expect(of("title")).toBe("Plan")
  })
})

describe("a message's number, counted on", () => {
  it("keeps its count and its step where the numbering is turned off and on again", () => {
    // Pele numbers these five 10, 15, 25 and 30, and shows none on the third.
    const picture = draw("autonumber 10 5\nA->>B: one\nA->>B: two\nautonumber off\nA->>B: three\nautonumber\nA->>B: four\nA->>B: five")
    expect(Picture.withRole(picture, "number").map((mark) => [mark.id, said(mark)])).toEqual([["number:A>B:one", "10"], ["number:A>B:two", "15"], ["number:A>B:four", "25"], ["number:A>B:five", "30"]])
  })

  it("counts in tenths in the digits written, with no more after them", () => {
    // Pele numbers these four 1, 1.1, 1.2 and 1.3. Adding a tenth three times in binary gives 1.3000000000000003.
    const picture = draw("autonumber 1 0.1\nA->>B: one\nB->>A: two\nA->>B: three\nA->>B: four")
    expect(Picture.withRole(picture, "number").map(said)).toEqual(["1", "1.1", "1.2", "1.3"])
  })

  it("is 2 clear of a circle at its end, and the line starts at its far side", () => {
    // Pele draws the circle on the sender's lifeline, the badge 2 past the circle's edge, and the line from the badge.
    const picture = draw("autonumber\nparticipant A\nparticipant B\nA()->>B: x\nB()->>A: y")
    const [first, second] = [box(picture, "number:A>B:x"), box(picture, "number:B>A:y")]
    meets(first.x - right(box(picture, "message:A>B:x:connect:sender")), 2)
    meets(message(picture, "A>B:x").from.x, right(first))
    meets(box(picture, "message:B>A:y:connect:sender").x - right(second), 2)
    meets(message(picture, "B>A:y").from.x, second.x)
  })

  it("is 2 clear of the circle at the far end of an arrow written the other way round, where the line stops at it", () => {
    // Pele draws `A/|-()B` with its circle on B's lifeline, its badge 2 short of the circle, and the line to the badge.
    const picture = draw("autonumber\nparticipant A\nparticipant B\nA/|-()B: back")
    const badge = box(picture, "number:A>B:back")
    meets(box(picture, "message:A>B:back:connect:receiver").x - right(badge), 2)
    meets(message(picture, "A>B:back").to.x, badge.x)
  })

  it("is where the loop comes back, for a message to its own sender written the other way round", () => {
    // Pele draws `A/|-A` with its half head where the loop leaves and its badge where the loop comes back.
    const picture = draw("autonumber\nparticipant A\nparticipant B\nA/|-A: think")
    const { leaves, returns } = loopOf(picture, "A>A:think")
    meets(centre(box(picture, "number:A>A:think")).x, lifeline(picture, "A").x)
    meets(centre(box(picture, "number:A>A:think")).y, returns.y)
    meets(pointOf(the(picture, "message:A>A:think:tail"), -1).y, leaves.y)
  })

  it("has room beside a message to its own sender: the next lifeline and a frame stand its badge further off", () => {
    // Pele stands these two 218 apart, 16 more than with no number: a bar's 10, the loop's 28, 8, twenty letters at
    // 140, 16, and the badge's 16. Its frame ends 222 right of the lifeline, 16 more than with no number.
    const picture = measured(`autonumber\nparticipant A\nparticipant B\nloop x\nA->>A: ${"abcdefghij".repeat(2)}\nend`)
    meets(lifeline(picture, "B").x - lifeline(picture, "A").x, 10 + 28 + 8 + 140 + 16 + 16)
    meets(right(box(picture, "block:loop x")) - lifeline(picture, "A").x, 10 + 28 + 8 + 140 + 16 + 20)
  })
})

describe("a participant a message destroys", () => {
  it("is each end of a message that destroys both: a cross on each lifeline, where it ends, and no foot", () => {
    // Pele draws a cross on A's lifeline and one on B's, both 16 under this message, and no foot for either.
    const picture = draw("participant A\nparticipant B\nA->>B: hi\ndestroy A\ndestroy B\nA-xB: go")
    for (const id of ["A", "B"]) {
      const cross = around(partOf(picture, id, "destroy"))
      meets(centre(cross).x, lifeline(picture, id).x)
      meets(centre(cross).y, message(picture, "A>B:go").y + 16)
      meets(lifeline(picture, id).bottom, centre(cross).y)
      expect(partOf(picture, id, "foot")).toEqual([])
    }
  })

  it("has one cross where the message that destroys it is one to itself", () => {
    // Pele draws one cross of two arms for these lines, though A is both ends of the message.
    const picture = draw("participant A\nparticipant B\nA->>B: hi\ndestroy A\nA-xA: go")
    expect(partOf(picture, "A", "destroy")).toHaveLength(2)
    const ids = picture.marks.map((mark) => mark.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it("has what is written next under its cross: a note 10 under the cross's end", () => {
    // Pele draws B's cross from 134 to 146 down and this note from 156.
    const picture = draw("participant A\nparticipant B\nA->>B: hi\ndestroy B\nA-xB: go\nNote over A: x")
    meets(box(picture, "note:x").y - bottom(around(partOf(picture, "B", "destroy"))), 10)
  })
})

describe("a sequence's measures, in more cases", () => {
  it("draws an arrow's head 8 long and 6.72 across", () => {
    // Pele's head is the triangle from its point to 8 back and 3.36 to each side.
    const head = box(draw("participant A\nparticipant B\nA->>B: hi"), "message:A>B:hi:head")
    meets(head.width, 8)
    meets(head.height, 6.72)
  })

  it("draws the first message 22 and its words' height under the heads", () => {
    // Pele draws the first message 43 under its heads with one line of words, 21 tall, and 58 under them with two
    // lines, 36 tall.
    for (const text of ["one", "one<br/>two"]) {
      const picture = draw(`participant A\nparticipant B\nA->>B: ${text}`)
      meets(message(picture, `A>B:${text}`).y - bottom(head(picture, "A")), (the(picture, `message:A>B:${text}:label`).words?.height ?? NaN) + 22)
    }
  })

  it("moves each lifeline a long message crosses by an equal share of the room it needs", () => {
    // Pele stands A and C 454 apart for these sixty letters, 420 with 12 clear at each end and a bar's 10, and B
    // midway, 227 from each.
    const picture = measured(`participant A\nparticipant B\nparticipant C\nA->>C: ${"abcdefghij".repeat(6)}`)
    meets(lifeline(picture, "C").x - lifeline(picture, "A").x, 420 + 2 * 12 + 10)
    meets(lifeline(picture, "B").x - lifeline(picture, "A").x, 227)
  })

  it("grows a block for an else's condition, which has the whole frame less 8 at each side", () => {
    // Pele draws this frame 310 wide for a condition of forty-two characters, 294 across, 8 inside each side. The
    // tab takes none of an else's room, as it does of the label's beside it.
    const picture = measured(`participant A\nparticipant B\nalt x\nA->>B: hi\nelse ${"abcdefghij".repeat(4)}\nA->>B: yo\nend`)
    const [frame, condition] = [box(picture, "block:alt x"), box(picture, "block:alt x:branch:abcdefghijabcdefghijabcdefghijabcdefghij")]
    meets(frame.width, 294 + 2 * 8)
    meets(condition.x - frame.x, 8)
    meets(right(frame) - right(condition), 8)
  })

  it("draws a block's frame around a head its message creates to the left, 20 past it", () => {
    // Pele draws this frame from 20 left of B's new head to 20 right of D's lifeline.
    const picture = draw("participant A\nloop x\ncreate participant B\nparticipant D\nD->>B: hi\nend")
    const frame = box(picture, "block:loop x")
    expect(lifeline(picture, "B").x).toBeLessThan(lifeline(picture, "D").x)
    meets(head(picture, "B").x - frame.x, 20)
    meets(right(frame) - lifeline(picture, "D").x, 20)
  })

  it("draws every bar that nothing closes to the end of its lifeline, the second a step right of the first", () => {
    // Pele draws both of these bars from the first message to where A's foot starts, the second 4 to the right.
    const picture = draw("participant A\nparticipant B\nA->>B: hi\nactivate A\nactivate A\nB->>A: yo")
    const [first, second] = [box(picture, "activation:A"), box(picture, "activation:A#2")]
    meets(bottom(first), lifeline(picture, "A").bottom)
    meets(bottom(second), lifeline(picture, "A").bottom)
    meets(second.x - first.x, 4)
  })

  it("draws a box to 10 under its tallest foot, though its last participant's is shorter, its title over its middle", () => {
    // Pele draws this box to 10 under A's foot of three lines, with its title's middle over the box's.
    const picture = draw("box Group\nparticipant A as one<br/>two<br/>three\nparticipant B\nend\nA->>B: hi")
    const group = box(picture, "box:Group")
    expect(head(picture, "A", "foot").height).toBeGreaterThan(head(picture, "B", "foot").height + 10)
    meets(bottom(group) - bottom(head(picture, "A", "foot")), 10)
    meets(centre(box(picture, "box:Group:label")).x, centre(group).x)
    expect(said(the(picture, "box:Group:label"))).toBe("Group")
  })

  it("gives a highlight no style where its colour is one the allow-list refuses", () => {
    // Sanitize leaves out a colour that is an address, so nothing of it is written and the box is the plain highlight.
    const mark = the(
      Sequence.type.draw({
        participants: [{ id: "A" }, { id: "B" }],
        items: [{ type: "highlight", color: "url(https://evil.example/x.svg#a)", items: [{ type: "message", from: "A", to: "B", text: "in" }] }]
      }),
      "block:highlight"
    )
    expect(mark.style).toBeUndefined()
    expect(mark.fill).toBe("frame-bg")
  })

  it("keeps its natural sizes in a room too narrow for it, where a tighter drawing would be no narrower", () => {
    // A tight drawing gives up room around its heads to be narrower. This note's one word of forty-four letters, 308
    // across, can't be broken, so the picture is as wide tight as not, and nothing is given up for it.
    const lines = `participant A\nNote over A: ${"a".repeat(44)}`
    expect(measured(lines).width).toBeGreaterThan(300)
    expect(measured(lines, 300)).toEqual(measured(lines))
  })
})

/** Whether a mark's path goes through a place. */
const through = (mark: Mark.Mark, place: Mark.Point): boolean =>
  points(mark).some((point) => Math.abs(point.x - place.x) <= 0.15 && Math.abs(point.y - place.y) <= 0.15)

describe("the lines a sequence's small shapes are made of", () => {
  it("draws a database's drum with its foot bulging 5 under its sides and its top 5 over them", () => {
    // Pele's drum has sides from 7 to 27 down, and an arc 14 across and 5 deep under them and over them.
    const picture = alone("database")
    const drum = box(picture, "participant:A")
    const [leftTop, leftFoot] = [pointAt(picture, "participant:A", 0), pointAt(picture, "participant:A", 1)]
    meets(bottom(drum) - leftFoot.y, 5)
    meets(leftTop.y - drum.y, 5)
  })

  it("draws a destroying cross as two arms 12 across and 12 down, one falling to the right and one rising", () => {
    // Pele's cross on a lifeline at 104 is a line from 98,134 to 110,146 and one from 110,134 to 98,146.
    const picture = draw("participant A\nparticipant B\nA->>B: hi\ndestroy B\nA-xB: go")
    const slopes = partOf(picture, "B", "destroy").map((arm) => {
      const [from, to] = points(arm)
      if (from === undefined || to === undefined) throw new Error("an arm is no line")
      expect([Math.abs(to.x - from.x), Math.abs(to.y - from.y)]).toEqual([12, 12])
      meets((from.x + to.x) / 2, lifeline(picture, "B").x)
      return Math.sign((to.y - from.y) * (to.x - from.x))
    })
    expect(slopes).toEqual([1, -1])
  })

  it("draws an open head as two arms from its point, 8 back, one 4.5 over the line and one 4.5 under", () => {
    // Pele's open head with its point at 104,87 goes from 96,82.5 to the point and on to 96,91.5.
    const picture = draw("participant A\nparticipant B\nA-)B: hi")
    const [over, point, under] = points(the(picture, "message:A>B:hi:head"))
    if (over === undefined || point === undefined || under === undefined) throw new Error("the head has no three points")
    meets(point.x, lifeline(picture, "B").x)
    meets(point.y, message(picture, "A>B:hi").y)
    meets(point.x - over.x, 8)
    meets(point.x - under.x, 8)
    meets(point.y - over.y, 4.5)
    meets(under.y - point.y, 4.5)
  })

  it("draws a cross head as two strokes 7 across and 7 down, one falling to the right and one rising", () => {
    // Pele's cross before a lifeline at 104 is a line from 96.5,83.5 to 103.5,90.5 and one from 96.5,90.5 to 103.5,83.5.
    const [a, b, c, d] = points(the(draw("participant A\nparticipant B\nA-xB: lost"), "message:A>B:lost:head"))
    if (a === undefined || b === undefined || c === undefined || d === undefined) throw new Error("the head has no four points")
    const slope = (from: Mark.Point, to: Mark.Point): number => {
      meets(Math.abs(to.x - from.x), 7)
      meets(Math.abs(to.y - from.y), 7)
      return Math.sign((to.y - from.y) * (to.x - from.x))
    }
    expect([slope(a, b), slope(c, d)].sort((p, q) => p - q)).toEqual([-1, 1])
  })

  it("draws a half head with three corners: its point, 8 back on the line, and 8 back and 4.5 off it", () => {
    // Pele's half head with its point at 104,87 goes to 96,82.5, straight down to the line at 96,87, and back.
    const picture = draw("participant A\nparticipant B\nA-|\\B: hi")
    const [x, y] = [lifeline(picture, "B").x, message(picture, "A>B:hi").y]
    expect(points(the(picture, "message:A>B:hi:head"))).toHaveLength(3)
    for (const place of [{ x, y }, { x: x - 8, y }, { x: x - 8, y: y - 4.5 }]) expect(through(the(picture, "message:A>B:hi:head"), place), JSON.stringify(place)).toBe(true)
  })

  it("draws a stick head as one stroke, from its point to 8 back and 5 off the line", () => {
    // Pele's stick head with its point at 104,87 is a line to 96,82.
    const picture = draw("participant A\nparticipant B\nA-\\\\B: hi")
    const [x, y] = [lifeline(picture, "B").x, message(picture, "A>B:hi").y]
    expect(points(the(picture, "message:A>B:hi:head"))).toHaveLength(2)
    for (const place of [{ x, y }, { x: x - 8, y: y - 5 }]) expect(through(the(picture, "message:A>B:hi:head"), place), JSON.stringify(place)).toBe(true)
  })
})

describe("a message to its own sender, by Pele's measures", () => {
  it("goes 28 out and comes back 22 lower", () => {
    // Pele's loop leaves a lifeline at 0 at 64 down, goes out to 28 and comes back at 86.
    const picture = draw("participant A\nparticipant B\nA->>A: think")
    const { leaves, returns, out } = loopOf(picture, "A>A:think")
    meets(out - lifeline(picture, "A").x, 28)
    meets(returns.y - leaves.y, 22)
  })

  it("goes 28 out from its number's far side, where it has a number", () => {
    // Pele's numbered loop leaves its badge at 8 and goes out to 36.
    const picture = draw("autonumber\nparticipant A\nparticipant B\nA->>A: think")
    meets(loopOf(picture, "A>A:think").out - right(box(picture, "number:A>A:think")), 28)
  })

  it("has its words 8 clear of its loop, or more", () => {
    // Pele starts these words 8 right of the loop. Ours gives them 4 more, the edge of the box a reader presses.
    const picture = measured(`participant A\nparticipant B\nA->>A: ${"abcdefghij".repeat(2)}`)
    const start = centre(box(picture, "message:A>A:abcdefghijabcdefghij:label")).x - 140 / 2
    expect(start - loopOf(picture, "A>A:abcdefghijabcdefghij").out).toBeGreaterThanOrEqual(8 - 0.15)
    expect(start - loopOf(picture, "A>A:abcdefghijabcdefghij").out).toBeLessThanOrEqual(16)
  })
})

describe("the room a sequence makes, written either way round", () => {
  it("holds two lifelines apart for a numbered message's words and its badge", () => {
    // Pele stands these two 260 apart: thirty letters at 210, 12 clear at each end, a bar's 10 and the badge's 16.
    const picture = measured(`autonumber\nparticipant A\nparticipant B\nA->>B: ${"abcdefghij".repeat(3)}`)
    meets(lifeline(picture, "B").x - lifeline(picture, "A").x, 210 + 2 * 12 + 10 + 16)
  })

  it("holds two lifelines as far apart for a message written right to left as for one written left to right", () => {
    // Pele stands these two 244 apart for thirty letters from B to A, as it does from A to B.
    const picture = measured(`participant A\nparticipant B\nB->>A: ${"abcdefghij".repeat(3)}`)
    meets(lifeline(picture, "B").x - lifeline(picture, "A").x, 210 + 2 * 12 + 10)
  })

  it("draws a note over two participants named right to left as over the two named left to right", () => {
    // Pele draws `Note over B,A` from 16 left of A's lifeline to 16 right of B's.
    const picture = draw("participant A\nparticipant B\nNote over B,A: hi")
    meets(lifeline(picture, "A").x - box(picture, "note:hi").x, 16)
    meets(right(box(picture, "note:hi")) - lifeline(picture, "B").x, 16)
  })

  it("stands a note beside a participant 10 from its lifeline", () => {
    // Pele draws a note right of a lifeline at 0 from 10, and a note left of a lifeline at 104 to 94.
    const picture = draw("participant A\nparticipant B\nNote right of A: hi\nNote left of B: yo")
    meets(box(picture, "note:hi").x - lifeline(picture, "A").x, 10)
    meets(lifeline(picture, "B").x - right(box(picture, "note:yo")), 10)
  })

  it("keeps 10 at each side of a note's words in rows, where the note over two lifelines is wider than they are apart", () => {
    // In rows the lifelines are spaced by their heads alone, so six words, 203 across, are wider than two lifelines
    // 126 apart and the 16 past each. A note has 10 at each side of its words wherever it is.
    const picture = measured("participant A\nparticipant B\nparticipant C\nNote over A,B: aaaa bbbb cccc dddd eeee ffff", 340)
    expect(lined(picture, "note:aaaa bbbb cccc dddd eeee ffff")).toEqual(["aaaa bbbb cccc dddd eeee ffff"])
    expect(lifeline(picture, "B").x - lifeline(picture, "A").x + 2 * 16).toBeLessThan(203)
    meets(box(picture, "note:aaaa bbbb cccc dddd eeee ffff").width, 203 + 2 * 10)
  })

  it("keeps a note over two lifelines about the middle of the two in rows, where it is wider than they are apart", () => {
    // Pele draws a note over two with its middle midway between their lifelines. In rows the lifelines are not
    // moved apart for a wide note, and the note keeps that middle where the room has space at each side of it.
    const picture = measured("participant A\nparticipant B\nparticipant C\nparticipant D\nNote over B,C: aaaa bbbb cccc dddd eeee ffff", 420)
    const [b, c] = [lifeline(picture, "B").x, lifeline(picture, "C").x]
    expect(box(picture, "note:aaaa bbbb cccc dddd eeee ffff").width).toBeGreaterThan(c - b + 2 * 16)
    meets(centre(box(picture, "note:aaaa bbbb cccc dddd eeee ffff")).x, (b + c) / 2)
  })

  it("draws a block inside another 10 inside each of its sides", () => {
    // Pele draws the outer of these two frames from 10 left of the inner to 10 right of it.
    const picture = draw("participant A\nparticipant B\nloop x\nopt y\nA->>B: hi\nend\nend")
    const [outer, inner] = [box(picture, "block:loop x"), box(picture, "block:opt y")]
    meets(inner.x - outer.x, 10)
    meets(right(outer) - right(inner), 10)
  })

  it("stands the heads in a box 10, the title's height and 4 under the box's top", () => {
    // Pele draws these heads 35 under the top of their box: 10, a title 21 tall, and 4.
    const picture = draw("box Group\nparticipant A\nparticipant B\nend\nA->>B: hi")
    meets(head(picture, "A").y - box(picture, "box:Group").y, 10 + (the(picture, "box:Group:label").words?.height ?? NaN) + 4)
  })

  it("writes a box's title midway between the box's top and its heads", () => {
    // Pele writes this title with its middle 17.5 under the top of its box, and stands the heads 35 under it.
    const picture = draw("box Group\nparticipant A\nparticipant B\nend\nA->>B: hi")
    meets(centre(box(picture, "box:Group:label")).y, (box(picture, "box:Group").y + head(picture, "A").y) / 2)
  })

  it("draws a block's first message, words and all, under a label of several lines", () => {
    // Pele sets these twenty words on four lines beside the tab and draws the message's words under the last.
    const picture = measured(`participant A\nparticipant B\nloop ${TWELVE} aaaa bbbb cccc dddd eeee ffff gggg hhhh\nA->>B: hi\nend`)
    expect(lined(picture, "block:loop aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj kkkk llll aaaa bbbb cccc dddd eeee ffff gggg hhhh:label").length).toBeGreaterThan(2)
    expect(box(picture, "message:A>B:hi:label").y).toBeGreaterThanOrEqual(bottom(box(picture, "block:loop aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj kkkk llll aaaa bbbb cccc dddd eeee ffff gggg hhhh:label")) - 0.15)
    expect(holds(box(picture, "block:loop aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj kkkk llll aaaa bbbb cccc dddd eeee ffff gggg hhhh"), box(picture, "block:loop aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj kkkk llll aaaa bbbb cccc dddd eeee ffff gggg hhhh:label"))).toBe(true)
  })

  it("names each else's own branch in the model, where a block has two", () => {
    const read = Result.getOrThrow(decode("sequenceDiagram\nparticipant A\nparticipant B\nalt x\nA->>B: one\nelse y\nA->>B: two\nelse z\nA->>B: three\nend"))
    const picture = Sequence.type.draw(read)
    expect(reach(read, the(picture, "block:alt x:divider:y").of)).toMatchObject({ label: "y" })
    expect(reach(read, the(picture, "block:alt x:divider:z").of)).toMatchObject({ label: "z" })
    expect(reach(read, the(picture, "block:alt x:branch:z").of)).toMatchObject({ label: "z", items: [{ text: "three" }] })
  })
})
