import { describe, expect, it } from "@effect/vitest"
import { pipe, Result } from "effect"
import { type Mark, Paint, Rule, type Type } from "effect-diagram"
import { LabelsBank } from "effect-diagram/examples"
import { Mermaid } from "effect-diagram/mermaid"
import * as Types from "effect-diagram/types"
import { Flowchart } from "effect-diagram/types"
import { drawn, pictureOf } from "./flowchart-drawn.ts"
import { corpus } from "./harness.ts"
import { renderMermaid } from "./reading.ts"
import { permitAtBmeu } from "./repeats.ts"

// A step or a pin written into a picture's marks as an opacity, which the board, a figure and a still each draw:
// `Paint.lit`, by the rules `Rule.PIN` holds, or a page's own in their place. What is lit is read here with no DOM.

/** A part a pin has no tie to, or a step is ahead of. */
const FADED = 0.2
/** A part of a step behind the one being read. */
const SEEN = 0.55

/** A flowchart drawn as its type draws it, with the steps its type gives that drawing. */
type Drawn = Flowchart.Drawing & Readonly<{ steps: ReadonlyArray<Type.Step> }>

const drawnOf = (diagram: Flowchart.Model): Drawn => ({ ...drawn(diagram), steps: Flowchart.steps(diagram) })

/** What a test pins: a node by its id, a line by its place in the diagram drawn, or a kind, and the step being read. */
type Pin = Readonly<{ focus?: string | undefined; focusEdge?: number | undefined; focusKind?: string | undefined; step?: number | undefined }>

/** A legend's entry for a kind, as a type draws one beside its picture, last, so each mark of the drawing keeps its place. */
const legendOf = (kind: string): Mark.Mark => ({ id: `legend:${kind}`, role: "legend", of: ["kinds", kind], kind, press: true, shape: { type: "box", x: 0, y: 0, width: 12, height: 12 } })

/**
 * The drawing's picture lit as the board lights what a reader pressed: the mark of the node or the line pinned, or
 * a legend's entry for a kind, and a step.
 */
const lit = (drawing: Drawn, pin: Pin): Mark.Picture => {
  const picture = pictureOf(drawing)
  return Paint.lit(pin.focusKind === undefined ? picture : { ...picture, marks: [...picture.marks, legendOf(pin.focusKind)] }, {
    pin: pin.focusKind !== undefined
      ? `legend:${pin.focusKind}`
      : pin.focusEdge !== undefined
      ? picture.marks.find((mark) => mark.role === "line" && mark.of[0] === "edges" && mark.of[1] === pin.focusEdge)?.id
      : pin.focus === undefined
      ? undefined
      : `node:${pin.focus}`,
    step: pin.step,
    steps: drawing.steps
  })
}

/** Each mark's opacity, by its id: 1 where it has none. */
const opacities = (picture: Mark.Picture): Readonly<Record<string, number>> => Object.fromEntries(picture.marks.map((mark) => [mark.id, mark.opacity ?? 1]))

/** The opacity of each part's marks, by the part's id: a node's, an edge's (line, arrowheads and words) or a frame's. */
const byPart = (picture: Mark.Picture): Readonly<Record<string, ReadonlyArray<number>>> => {
  const out: Record<string, Array<number>> = {}
  for (const mark of picture.marks) {
    const part = mark.id.replace(/^(node:[^:]+|edge:[^:]+|frame:[^:]+).*$/, "$1")
    out[part] = [...new Set([...(out[part] ?? []), mark.opacity ?? 1])]
  }
  return out
}

// A line of four, the middle two in a group. The second step is about b and c, so only the line between them
// lights with it.
const walk = Flowchart.make({
  title: "A walk",
  groups: { middle: { label: "The middle" } },
  kinds: { paid: { label: "Paid" } },
  nodes: {
    a: { label: "A" },
    b: { label: "B", group: "middle", kind: "paid" },
    c: { label: "C", group: "middle" },
    d: { label: "D" }
  },
  edges: [{ from: "a", to: "b" }, { from: "b", to: "c", kind: "paid" }, { from: "c", to: "d" }],
  steps: [{ nodes: ["a"], note: "A starts it." }, { nodes: ["b", "c"], note: "B hands it to C." }, { nodes: ["d"], note: "D ends it." }]
})

/** Whether a path into the model is the prefix itself, or a path inside it. */
const startsWith = (path: Mark.Of, prefix: Mark.Of): boolean => prefix.length <= path.length && prefix.every((step, index) => path[index] === step)

describe("the levels", () => {
  it("are rules, a faded part's and a seen one's, which the board writes into each mark and card as a still does", () => {
    // Every instance: a record of no part whose `not` takes out none.
    const every = { not: [] }
    expect(Rule.PIN).toEqual([
      { select: every, when: { selection: "pin", empty: "all" }, set: {}, else: { opacity: FADED } },
      { select: every, when: "ahead", set: { opacity: FADED } },
      { select: every, when: "seen", set: { opacity: SEEN } }
    ])
  })
})

describe("a step, as its type gives it", () => {
  /** The words of each route mark a step's parts name, or the id of a leg. */
  const routeOf = (picture: Mark.Picture, parts: ReadonlyArray<Mark.Mark["of"]>): ReadonlyArray<string> =>
    picture.marks
      .filter((mark) => (mark.role === "route" || mark.role === "marker") && parts.some((part) => startsWith(mark.of, part)))
      .map((mark) => mark.words?.lines[0]?.runs[0]?.text ?? mark.id)

  it("is the parts of the model it is about, by the paths their marks carry: the nodes it names", () => {
    const steps = Types.Flowchart.type.steps?.(walk) ?? []
    expect(steps.map((parts) => parts.map(([part, index]) => `${part} ${typeof index === "number" ? walk.nodes[index]?.id : index}`))).toEqual([["nodes a"], ["nodes b", "nodes c"], ["nodes d"]])
  })

  it("and the route's mark and the leg into it that draw it, where steps in a row at one box share one mark", () => {
    // The permit's first three steps are at one box, under the mark "1–3"; its fourth and fifth are at one box too,
    // in two lanes, so each has a mark of its own.
    const steps = Types.Flowchart.type.steps?.(permitAtBmeu) ?? []
    const picture = Types.Flowchart.type.draw(permitAtBmeu)
    expect(steps.map((parts) => routeOf(picture, parts))).toEqual([["1–3"], ["1–3"], ["1–3"], ["route:1", "4"], ["route:2", "5"], ["route:3", "6"]])
  })

  it("is the steps of the drawing a caller drew, whose route can share its marks otherwise", () => {
    // Drawn along a track, the permit has no lanes, so its fourth and fifth steps share the mark "4–5".
    const along: Flowchart.Model = { ...permitAtBmeu, layout: { type: "along", track: "right", gap: 20 } }
    expect(Flowchart.steps(along).map((parts) => routeOf(pictureOf(drawn(along)), parts))).toEqual([["1–3"], ["1–3"], ["1–3"], ["route:1", "4–5"], ["route:1", "4–5"], ["route:2", "6"]])
  })

  it("is none for a type whose model has no steps", () => {
    expect(Types.Pie.type.steps).toBeUndefined()
  })
})

// ---------------------------------------------------------------------------------------------- the board's old rule

// Until the board read its marks, it lit a flowchart by its graph. These say how, for the one rule to be held to:
// each mark's level by the part of the model it draws, read from the diagram and the drawing's route alone.

/**
 * A flowchart's nodes and lines as a pin left them by the graph, for their marks alone (none for any other mark):
 * a pinned node left itself, the lines that touch it and the nodes they reach; a pinned line, itself and its two
 * ends; a kind, its nodes and lines, those lines' ends and the lines that touch its nodes. A line drawn as nothing
 * ties nothing here, as no mark of it says what it joins.
 */
const pinnedByGraph = (diagram: Flowchart.Model, pin: Pin): ((mark: Mark.Mark) => number | undefined) => {
  const edges = diagram.edges.map((edge) => (edge.line === "invisible" ? undefined : edge))
  const touching = (ids: ReadonlyArray<string>): ReadonlyArray<number> =>
    edges.flatMap((edge, index) => (edge !== undefined && (ids.includes(edge.from) || ids.includes(edge.to)) ? [index] : []))
  const ends = (indices: ReadonlyArray<number>): ReadonlyArray<string> => indices.flatMap((index) => [edges[index]?.from ?? [], edges[index]?.to ?? []].flat())
  const ofKind = diagram.nodes.flatMap((node) => (node.kind !== undefined && node.kind === pin.focusKind ? [node.id] : []))
  const kindLines = edges.flatMap((edge, index) => (edge?.kind !== undefined && edge.kind === pin.focusKind ? [index] : []))
  const [nodes, lines]: readonly [ReadonlyArray<string>, ReadonlyArray<number>] = pin.focusEdge !== undefined
    ? [ends([pin.focusEdge]), [pin.focusEdge]]
    : pin.focus !== undefined
    ? [[pin.focus, ...ends(touching([pin.focus]))], touching([pin.focus])]
    : [[...ofKind, ...ends(kindLines)], [...kindLines, ...touching(ofKind)]]
  return (mark) => {
    const [part, index] = mark.of
    if (typeof index !== "number" || (part !== "nodes" && part !== "edges")) return undefined
    return (part === "nodes" ? nodes.includes(diagram.nodes[index]?.id ?? "") : lines.includes(index)) ? 1 : FADED
  }
}

/**
 * Every mark of a flowchart's drawing as a step, counted from 0, lit it by the graph: a node of the step and a line
 * between two of them on, a node of a step before it and a line between two nodes of one step before it seen, and
 * any other node and line faded; a route's mark and the leg into it by the steps the mark is of, on while one of
 * them is read, seen once all are behind and faded before; any other mark as it is.
 */
const steppedByGraph = (drawing: Drawn, step: number): ((mark: Mark.Mark) => number) => {
  const { diagram, scene } = drawing
  const steps = (diagram.steps ?? []).map((each) => each.nodes)
  const level = (isIn: (nodes: ReadonlyArray<string>) => boolean): number => (isIn(steps[step] ?? []) ? 1 : steps.slice(0, step).some(isIn) ? SEEN : FADED)
  return (mark) => {
    const [part, index] = mark.of
    const edge = part === "edges" && typeof index === "number" ? diagram.edges[index] : undefined
    if (part === "nodes" && typeof index === "number") return level((nodes) => nodes.includes(diagram.nodes[index]?.id ?? ""))
    if (edge !== undefined) return level((nodes) => nodes.includes(edge.from) && nodes.includes(edge.to))
    const run = mark.role === "route" || mark.role === "marker" ? scene.route?.marks[Number(index)] : undefined
    return run === undefined ? 1 : step + 1 > run.last ? SEEN : step + 1 >= run.first ? 1 : FADED
  }
}

/** The marks a lit picture fades otherwise than a rule says, each with its opacity and the rule's: none where they agree. */
const against = (shown: Mark.Picture, unlit: Mark.Picture, rule: (mark: Mark.Mark) => number | undefined): ReadonlyArray<string> =>
  shown.marks.flatMap((mark, at) => {
    const level = rule(mark)
    const own = unlit.marks[at]?.opacity ?? 1
    return level === undefined || Math.abs((mark.opacity ?? 1) - level * own) < 1e-9 ? [] : [`${mark.id} at ${mark.opacity ?? 1}, not ${level * own}`]
  })

// ---------------------------------------------------------------------------------------------- the one rule

describe("a step, by what each mark draws and what each line joins", () => {
  it("leaves the step's nodes and the lines between them, shows the steps before as seen and fades the rest", () => {
    expect(byPart(lit(drawnOf(walk), { step: 1 }))).toEqual({
      "frame:middle": [1],
      "edge:a>b": [FADED],
      "edge:b>c": [1],
      "edge:c>d": [FADED],
      "node:a": [SEEN],
      "node:b": [1],
      "node:c": [1],
      "node:d": [FADED]
    })
  })

  it("shows a line between two nodes of an earlier step as seen", () => {
    expect(byPart(lit(drawnOf(walk), { step: 2 }))).toMatchObject({ "edge:b>c": [SEEN], "edge:c>d": [FADED], "node:d": [1] })
  })

  it("fades nothing at a step the diagram doesn't have, or with none", () => {
    const drawing = drawnOf(walk)
    const own = opacities(lit(drawing, {}))
    expect(Object.values(own).every((opacity) => opacity === 1)).toBe(true)
    expect(opacities(lit(drawing, { step: 3 }))).toEqual(own)
  })

  it("lights a route's mark and leg at the step being read, and keeps the ones before as seen", () => {
    // As the board shows step 4 of the BMEU's permit (test/Board.test.ts): the mark of steps 1 to 3 is behind it.
    const picture = lit(drawnOf(permitAtBmeu), { step: 3 })
    const marker = (label: string): number | undefined =>
      picture.marks.find((mark) => mark.role === "marker" && mark.words?.lines[0]?.runs[0]?.text === label)?.opacity ?? 1
    expect([marker("4"), marker("1–3"), marker("6")]).toEqual([1, SEEN, FADED])
    expect([1, 3].map((leg) => opacities(picture)[`route:${leg}`])).toEqual([1, FADED])
  })

  it("fades nothing at a step there isn't, a route's marks among them", () => {
    expect(lit(drawnOf(permitAtBmeu), { step: 6 }).marks.filter((mark) => mark.opacity !== undefined)).toEqual([])
  })

  it("lights every mark at each step as the board lit it by the graph, a route's marks and legs among them", () => {
    for (const diagram of [walk, permitAtBmeu, LabelsBank.explained]) {
      const drawing = drawnOf(diagram)
      const steps = diagram.steps ?? []
      expect(steps.length, diagram.title).toBeGreaterThan(2)
      for (const step of steps.keys()) expect(against(lit(drawing, { step }), pictureOf(drawing), steppedByGraph(drawing, step)), `${diagram.title} at ${step}`).toEqual([])
    }
  })
})

describe("a pin, by what each mark draws", () => {
  const slice = (index: number, opacity?: number): ReadonlyArray<Mark.Mark> => [
    { id: `slice:${index}`, role: "slice", of: ["slices", index], shape: { type: "box", x: index * 20, y: 0, width: 20, height: 20 }, press: true, ...(opacity === undefined ? {} : { opacity }) },
    { id: `slice:${index}:label`, role: "label", of: ["slices", index, "label"], shape: { type: "text", x: index * 20, y: 24, width: 20, height: 12 } }
  ]
  const pie: Mark.Picture = { title: "A pie", width: 60, height: 40, marks: [...slice(0), ...slice(1), ...slice(2, 0.5), { id: "title", role: "title", of: [], shape: { type: "text", x: 0, y: 0, width: 60, height: 12 } }] }

  it("leaves the pinned mark and the marks of its part, and fades every other by its own opacity", () => {
    // A mark with no part of the model, such as the title, has no tie to the pin.
    expect(opacities(Paint.lit(pie, { pin: "slice:1" }))).toEqual({
      "slice:0": FADED,
      "slice:0:label": FADED,
      "slice:1": 1,
      "slice:1:label": 1,
      "slice:2": 0.5 * FADED,
      "slice:2:label": FADED,
      title: FADED
    })
  })

  it("fades nothing when the pin names no mark", () => {
    expect(Paint.lit(pie, { pin: "slice:9" })).toEqual(pie)
  })

  it("is the page's own rules where it gives some, in the place of the pin's: here what has no tie fades to half, and the part pinned takes the accent", () => {
    const own: ReadonlyArray<Rule.Rule> = [
      pipe(Rule.make({ not: [] }, {}), Rule.when({ selection: "pin", empty: "all" }), Rule.orElse({ opacity: 0.5 })),
      Rule.when(Rule.make({ not: [] }, { fill: "accent" }), "pinned")
    ]
    const shown = Paint.lit(pie, { pin: "slice:1" }, own)
    expect(opacities(shown)).toEqual({
      "slice:0": 0.5,
      "slice:0:label": 0.5,
      "slice:1": 1,
      "slice:1:label": 1,
      "slice:2": 0.25,
      "slice:2:label": 0.5,
      title: 0.5
    })
    // The part pinned is the slice alone, its label being words at a path of their own; words alone take no fill.
    expect(shown.marks.filter((mark) => mark.fill === "accent").map((mark) => mark.id)).toEqual(["slice:1"])
    expect(pipe(pie, Paint.lit({ pin: "slice:1" }, own))).toEqual(shown)
    // No rules light nothing, neither a pin nor a step.
    expect(Paint.lit(pie, { pin: "slice:1" }, [])).toEqual(pie)
    const stepped = pictureOf(drawn(walk))
    expect(Paint.lit(stepped, { step: 1, steps: Flowchart.steps(walk) }, [])).toEqual(stepped)
  })

  it("takes a picture alone, with no model, to be one instance a mark, of the part its role names, keyed by its id, with its kind among its fields", () => {
    // Only the slices fade, not their labels, nor the title.
    const slices = [pipe(Rule.make("slice", {}), Rule.when({ selection: "pin", empty: "all" }), Rule.orElse({ opacity: 0.5 }))]
    expect(opacities(Paint.lit(pie, { pin: "slice:1" }, slices))).toEqual({
      "slice:0": 0.5,
      "slice:0:label": 1,
      "slice:1": 1,
      "slice:1:label": 1,
      "slice:2": 0.25,
      "slice:2:label": 1,
      title: 1
    })
    const keyed = [Rule.make({ slice: "slice:0", label: { kind: "note" } }, { opacity: 0.5 })]
    const noted: Mark.Picture = { ...pie, marks: pie.marks.map((mark) => (mark.id === "slice:2:label" ? { ...mark, kind: "note" } : mark)) }
    const [unlit, shown] = [opacities(noted), opacities(Paint.lit(noted, {}, keyed))]
    expect(Object.keys(shown).filter((id) => shown[id] !== unlit[id])).toEqual(["slice:0", "slice:2:label"])
  })
})

describe("a pin and a kind, by what each mark draws and what each line joins", () => {
  it("leave a pinned node, the lines that touch it and the nodes they reach, and fade the rest, a frame with no tie among them", () => {
    // The group's frame draws no part a line of b's joins, so it fades, as a figure has faded it.
    expect(byPart(lit(drawnOf(walk), { focus: "b" }))).toEqual({
      "frame:middle": [FADED],
      "edge:a>b": [1],
      "edge:b>c": [1],
      "edge:c>d": [FADED],
      "node:a": [1],
      "node:b": [1],
      "node:c": [1],
      "node:d": [FADED]
    })
  })

  it("leave a pinned line and its two ends", () => {
    expect(byPart(lit(drawnOf(walk), { focusEdge: 2 }))).toMatchObject({
      "edge:a>b": [FADED],
      "edge:b>c": [FADED],
      "edge:c>d": [1],
      "node:a": [FADED],
      "node:b": [FADED],
      "node:c": [1],
      "node:d": [1]
    })
  })

  it("leave a pinned kind's nodes and lines, and what they touch", () => {
    expect(byPart(lit(drawnOf(walk), { focusKind: "paid" }))).toMatchObject({
      "edge:a>b": [1],
      "edge:b>c": [1],
      "edge:c>d": [FADED],
      "node:a": [FADED],
      "node:b": [1],
      "node:c": [1],
      "node:d": [FADED]
    })
  })

  it("show a part seen at an earlier step as seen where the pin fades it", () => {
    // At step 2 (b and c), pinned on d: a was seen and has no tie to d, c is on and a line from d, b is on and far.
    expect(byPart(lit(drawnOf(walk), { step: 1, focus: "d" }))).toMatchObject({ "node:a": [SEEN], "node:b": [FADED], "node:c": [1], "node:d": [FADED] })
  })

  it("walk a picture through its steps, each as a step lights it, by the rules given", () => {
    const picture = pictureOf(drawn(walk))
    const steps = Flowchart.steps(walk)
    expect(Paint.walk(picture, steps)).toEqual(steps.map((_, step) => Paint.lit(picture, { step, steps })))
    expect(Paint.walk(picture, steps, [])).toEqual(steps.map(() => picture))
    expect(Paint.walk(picture, [])).toEqual([picture])
  })

  it("light every pinned node and line of Mermaid's documented flowcharts as the board lit them by the graph", () => {
    let pins = 0
    for (const [at, text] of corpus("flowchart").entries()) {
      const drawing = drawnOf(Result.getOrThrow(Mermaid.Flowchart.decode(text)))
      const picture = pictureOf(drawing)
      // The diagram as drawn, whose parts the marks are of: a line to a group runs between two of its nodes there.
      const { diagram } = drawing
      // A reader presses a line by its mark, so a line drawn as nothing is pinned by none.
      const looks: ReadonlyArray<Pin> = [
        ...diagram.nodes.map((node) => ({ focus: node.id })),
        ...diagram.edges.flatMap((edge, index) => (edge.line === "invisible" ? [] : [{ focusEdge: index }]))
      ]
      for (const look of looks) {
        pins++
        expect(against(lit(drawing, look), picture, pinnedByGraph(diagram, look)), `flowchart ${at}, ${JSON.stringify(look)}`).toEqual([])
      }
    }
    expect(pins).toBeGreaterThan(300)
  })

  it("tie nothing by a line drawn as nothing, which the graph tied: its ends fade where the other is pinned", () => {
    // Mermaid's `~~~` places B beside A with no line. The board's graph left B lit with A pinned; no mark joins them.
    const diagram = Result.getOrThrow(Mermaid.Flowchart.decode("flowchart LR\n    A ~~~ B\n"))
    const drawing = drawnOf(diagram)
    expect(pictureOf(drawing).marks.filter((mark) => mark.of[0] === "edges")).toEqual([])
    expect(byPart(lit(drawing, { focus: "A" }))).toEqual({ "node:A": [1], "node:B": [FADED] })
  })

  it("light a pinned kind's nodes and lines as the board lit them by the graph: its parts, its lines' ends and the lines that touch its nodes", () => {
    // A group of a kind is no part a reader can press, so the line that ends at its frame is no line of the kind's.
    // Diagram.make takes a line's ends from its nodes, so the line to the group is written as the model holds it.
    const framed: Flowchart.Model = {
      title: "A kind of group",
      kinds: [{ id: "paid", label: "Paid" }],
      groups: [{ id: "g", label: "G", kind: "paid" }],
      nodes: [{ id: "x", label: "X", group: "g" }, { id: "y", label: "Y" }, { id: "z", label: "Z" }],
      edges: [{ from: "y", to: "g" }, { from: "y", to: "z" }]
    }
    let kinds = 0
    for (const diagram of [walk, framed, LabelsBank.links, LabelsBank.explained]) {
      const drawing = drawnOf(diagram)
      for (const kind of diagram.kinds ?? []) {
        kinds++
        const look = { focusKind: kind.id }
        expect(against(lit(drawing, look), pictureOf(drawing), pinnedByGraph(drawing.diagram, look)), `${diagram.title}, ${kind.id}`).toEqual([])
      }
    }
    expect(kinds).toBeGreaterThan(5)
  })

  it("keep the legend's entry for a pinned part's kind lit, tied to the part as a pressed entry is to its kind's parts, and fade another kind's", () => {
    // The docs page's request: two servers, one a line from the other, and a store two lines away.
    const request = Flowchart.make({
      title: "A request",
      kinds: { server: { label: "Server", note: "Answers a request" }, store: { label: "Store" } },
      nodes: { browser: { label: "Browser" }, edge: { label: "Edge cache", kind: "server" }, app: { label: "App server", kind: "server" }, db: { label: "Database", kind: "store" } },
      edges: [{ from: "browser", to: "edge" }, { from: "edge", to: "app", kind: "server" }, { from: "app", to: "db" }]
    })
    const picture = Types.Flowchart.type.draw(request)
    /** Each legend mark's opacity, by its id, with the board's pin on a mark. */
    const legend = (pin: string): Readonly<Record<string, number>> =>
      Object.fromEntries(Paint.lit(picture, { pin }).marks.filter((mark) => mark.id.startsWith("legend:")).map((mark) => [mark.id, mark.opacity ?? 1]))
    const SERVER = { "legend:server": 1, "legend:server:swatch": 1, "legend:server:label": 1, "legend:server:note": 1 }
    const STORE_FADED = { "legend:store": FADED, "legend:store:swatch": FADED, "legend:store:label": FADED }
    // A node of a kind: its entry, its swatch, label and note stay; a kind it isn't fades, whatever its lines reach.
    expect(legend("node:edge")).toEqual({ ...SERVER, ...STORE_FADED })
    // A line of a kind keeps its kind's entry the same way.
    expect(legend("edge:edge>app")).toEqual({ ...SERVER, ...STORE_FADED })
    expect(legend("node:db")).toEqual({ "legend:server": FADED, "legend:server:swatch": FADED, "legend:server:label": FADED, "legend:server:note": FADED, "legend:store": 1, "legend:store:swatch": 1, "legend:store:label": 1 })
    // A part of no kind ties no entry.
    expect(Object.values(legend("node:browser"))).toEqual(Array.from({ length: 7 }, () => FADED))
    // The entry is tied to the pin, as a part a line away is, and not pinned with it.
    const find = (id: string): Mark.Mark => picture.marks.find((mark) => mark.id === id)!
    expect(Paint.tints(picture.marks, { pin: "node:edge" })(find("legend:server")).pinned).toBe(false)
    // The other way round, as before: the Server entry pinned leaves both servers and the line of its kind.
    const pressed = Paint.lit(picture, { pin: "legend:server" }).marks
    expect(pressed.filter((mark) => ["node:edge", "node:app", "edge:edge>app"].includes(mark.id)).map((mark) => mark.opacity ?? 1)).toEqual([1, 1, 1])
    // A legend of no kinds, a pie's, keeps its own rule: a slice's entry is its part's, and another slice's fades.
    const pets = Paint.lit(Types.Pie.type.draw(Types.Pie.make({ title: "Pets", slices: [["Dogs", 3], ["Cats", 2]] })), { pin: "slice:Dogs" }).marks
    expect(pets.filter((mark) => mark.role === "legend").map((mark) => [mark.id, mark.opacity ?? 1])).toEqual([["legend:Dogs", 1], ["legend:Cats", FADED]])
  })

  it("light another type's pin the same way: a pinned state, its transitions and the states one away", () => {
    const states = Result.getOrThrow(renderMermaid("stateDiagram-v2\n  A --> B\n  B --> C\n  C --> D\n")).picture
    expect(byPart(Paint.lit(states, { pin: "node:B" }))).toMatchObject({ "node:A": [1], "node:B": [1], "node:C": [1], "node:D": [FADED], "edge:A>B": [1], "edge:B>C": [1], "edge:C>D": [FADED] })
  })
})

describe("the tint of the part pinned and of the part under a mouse", () => {
  // A line with words and one without: a line's path and its head draw ["edges", 0], its words ["edges", 0, "label"].
  const paid = Flowchart.make({
    title: "Paid",
    nodes: { a: { label: "A" }, b: { label: "B" }, c: { label: "C" } },
    edges: [{ from: "a", to: "b", label: "pays" }, { from: "b", to: "c" }]
  })
  const picture = pictureOf(drawn(paid))
  const marks = picture.marks
  const LINE = ["edge:a>b", "edge:a>b:arrow:0", "edge:a>b:label"]
  /** The ids of the marks a tint takes. */
  const tinted = (tint: (mark: Mark.Mark) => Paint.Tint, which: keyof Paint.Tint): ReadonlyArray<string> => marks.filter((mark) => tint(mark)[which]).map((mark) => mark.id)
  /** The ids of a picture's marks a mouse over one takes. */
  const hovered = (drawing: Mark.Picture, id: string): ReadonlyArray<string> => {
    const tint = Paint.tints(drawing.marks, { hover: id })
    return drawing.marks.filter((mark) => tint(mark).hovered).map((mark) => mark.id)
  }

  it("is every mark of the pinned mark's part, so a line's path, its head and its words take it together, whichever of them is pressed", () => {
    expect(tinted(Paint.tints(marks, { pin: "edge:a>b" }), "pinned")).toEqual(LINE)
    expect(tinted(Paint.tints(marks, { pin: "edge:a>b:label" }), "pinned")).toEqual(LINE)
    expect(tinted(Paint.tints(marks, { pin: "edge:a>b:arrow:0" }), "pinned")).toEqual(LINE)
    expect(tinted(Paint.tints(marks, { pin: "edge:b>c" }), "pinned")).toEqual(["edge:b>c", "edge:b>c:arrow:0"])
  })

  it("is the part under a mouse the same way, apart from the pin's", () => {
    const tint = Paint.tints(marks, { pin: "node:c", hover: "edge:a>b:label" })
    expect(tinted(tint, "hovered")).toEqual(LINE)
    expect(tinted(tint, "pinned")).toEqual(["node:c", "node:c:label"])
  })

  it("is every mark a node's outline is drawn in, and its words, so a pinned cylinder's lid takes it with its body and its label, and not a line from it, which is a part of its own", () => {
    expect(tinted(Paint.tints(marks, { pin: "node:b" }), "pinned")).toEqual(["node:b", "node:b:label"])
    expect(tinted(Paint.tints(marks, { hover: "node:b" }), "hovered")).toEqual(["node:b", "node:b:label"])
    const stored = pictureOf(drawn(Flowchart.make({ title: "Stored", nodes: { a: { label: "A" }, db: { label: "Orders", shape: "cyl" } }, edges: [{ from: "a", to: "db" }] })))
    const outline = stored.marks.filter((mark) => mark.id.startsWith("node:db") && mark.words === undefined).map((mark) => mark.id)
    expect(outline).toEqual(["node:db", "node:db:detail:0"])
    const pinned = Paint.tints(stored.marks, { pin: "node:db" })
    expect(stored.marks.filter((mark) => pinned(mark).pinned).map((mark) => mark.id)).toEqual([...outline, "node:db:label"])
    // A still from `draw --pin node:db` draws the whole outline in the foreground, the lid with the body.
    const lit = Paint.lit(stored, { pin: "node:db" }).marks.filter((mark) => outline.includes(mark.id))
    expect(lit.map((mark) => mark.stroke)).toEqual(["fg", "fg"])
  })

  it("is a part's words with it, drawn by words alone at the part's path and a name more, so a part far from the pin shows its words with it under a mouse", () => {
    // A mind map's branch takes its words, and not the words of a branch under it, which is a part of its own. A
    // branch drawn as words alone is its line and its words.
    const plan = Types.Mindmap.type.draw(Types.Mindmap.make({ title: "Plan", root: { text: "Plan", children: [{ text: "Research", shape: "rounded", children: [{ text: "Sources" }] }] } }), { room: 600 })
    expect(hovered(plan, "node:Research")).toEqual(["edge:Research", "node:Research", "node:Research:tint", "node:Research:label"])
    expect(hovered(plan, "node:Sources:label")).toEqual(["edge:Sources", "node:Sources:label"])
    expect(hovered(plan, "node:Plan")).toEqual(["node:Plan", "node:Plan:label"])
    // A kanban's card takes its words, and not its priority's bar, which says none. A column takes its heading, and
    // not its cards. The title, inside no part, is its own.
    const urgent = Types.Kanban.type.draw(Types.Kanban.make({ title: "Urgent", columns: [{ label: "Done", cards: [{ label: "Ship", priority: "Low" }] }] }), { room: 600 })
    expect(hovered(urgent, "card:Ship")).toEqual(["card:Ship", "card:Ship:label"])
    expect(hovered(urgent, "card:Ship:label")).toEqual(["card:Ship", "card:Ship:label"])
    expect(hovered(urgent, "column:Done")).toEqual(["column:Done", "column:Done:label", "column:Done:count"])
    expect(hovered(urgent, "title")).toEqual(["title"])
    // The pin takes them the same way. The words, drawn in the foreground, keep the look they're drawn with.
    const pin = Paint.tints(urgent.marks, { pin: "card:Ship" })
    expect(urgent.marks.filter((mark) => pin(mark).pinned).map((mark) => mark.id)).toEqual(["card:Ship", "card:Ship:label"])
    const label = (picture: Mark.Picture): Mark.Mark | undefined => picture.marks.find((mark) => mark.id === "card:Ship:label")
    expect(label(Paint.lit(urgent, { pin: "card:Ship" }))).toEqual(label(urgent))
  })

  it("leaves words their own where they're no part's words: at a place in a list, at a path a mark that says no words draws too, or a name in a part no mark draws", () => {
    // A sankey's node is drawn at its link's `source`, its name and value with it, which are the node's, not the link's.
    const energy = Types.Sankey.type.draw(Types.Sankey.make({ links: [["Coal", "Power", 10], ["Power", "Homes", 6]] }), { room: 600 })
    expect(hovered(energy, "label:Coal")).toEqual(["node:Coal", "label:Coal", "value:Coal"])
    expect(hovered(energy, "link:Coal -> Power")).toEqual(["link:Coal -> Power"])
    // An axis's tick and its words are a place along it, of their own, named by its category.
    const sales = Types.XyChart.type.draw(Types.XyChart.make({ xAxis: { categories: ["Q1", "Q2"] }, series: [{ kind: "bar", values: [3, 5] }] }), { room: 600 })
    expect(hovered(sales, "label:bottom:Q2")).toEqual(["tick:bottom:Q2", "label:bottom:Q2"])
    expect(hovered(sales, "axis:bottom")).toEqual(["axis:bottom"])
    // A Wardley map's stage is words at its place in the list of stages, apart from the lines between them.
    const tea = Result.getOrThrow(renderMermaid(corpus("wardley")[0] ?? ""))
    const map = tea.type.draw(tea.model, { room: 900 })
    expect(hovered(map, "stage:Product")).toEqual(["stage:Product"])
    expect(hovered(map, "stage:Product:line")).toEqual(["stage:Custom Built:line", "stage:Product:line", "stage:Commodity:line"])
    // A quadrant chart's axis says its two ends by name, in an axis no mark draws: each is its own.
    const reach = Result.getOrThrow(renderMermaid(corpus("quadrant")[0] ?? ""))
    expect(hovered(reach.type.draw(reach.model, { room: 900 }), "x-axis:low")).toEqual(["x-axis:low"])
  })

  it("is its own for a mark of no part, and nobody's for a pin that names no mark", () => {
    const titled: Mark.Picture = { ...picture, marks: [...marks, { id: "title", role: "title", of: [], shape: { type: "text", x: 0, y: 0, width: 60, height: 12 } }] }
    const tint = Paint.tints(titled.marks, { pin: "title" })
    expect(titled.marks.filter((mark) => tint(mark).pinned).map((mark) => mark.id)).toEqual(["title"])
    expect(tinted(Paint.tints(marks, { pin: "edge:z>y" }), "pinned")).toEqual([])
  })

  it("is written into the pinned part's marks as the fade is: its line tones in the foreground and a line 2 wide, so every presenter draws it", () => {
    const pinned = Object.fromEntries(Paint.lit(picture, { pin: "edge:a>b:label" }).marks.map((mark) => [mark.id, mark]))
    expect(pinned["edge:a>b"]).toMatchObject({ stroke: "fg", strokeWidth: 2 })
    expect(pinned["edge:a>b:arrow:0"]).toMatchObject({ fill: "fg" })
    // The words' plate takes the foreground as its outline, and keeps the ground inside it.
    expect(pinned["edge:a>b:label"]).toMatchObject({ stroke: "fg", fill: "bg" })
    // The line's ends stay as they were drawn, lit and untinted, and so does the other line, faded.
    const plain = Object.fromEntries(marks.map((mark) => [mark.id, mark]))
    expect(pinned["node:a"]).toEqual(plain["node:a"])
    expect(pinned["edge:b>c"]).toEqual({ ...plain["edge:b>c"], opacity: FADED })
  })

  it("keeps a thicker line as wide as it's drawn, and a line's own colour, where it has one", () => {
    const thick = pictureOf(drawn(Flowchart.make({ title: "Thick", nodes: { a: { label: "A" }, b: { label: "B" } }, edges: [{ from: "a", to: "b", line: "thick", kind: "paid" }] })))
    const coloured: Mark.Picture = { ...thick, marks: thick.marks.map((mark) => (mark.role === "line" ? { ...mark, stroke: "accent" } : mark)) }
    expect(Paint.lit(thick, { pin: "edge:a>b" }).marks.find((mark) => mark.id === "edge:a>b")).toMatchObject({ stroke: "fg", strokeWidth: 2.5 })
    expect(Paint.lit(coloured, { pin: "edge:a>b" }).marks.find((mark) => mark.id === "edge:a>b")).toMatchObject({ stroke: "accent", strokeWidth: 2.5 })
  })

  it("keeps a part's kind's tone where it's pinned, and draws its outline at least 2 wide, as a pinned line's, so the pin has a look of its own where the foreground can't give one", () => {
    // c's kind is one `kinds` doesn't list, as a Mermaid class gives a node.
    const diagram: Flowchart.Model = {
      title: "Kinds",
      kinds: [{ id: "person", label: "Person" }],
      nodes: [{ id: "a", label: "A", kind: "person" }, { id: "b", label: "B" }, { id: "c", label: "C", kind: "hot" }],
      edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }]
    }
    const kinded = Types.Flowchart.type.draw(diagram)
    const look = (picture: Mark.Picture, pin: string, id: string): Mark.Mark | undefined => Paint.lit(picture, { pin }).marks.find((mark) => mark.id === id)
    const drawnAs = (id: string): Mark.Mark | undefined => kinded.marks.find((mark) => mark.id === id)
    expect(look(kinded, "node:a", "node:a")).toMatchObject({ stroke: "series-1", strokeWidth: 2 })
    // The kind's entry in the legend, pinned, draws its swatch so.
    expect(look(kinded, "legend:person", "legend:person:swatch")).toMatchObject({ stroke: "series-1", strokeWidth: 2 })
    // A node of no kind, and one of a kind with no tone, as a Mermaid class gives, take the foreground at the width
    // they're drawn.
    expect(look(kinded, "node:b", "node:b")).toEqual({ ...drawnAs("node:b"), stroke: "fg" })
    expect(look(kinded, "node:c", "node:c")).toEqual({ ...drawnAs("node:c"), stroke: "fg" })
    // A node's colour of its own, with no kind, stays at its width.
    const coloured: Mark.Picture = { ...kinded, marks: kinded.marks.map((mark) => (mark.id === "node:b" ? { ...mark, stroke: "accent" } : mark)) }
    expect(look(coloured, "node:b", "node:b")).toEqual({ ...drawnAs("node:b"), stroke: "accent" })
  })

  it("writes nothing of a mouse's hover, which a page's styles draw, nor of a step", () => {
    expect(Paint.lit(picture, {})).toEqual(picture)
    const stepped = Paint.lit(pictureOf(drawn(walk)), { step: 1, steps: Flowchart.steps(walk) })
    expect(stepped.marks.filter((mark) => mark.stroke === "fg" || (mark.role === "arrow" && mark.fill === "fg"))).toEqual([])
  })
})
