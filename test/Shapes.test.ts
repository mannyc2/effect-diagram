import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Mark, Paint, Picture } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { Flowchart } from "effect-diagram/types"

/**
 * Mermaid's documented shapes, each with its short name first and then the names it also answers to, as Mermaid's
 * docs list them.
 */
const DOCUMENTED: ReadonlyArray<ReadonlyArray<string>> = [
  ["rect", "proc", "process", "rectangle", "squareRect", "square"],
  ["rounded", "event", "roundedRect", "round"],
  ["stadium", "terminal", "pill"],
  ["fr-rect", "subprocess", "subproc", "framed-rectangle", "subroutine"],
  ["cyl", "db", "database", "cylinder"],
  ["datastore", "data-store"],
  ["folder", "directory"],
  ["bucket"],
  ["console"],
  ["browser"],
  ["person"],
  ["circle", "circ"],
  ["bang"],
  ["cloud"],
  ["diam", "decision", "diamond", "question"],
  ["hex", "hexagon", "prepare"],
  ["lean-r", "lean-right", "in-out", "lean_right"],
  ["lean-l", "lean-left", "out-in", "lean_left"],
  ["trap-b", "priority", "trapezoid-bottom", "trapezoid"],
  ["trap-t", "manual", "trapezoid-top", "inv-trapezoid", "inv_trapezoid"],
  ["dbl-circ", "double-circle", "doublecircle"],
  ["text"],
  ["notch-rect", "card", "notched-rectangle"],
  ["lin-rect", "lined-rectangle", "lined-process", "lin-proc", "shaded-process"],
  ["sm-circ", "start", "small-circle", "stateStart"],
  ["fr-circ", "stop", "framed-circle", "stateEnd"],
  ["fork", "join", "forkJoin"],
  ["hourglass", "collate"],
  ["brace", "comment", "brace-l"],
  ["brace-r"],
  ["braces"],
  ["bolt", "com-link", "lightning-bolt"],
  ["doc", "document"],
  ["delay", "half-rounded-rectangle"],
  ["h-cyl", "das", "horizontal-cylinder"],
  ["lin-cyl", "disk", "lined-cylinder"],
  ["curv-trap", "curved-trapezoid", "display"],
  ["div-rect", "div-proc", "divided-rectangle", "divided-process"],
  ["tri", "extract", "triangle"],
  ["win-pane", "internal-storage", "window-pane"],
  ["f-circ", "junction", "filled-circle"],
  ["notch-pent", "loop-limit", "notched-pentagon"],
  ["flip-tri", "manual-file", "flipped-triangle"],
  ["sl-rect", "manual-input", "sloped-rectangle"],
  ["docs", "documents", "st-doc", "stacked-document"],
  ["st-rect", "procs", "processes", "stacked-rectangle"],
  ["bow-rect", "stored-data", "bow-tie-rectangle"],
  ["cross-circ", "summary", "crossed-circle"],
  ["tag-doc", "tagged-document"],
  ["tag-rect", "tagged-rectangle", "tag-proc", "tagged-process"],
  ["flag", "paper-tape"],
  ["odd", "rect_left_inv_arrow"],
  ["lin-doc", "lined-document"]
]

/** The graph family's own shapes, after Mermaid's. */
const OWN: ReadonlyArray<string> = ["ellipse", "collapsedGroup", "choice", "note", "state"]

/** Every shape by its short name. */
const SHAPES: ReadonlyArray<string> = [...DOCUMENTED.map((names) => names[0] ?? "rect"), ...OWN]

const inside = (inner: Mark.Box, outer: Mark.Box): boolean =>
  inner.x >= outer.x - 0.5 && inner.y >= outer.y - 0.5 && inner.x + inner.width <= outer.x + outer.width + 0.5 && inner.y + inner.height <= outer.y + outer.height + 0.5

/** How far a box goes past another, at the side it goes furthest: 0 inside it. */
const pastBy = (inner: Mark.Box, outer: Mark.Box): number =>
  Math.max(0, outer.x - inner.x, outer.y - inner.y, inner.x + inner.width - outer.x - outer.width, inner.y + inner.height - outer.y - outer.height)

/** A point on a cubic curve, `t` of the way along it. */
const onCurve = (from: Mark.Point, c1: Mark.Point, c2: Mark.Point, to: Mark.Point, t: number): Mark.Point => {
  const u = 1 - t
  return {
    x: u * u * u * from.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * to.x,
    y: u * u * u * from.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * to.y
  }
}

/** An outline as the rings of points it closes: a box's rounded corners and an ellipse taken at many points, and each curve of a path at 32. */
const outlineRings = (shape: Mark.Shape): ReadonlyArray<ReadonlyArray<Mark.Point>> => {
  switch (shape.type) {
    case "box":
    case "text": {
      const r = Math.min(shape.type === "box" ? (shape.radius ?? 0) : 0, shape.width / 2, shape.height / 2)
      const corners = [[shape.x + shape.width - r, shape.y + r, -0.5], [shape.x + shape.width - r, shape.y + shape.height - r, 0], [shape.x + r, shape.y + shape.height - r, 0.5], [shape.x + r, shape.y + r, 1]] as const
      return [corners.flatMap(([x, y, start]) => Array.from({ length: 17 }, (_, at) => ({ x: x + r * Math.cos(Math.PI * (start + at / 32)), y: y + r * Math.sin(Math.PI * (start + at / 32)) })))]
    }
    case "ellipse":
      return [Array.from({ length: 256 }, (_, at) => ({ x: shape.cx + shape.rx * Math.cos((Math.PI * at) / 128), y: shape.cy + shape.ry * Math.sin((Math.PI * at) / 128) }))]
    case "path": {
      const rings: Array<Array<Mark.Point>> = []
      let ring: Array<Mark.Point> = []
      let at: Mark.Point = { x: 0, y: 0 }
      for (const segment of shape.segments) {
        if (segment[0] === "M") {
          if (ring.length > 2) rings.push(ring)
          at = { x: segment[1], y: segment[2] }
          ring = [at]
        } else if (segment[0] === "L") {
          at = { x: segment[1], y: segment[2] }
          ring.push(at)
        } else if (segment[0] === "C") {
          const [, x1, y1, x2, y2, x, y] = segment
          const from = at
          ring.push(...Array.from({ length: 32 }, (_, step) => onCurve(from, { x: x1, y: y1 }, { x: x2, y: y2 }, { x, y }, (step + 1) / 32)))
          at = { x, y }
        }
      }
      if (ring.length > 2) rings.push(ring)
      return rings
    }
  }
}

/** How far a point is outside an outline: 0 inside it or on it. */
const outsideBy = (shape: Mark.Shape, point: Mark.Point): number => {
  const rings = outlineRings(shape)
  const edges = rings.flatMap((ring) => ring.map((to, at) => [ring[(at + ring.length - 1) % ring.length] ?? to, to] as const))
  const crossings = edges.filter(([a, b]) => (a.y > point.y) !== (b.y > point.y) && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x).length
  if (crossings % 2 === 1) return 0
  return Math.min(...edges.map(([a, b]) => {
    const dx = b.x - a.x
    const dy = b.y - a.y
    const t = dx === 0 && dy === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy)))
    return Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy)
  }))
}

/** How far a box goes outside an outline: a corner's distance outside it, or how deep the outline reaches into the box between its corners. */
const outOf = (shape: Mark.Shape, box: Mark.Box): number => {
  const corners = [{ x: box.x, y: box.y }, { x: box.x + box.width, y: box.y }, { x: box.x, y: box.y + box.height }, { x: box.x + box.width, y: box.y + box.height }]
  const into = outlineRings(shape).flat().map((point) => Math.min(point.x - box.x, box.x + box.width - point.x, point.y - box.y, box.y + box.height - point.y))
  return Math.max(0, ...corners.map((point) => outsideBy(shape, point)), ...into)
}

/** Each line of a mark's words as the box it's drawn in, as `Paint.wordsAt` places it: the line's width across, a line's height down. */
const linesOf = (mark: Mark.Mark): ReadonlyArray<Mark.Box> => {
  const words = mark.words
  if (words === undefined) return []
  const { x, top } = Paint.wordsAt(words, Mark.shapeBox(mark.shape))
  return words.lines.map((line, at) => ({
    x: words.align === "start" ? x : words.align === "end" ? x - line.width : x - line.width / 2,
    y: top + at * words.lineHeight,
    width: line.width,
    height: words.lineHeight
  }))
}

/** Labels of one to three lines, of short words and of long ones, and two the layout wraps: one of words, one of letters that fill each line. */
const LABELS = [
  "a",
  "Pays fees",
  "Reconciliation",
  "a\nb",
  "Reconciliation\nauthorization",
  "a\nb\nc",
  "Pays\nthe\nfees",
  "a\nReconciliation\nb",
  "Reconciliation\nauthorization\ncounterfeiting",
  "Counterrevolutionaries\nCounterrevolutionaries\nCounterrevolutionaries",
  "Pays the fees to the bank every month and more",
  "a b c d e f g h i j k l m n o p q r s t u v w x y z"
]

/** The shapes that hold no words: those drawn at one size, and the fork's bar. */
const WORDLESS: ReadonlyArray<string> = ["sm-circ", "fr-circ", "fork", "hourglass", "bolt", "f-circ", "cross-circ", "choice"]

/** The points a path runs through, ring by ring, each curve in 32 straight pieces. */
const ringsOf = (segments: ReadonlyArray<Mark.Segment>): ReadonlyArray<ReadonlyArray<Mark.Point>> => {
  const rings: Array<Array<Mark.Point>> = []
  let at: Mark.Point = { x: 0, y: 0 }
  for (const segment of segments) {
    if (segment[0] === "M" || segment[0] === "L") {
      at = { x: segment[1], y: segment[2] }
      if (segment[0] === "M") rings.push([at])
      else rings.at(-1)?.push(at)
    } else if (segment[0] === "C") {
      const from = at
      for (let piece = 1; piece <= 32; piece++) {
        const t = piece / 32
        const u = 1 - t
        rings.at(-1)?.push({
          x: u * u * u * from.x + 3 * u * u * t * segment[1] + 3 * u * t * t * segment[3] + t * t * t * segment[5],
          y: u * u * u * from.y + 3 * u * u * t * segment[2] + 3 * u * t * t * segment[4] + t * t * t * segment[6]
        })
      }
      at = { x: segment[5], y: segment[6] }
    }
  }
  return rings
}

/** Whether a point is inside a ring, by how many of its sides a ray from it crosses. */
const inRing = (point: Mark.Point, ring: ReadonlyArray<Mark.Point>): boolean => {
  let within = false
  ring.forEach((a, index) => {
    const b = ring[(index + ring.length - 1) % ring.length] ?? a
    if (a.y > point.y !== b.y > point.y && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) within = !within
  })
  return within
}

/** How far a point is from the nearest side of a path's outline. */
const awayFrom = (point: Mark.Point, segments: ReadonlyArray<Mark.Segment>): number =>
  Math.min(
    ...ringsOf(segments).flatMap((ring) =>
      ring.map((a, index) => {
        const b = ring[(index + 1) % ring.length] ?? a
        const length = (b.x - a.x) ** 2 + (b.y - a.y) ** 2
        const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / length))
        return Math.hypot(point.x - (a.x + t * (b.x - a.x)), point.y - (a.y + t * (b.y - a.y)))
      })
    )
  )

/**
 * Whether a point is inside the outline a shape draws, or on it to half a pixel: a box's round corners and a path's
 * curves as drawn.
 */
const isWithin = (point: Mark.Point, shape: Mark.Shape): boolean => {
  switch (shape.type) {
    case "ellipse":
      return (Math.hypot((point.x - shape.cx) / shape.rx, (point.y - shape.cy) / shape.ry) - 1) * Math.min(shape.rx, shape.ry) <= 0.5
    case "path":
      return ringsOf(shape.segments).filter((ring) => inRing(point, ring)).length % 2 === 1 || awayFrom(point, shape.segments) <= 0.5
    default: {
      const radius = shape.type === "box" ? (shape.radius ?? 0) : 0
      const corner = { x: Math.min(Math.max(point.x, shape.x + radius), shape.x + shape.width - radius), y: Math.min(Math.max(point.y, shape.y + radius), shape.y + shape.height - radius) }
      return inside({ ...point, width: 0, height: 0 }, shape) && Math.hypot(point.x - corner.x, point.y - corner.y) <= radius + 0.5
    }
  }
}

const decode = Mermaid.Flowchart.decode

const read = (text: string): Flowchart.Model => Result.getOrThrow(decode(text))

/** A node in the shape named in Mermaid's `@{ shape }`, read. */
const taken = (name: string) => decode(`flowchart LR\n  a@{ shape: ${name} }`)

/** Shape aliases that are bracket/internal-only or unknown and not valid in Mermaid's `@{ shape }` syntax. */
const NOT_IN_SHAPE_PROP: ReadonlySet<string> = new Set([
  "squareRect", "square", "roundedRect", "round", "lean_right", "lean_left", "inv_trapezoid", "stateStart", "stateEnd", "forkJoin", "rect_left_inv_arrow", "ellipse", "collapsedGroup", "blob"
])

/** Whether Mermaid's `@{ shape }` syntax accepts the shape alias. */
const takesIt = (name: string): boolean => !NOT_IN_SHAPE_PROP.has(name)

/** The short name of the shape a flowchart's one node is kept in: the plain box's is rect, which a node keeps as none. */
const keptIn = (chart: Flowchart.Model): string => chart.nodes[0]?.shape ?? "rect"

/** The shape a node given in the shape named is written in as Mermaid's text, and read back in. */
const written = (name: string): string => {
  const encode = Mermaid.Flowchart.encode
  if (encode === undefined) throw new Error("The flowchart's grammar writes no text")
  return keptIn(read(Result.getOrThrow(encode({ title: "Shapes", nodes: [{ id: "a", label: "a", shape: name }], edges: [] }))))
}

/** The marks a node in the shape named is drawn in, alone. */
const drawnIn = (shape: string | undefined): ReadonlyArray<Mark.Mark> =>
  Flowchart.type.draw({ title: "One", nodes: [{ id: "a", label: "a", ...(shape === undefined ? {} : { shape }) }], edges: [] }).marks

/**
 * A node in each shape, drawn around the words "Pays fees", which lay out 64.8 by 18.2 and take 101 by 43 in a
 * plain box with Mermaid's room around them: the node's box, its marks, its outline and its words.
 */
const nodes = SHAPES.map((shape) => {
  const chart: Flowchart.Model = { title: "One", nodes: [{ id: "a", label: "Pays fees", shape }], edges: [] }
  const box = Result.getOrThrow(Flowchart.drawing(chart)).scene.nodes[0]?.box ?? { x: 0, y: 0, width: 0, height: 0 }
  const marks = Flowchart.type.draw(chart).marks.filter((mark) => mark.id === "node:a" || mark.id.startsWith("node:a:"))
  return { shape, box, marks, outline: marks.find((mark) => mark.id === "node:a"), words: marks.find((mark) => mark.role === "node-label") }
})

describe("the shapes", () => {
  it("stretches a cloud down at most twice its drawing's height for its width, as tall as it is wide, so a label of more lines takes a wider cloud, not a taller one", () => {
    // A cloud's height for its width as its drawing has it, 66 for 132.
    const drawn = 66 / 132
    const stretchOf = (label: string): number => {
      const box = Result.getOrThrow(Flowchart.drawing({ title: "One", nodes: [{ id: "n", label, shape: "cloud" }], edges: [] })).scene.nodes[0]?.box ?? { width: 1, height: 0 }
      return box.height / box.width / drawn
    }
    const labels = [...LABELS, "a\nb\nc\nd\ne"]
    expect(labels.filter((label) => stretchOf(label) > 2 + 1e-9)).toEqual([])
    // One letter a line is the narrowest a label is: three lines of it make a cloud as tall as it is wide.
    expect(stretchOf("a\nb\nc")).toBeCloseTo(2, 6)
    // A label that needs no more keeps its box: one line of two words, as wide as the drawing's cloud for it.
    expect(stretchOf("Pays fees")).toBeLessThan(1.1)
  })

  it("has all 53 of Mermaid's documented shapes, each under its short name and every alias", () => {
    expect(new Set(DOCUMENTED.map((names) => names[0])).size).toBe(53)
    DOCUMENTED.forEach((names) =>
      names.forEach((name) => {
        // A node given in any of a shape's names is written in its short name and read back in it, and Mermaid's
        // own names for the shape read as it in `@{ shape }`.
        expect([name, written(name)]).toEqual([name, names[0]])
        if (takesIt(name)) expect([name, keptIn(Result.getOrThrow(taken(name)))]).toEqual([name, names[0]])
      })
    )
    expect([written("decision"), keptIn(read("flowchart LR\n  a@{ shape: lightning-bolt }"))]).toEqual(["diam", "bolt"])
    // A name that is no shape's isn't read, and a node given in one is drawn in the plain box.
    expect(Result.isFailure(taken("blob"))).toBe(true)
    expect(drawnIn("blob")).toEqual(drawnIn(undefined))
  })

  it("takes in @{ shape } only the names Mermaid does: lower case, no underscore", () => {
    expect(["lean-right", "lean_right", "squareRect", "ellipse", "choice"].map((name) => Result.isSuccess(taken(name)))).toEqual([true, false, false, false, true])
    const names = [...DOCUMENTED.flat(), ...OWN, "blob"]
    const ours = names.map((name) => [name, Result.isSuccess(taken(name))] as const)
    expect(ours).toEqual(names.map((name) => [name, takesIt(name)]))
    expect(ours.filter(([name, read]) => read && (name !== name.toLowerCase() || name.includes("_")))).toEqual([])
  })

  it("draws every shape inside its box, with its words' box inside it too", () => {
    nodes.forEach(({ shape, box, marks }) => {
      expect([shape, marks.length > 0]).toEqual([shape, true])
      // Its outline, the sheets behind it, the parts over it and the box its words take.
      marks.forEach((mark) => {
        const drawn = Mark.shapeBox(mark.shape)
        expect([mark.id, shape, Number.isFinite(drawn.x + drawn.y + drawn.width + drawn.height)]).toEqual([mark.id, shape, true])
        expect([mark.id, shape, inside(drawn, box)]).toEqual([mark.id, shape, true])
      })
    })
  })

  it("holds its marks inside the box a node of it takes, and its words inside its own outline, for labels of one to three lines, of short words and of long ones", () => {
    const wrong: Array<string> = []
    const unworded = new Set<string>()
    for (const shape of SHAPES) {
      for (const label of LABELS) {
        // One node of the shape, drawn by the flowchart in the box its flow gives it: the room its words take, grown by its shape.
        const chart: Flowchart.Model = { title: "One", nodes: [{ id: "n", label, shape }], edges: [] }
        const box = Result.getOrThrow(Flowchart.drawing(chart)).scene.nodes[0]?.box ?? { x: 0, y: 0, width: 0, height: 0 }
        const marks = Flowchart.type.draw(chart).marks.filter((mark) => mark.id === "node:n" || mark.id.startsWith("node:n:"))
        // The outline drawn: the node's own mark, or, where a shape is smaller than a press, the mark drawn over its bare box.
        const outline = (marks.find((mark) => mark.id === "node:n:shape") ?? marks.find((mark) => mark.id === "node:n"))?.shape ?? { type: "box", ...box }
        const said = `${shape} ${JSON.stringify(label)}`
        if (marks.every((mark) => linesOf(mark).length === 0)) unworded.add(shape)
        for (const mark of marks) {
          const past = pastBy(Mark.bounds(mark), box)
          if (past > 0.5) wrong.push(`${said}: ${mark.id} goes ${past.toFixed(1)} px past the node's box`)
          // The box a board's page sets the words in, and each line as the drawing draws it.
          const room = mark.words === undefined ? 0 : outOf(outline, Mark.shapeBox(mark.shape))
          if (room > 0.5) wrong.push(`${said}: ${mark.id}'s box goes ${room.toFixed(1)} px outside the outline`)
          const out = Math.max(0, ...linesOf(mark).map((line) => outOf(outline, line)))
          if (out > 0.5) wrong.push(`${said}: ${mark.id}'s words go ${out.toFixed(1)} px outside the outline`)
        }
      }
    }
    expect(wrong).toEqual([])
    // A shape that holds words draws some for every label, and only the shapes drawn at one size draw none.
    expect([...unworded].sort()).toEqual([...WORDLESS].sort())
  })

  it("grows a box so its words fit inside the outline, and keeps one that holds none at least a press's size", () => {
    const plain = nodes[0]?.words?.words
    expect([plain?.lines.length, Mark.r(plain?.width ?? 0)]).toEqual([1, 64.8])
    nodes.forEach(({ shape, box, outline, words }) => {
      if (words?.words === undefined) {
        expect([shape, Picture.fits(box)]).toEqual([shape, true])
        return
      }
      // The words are laid across as in the plain box, set in the middle of the box their mark takes, and the
      // outline holds them.
      expect([shape, words.words.lines.length, Mark.r(words.words.width)]).toEqual([shape, plain?.lines.length, Mark.r(plain?.width ?? 0)])
      const room = Mark.shapeBox(words.shape)
      const left = room.x + (room.width - words.words.width) / 2
      const corners = [[left, room.y], [left + words.words.width, room.y], [left, room.y + words.words.height], [left + words.words.width, room.y + words.words.height]]
      expect([shape, corners.every(([x = 0, y = 0]) => outline !== undefined && isWithin({ x, y }, outline.shape))]).toEqual([shape, true])
    })
  })

  it("puts a line's end on a diamond's outline, not its box", () => {
    const chart = read("flowchart TD\n  a --> d{Pays?}\n  b --> d\n  c --> d\n  e --> f[Paid]\n  g --> h@{ shape: sm-circ }")
    const marks = Picture.byId(Flowchart.type.draw(chart))
    const boxes = new Map(Result.getOrThrow(Flowchart.drawing(chart)).scene.nodes.map((node) => [node.id, node.box]))
    // A line ends at its arrowhead's tip, the first point the head is drawn from.
    const tip = (from: string, to: string): Mark.Point => {
      const head = marks.get(`edge:${from}>${to}:arrow:0`)?.shape
      const start = head?.type === "path" ? head.segments[0] : undefined
      return start?.[0] === "M" ? { x: start[1], y: start[2] } : { x: Number.NaN, y: Number.NaN }
    }
    const diamond = marks.get("node:d")?.shape
    const box = boxes.get("d") ?? { x: 0, y: 0, width: 0, height: 0 }
    const tips = ["a", "b", "c"].map((from) => tip(from, "d"))
    expect(diamond?.type).toBe("path")
    tips.forEach((at) => expect(diamond?.type === "path" ? awayFrom(at, diamond.segments) : Infinity).toBeLessThan(0.01))
    // At its top's middle the diamond's corner touches its box; off it, a line ends inside the box, on the outline.
    const middle = box.x + box.width / 2
    expect(tips.filter((at) => Math.abs(at.x - middle) < 0.01).map((at) => Mark.r(at.y - box.y))).toEqual([0])
    expect(tips.filter((at) => Math.abs(at.x - middle) >= 0.01).every((at) => at.y - box.y > 1)).toBe(true)
    expect(tips.filter((at) => Math.abs(at.x - middle) >= 0.01)).toHaveLength(2)
    // The plain box's outline is its box; a start's dot is 14 across in the middle of a press's 24.
    const paid = boxes.get("f")
    expect(paid === undefined ? Infinity : Math.abs(tip("e", "f").y - paid.y)).toBeLessThan(0.01)
    const dot = marks.get("node:h:shape")?.shape
    const start = tip("g", "h")
    expect(dot?.type === "ellipse" ? Math.abs(Math.hypot((start.x - dot.cx) / dot.rx, (start.y - dot.cy) / dot.ry) - 1) : Infinity).toBeLessThan(0.01)
    expect(start.y - (boxes.get("h")?.y ?? 0)).toBeCloseTo(5)
  })

  it("draws a diagram of every shape with nothing for the picture's checks to report", () => {
    const picture = Flowchart.type.draw({
      title: "Every shape",
      nodes: SHAPES.map((name, index) => ({ id: `n${index}`, label: name, shape: name })),
      edges: SHAPES.slice(1).map((_, index) => ({ from: `n${index}`, to: `n${index + 1}` })),
      layout: { type: "flow", direction: "down", wrap: 1600 }
    })
    expect(picture.marks.length).toBeGreaterThan(SHAPES.length * 2)
    expect(Picture.problems(picture).map((problem) => `${problem.code}: ${problem.what}`)).toEqual([])
  })
})

describe("rows", () => {
  it("draws a class's compartments under lines, and an entity's cells in columns", () => {
    const picture = Flowchart.type.draw({
      title: "Rows",
      nodes: [
        { id: "Animal", label: "Animal", rows: [[{ cells: ["+int age"] }, { cells: ["+String gender"] }], [{ cells: ["+isMammal()"] }, { cells: ["+mate()"] }]] },
        { id: "CUSTOMER", label: "CUSTOMER", rows: [[{ cells: ["string", "name", "PK"] }, { cells: ["string", "custNumber"] }]] }
      ],
      edges: [{ from: "Animal", to: "CUSTOMER" }]
    })
    const rules = picture.marks.filter((mark) => mark.id.startsWith("node:Animal:rule"))
    expect(rules).toHaveLength(2)
    const cells = picture.marks.filter((mark) => mark.role === "node-row" && mark.id.startsWith("node:CUSTOMER"))
    expect(cells.map((mark) => Mark.r(Mark.shapeBox(mark.shape).x))).toEqual([
      Mark.r(Mark.shapeBox(cells[0]!.shape).x),
      Mark.r(Mark.shapeBox(cells[1]!.shape).x),
      Mark.r(Mark.shapeBox(cells[2]!.shape).x),
      Mark.r(Mark.shapeBox(cells[0]!.shape).x),
      Mark.r(Mark.shapeBox(cells[1]!.shape).x)
    ])
    const node = Picture.find(picture, "node:Animal")
    const last = picture.marks.filter((mark) => mark.id.startsWith("node:Animal:row")).at(-1)
    expect(node !== undefined && last !== undefined && inside(Mark.shapeBox(last.shape), Mark.bounds(node))).toBe(true)
    expect(Picture.problems(picture).filter((problem) => problem.severity === "error")).toEqual([])
  })
})
