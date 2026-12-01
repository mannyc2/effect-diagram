import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Mark, Paint, Picture, Problem, Type } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { TestPicture } from "effect-diagram/testing"
import { Flowchart, Swimlane } from "effect-diagram/types"
import { drawnWords, lettersOf } from "../labelled.ts"
import { corpus, encoded, refused } from "../harness.ts"

/** How far a group's frame reaches past what it holds. */
const FRAME_PADDING = 16

const reader = Mermaid.Swimlane

/** The lane the reader puts a node in that no subgraph holds. */
const LOOSE = Result.getOrThrow(reader.decode("swimlane-beta LR\n  subgraph held\n    a\n  end\n  b")).nodes.find((node) => node.id === "b")?.lane

/**
 * The swimlane as the contract's `draw` answers it, by what it answers with: checked and drawn in the room given by
 * `Type.checked`, with no picture where it finds an error, then lit at the step, counted from 1, and with the pin
 * by `Paint.lit`.
 */
const answered = (model: Flowchart.Model, at: Readonly<{ room?: number; step?: number; pin?: string }>): Readonly<{ problems: ReadonlyArray<Problem.Problem>; picture?: Mark.Picture | undefined }> => {
  const found = Type.checked(Swimlane.type, model, at.room === undefined ? {} : { room: at.room })
  if (found.picture === undefined || Problem.errors(found.problems).length > 0) return { problems: found.problems }
  if (at.step === undefined && at.pin === undefined) return found
  const steps = Swimlane.type.steps?.(model) ?? []
  return { problems: found.problems, picture: Paint.lit(found.picture, { pin: at.pin, step: at.step === undefined ? undefined : at.step - 1, steps }) }
}

/** The letters and digits of a model's label, as its drawing draws them. */
const letters = (label: string): string => lettersOf(drawnWords(label))

const ours = (diagram: Flowchart.Model) => ({
  direction: diagram.layout?.type === "flow" ? diagram.layout.direction : undefined,
  lanes: (diagram.lanes ?? []).filter((lane) => lane.id !== LOOSE).map((lane) => [lane.id, letters(lane.label ?? "")]),
  nodes: diagram.nodes.map((node) => [node.id, letters(node.label), node.lane === LOOSE ? "" : node.lane ?? "", node.group ?? ""]),
  edges: diagram.edges.map((edge) => [edge.from, edge.to, letters(edge.label ?? "")])
})

describe("swimlane", () => {
  it("reads and draws every documented example with nothing for the scene's or the picture's checks to report", () => {
    const reported: Array<string> = []
    corpus("swimlane").forEach((text, index) => {
      const read = reader.decode(text)
      if (Result.isFailure(read)) return
      const drawn = Flowchart.drawing(read.success)
      if (Result.isFailure(drawn)) {
        reported.push(`${index}: ${drawn.failure.message}`)
        return
      }
      const picture = Swimlane.type.draw(read.success)
      // The flowchart's check runs the scene's on its drawing after the model's own rules, which say what the diagram
      // asks for, not what its drawing does: what it finds beyond them is the drawing's.
      const ruled = new Set(Flowchart.rule(read.success).map((problem) => `${problem.code} ${problem.path}`))
      const scene = Flowchart.check(read.success).filter((problem) => !ruled.has(`${problem.code} ${problem.path}`))
      ;[...scene, ...Picture.problems(picture)].forEach((problem) => reported.push(`${index}: ${problem.code}: ${problem.what}`))
    })
    expect(reported).toEqual([])
  })

  it("writes each corpus model back as Mermaid that reads as the same model", () => {
    corpus("swimlane").forEach((text, index) => {
      const read = reader.decode(text)
      if (Result.isFailure(read)) return
      const written = encoded(reader, read.success)
      const again = reader.decode(written)
      expect(Result.isSuccess(again), `example ${index} written as\n${written}`).toBe(true)
      if (Result.isSuccess(again)) expect(ours(again.success), `example ${index} written as\n${written}`).toEqual(ours(read.success))
    })
  })

  it("keeps each group in the lane subgraph it's written in, through a write: one with nothing in it in its own lane, and one that holds only groups in theirs", () => {
    const text = "swimlane-beta LR\n  subgraph L\n    subgraph e[Empty]\n    end\n    subgraph f\n      subgraph g\n        n\n      end\n    end\n  end\n  subgraph M\n    m\n  end\n  n --> m\n"
    const parts = (diagram: Flowchart.Model) => ({
      lanes: (diagram.lanes ?? []).map((lane) => lane.id),
      groups: (diagram.groups ?? []).map(({ id, group, lane }) => [id, group ?? "", lane ?? ""]),
      nodes: diagram.nodes.map(({ id, lane, group }) => [id, lane ?? "", group ?? ""])
    })
    const read = Result.getOrThrow(reader.decode(text))
    // The empty subgraph is a group of the lane L, and no lane of its own; f and g are L's by what g holds.
    expect(parts(read)).toEqual({ lanes: ["L", "M"], groups: [["e", "", "L"], ["f", "", ""], ["g", "f", ""]], nodes: [["n", "L", "g"], ["m", "M", ""]] })
    const written = encoded(reader, read)
    expect(parts(Result.getOrThrow(reader.decode(written))), written).toEqual(parts(read))
  })

  it("gives no text for a lane or a group Mermaid can't name, and points at it in the swimlane, not in the flowchart it writes", () => {
    const model = Result.getOrThrow(reader.decode("swimlane-beta LR\n  subgraph one\n    a --> b\n  end\n  subgraph two\n    subgraph inner\n      c\n    end\n  end\n"))
    const unnamed = "Mermaid can't name \"1accTitle\": its grammar doesn't read that as one name"
    expect(refused(reader.encode?.({ ...model, lanes: [{ id: "one" }, { id: "1accTitle" }] }))).toEqual([["not-written", "lanes[1].id", unnamed]])
    const inner = { ...model, groups: [{ id: "1accTitle" }], nodes: model.nodes.map((node) => (node.id === "c" ? { ...node, group: "1accTitle" } : node)) }
    expect(refused(reader.encode?.(inner))).toEqual([["not-written", "groups[0].id", unnamed]])
  })

  it("won't read another type's text, and names the line it can't read", () => {
    expect(Result.isFailure(reader.decode("pie\n  \"a\": 1"))).toBe(true)
    const read = reader.decode("swimlane-beta LR\n  subgraph A\n    x[ok\n  end\n")
    if (Result.isFailure(read)) expect(read.failure.problems[0]?.at?.line).toBeGreaterThan(0)
  })

  const model = Swimlane.make({
    title: "Order",
    lanes: { customer: { label: "Customer" }, shop: { label: "Shop" } },
    nodes: { a: { label: "Order", lane: "customer" }, b: { label: "Pack", lane: "shop" } },
    edges: [{ from: "a", to: "b" }]
  } as never)

  it("has no problems for a sound model", () => {
    expect(Swimlane.check(model)).toEqual([])
  })

  it("says a node that sits in no lane, and a diagram with no lanes", () => {
    const loose: Flowchart.Model = { ...model, nodes: [...model.nodes, { id: "c", label: "Loose" }] }
    expect(Swimlane.check(loose).map((problem) => problem.code)).toContain("no-lane")
    const none: Flowchart.Model = { ...model, lanes: [] }
    expect(Swimlane.check(none).map((problem) => problem.code)).toContain("no-lanes")
  })

  it("draws a band for each lane, and says the diagram in its type's Markdown, the one source of its picture's words, drawn wide and stacked in a phone's room", () => {
    const picture = Swimlane.type.draw(model)
    expect(Picture.problems(picture)).toEqual([])
    const phone = Swimlane.type.draw(model, { room: 120 })
    expect(phone.width).toBeLessThan(picture.width)
    const said = Swimlane.type.describe(model)
    expect(said.split("\n").slice(0, 5)).toEqual(["# Order", "", "2 nodes and 1 edge.", "", "Nodes:"])
    expect([picture.description, phone.description]).toEqual([said, said])
    expect(Swimlane.type.title(model)).toBe("Order")
  })

  it("names in each mark the part of the model it draws, where a collapsed group took a node and a line out of the drawing", () => {
    const folded = Swimlane.make({
      title: "Fold",
      lanes: { customer: { label: "Customer" }, shop: { label: "Shop" } },
      groups: { fold: { label: "Packing", collapsed: true } },
      nodes: { a: { label: "Order", lane: "customer" }, b: { label: "Pack", lane: "shop", group: "fold" }, d: { label: "Wrap", lane: "shop", group: "fold" }, c: { label: "Ship", lane: "shop" } },
      edges: [{ from: "b", to: "d" }, { from: "a", to: "b" }, { from: "b", to: "c" }]
    } as never)
    expect(Swimlane.check(folded)).toEqual([])
    const of = new Map(Swimlane.type.draw(folded).marks.map((mark) => [mark.id, mark.of]))
    expect([of.get("node:c"), of.get("node:fold:label"), of.get("edge:fold>c")]).toEqual([["nodes", 3], ["groups", 0, "label"], ["edges", 2]])
  })
})

describe("a swimlane in a narrow room", () => {
  const model = Swimlane.make({
    title: "Ship",
    layout: { type: "flow", direction: "down" },
    lanes: { shipper: { label: "The shipper" }, ship: { label: "USPS Ship" }, equipment: { label: "Mail processing equipment" } },
    nodes: {
      manifest: { label: "Sends its manifest", note: "each package’s postage and payment method", lane: "shipper" },
      charged: { label: "Charges the postage", lane: "ship" },
      scanned: { label: "Scans each package", lane: "equipment" },
      compared: { label: "Compares what was captured with the manifest", lane: "ship" },
      warning: { label: "An unmanifested warning", lane: "ship" },
      error: { label: "An unmanifested error", lane: "ship" }
    },
    edges: [
      { from: "manifest", to: "charged" },
      { from: "charged", to: "scanned" },
      { from: "scanned", to: "compared", label: "in a manifest" },
      { from: "scanned", to: "warning", label: "in none" },
      { from: "warning", to: "error" }
    ],
    steps: [
      { nodes: ["manifest"], note: "The shipper sends its manifest." },
      { nodes: ["charged"], note: "USPS Ship charges the postage." },
      { nodes: ["scanned"], note: "Equipment scans the package." }
    ]
  })
  const textOf = (mark: { words?: { lines: ReadonlyArray<{ runs: ReadonlyArray<{ text: string }> }> } | undefined } | undefined): string | undefined =>
    mark?.words?.lines.map((line) => line.runs.map((run) => run.text).join("")).join(" ")

  it("stacks its steps in one column, each run of a lane framed under the lane's name, a line between runs an arrow", () => {
    const wide = Swimlane.type.draw(model)
    const phone = Swimlane.type.draw(model, { room: 326 })
    expect(wide.width).toBeGreaterThan(326)
    expect(phone.width).toBeLessThanOrEqual(326)
    expect(Picture.problems(phone)).toEqual([])
    expect(phone.marks.filter((mark) => mark.role === "frame-label").map(textOf)).toEqual(["The shipper", "USPS Ship", "Mail processing equipment", "USPS Ship"])
    expect(phone.marks.filter((mark) => mark.role === "node-label").map(textOf)).toEqual(Object.values(model.nodes).map((node) => node.label))
    // From one lane's run to the next, an arrow; the other way out of a fork, said under the step it leaves.
    expect(phone.marks.find((mark) => mark.id === "edge:manifest>charged")?.shape.type).toBe("path")
    expect(phone.marks.find((mark) => mark.id === "edge:scanned>compared")?.shape.type).toBe("path")
    expect(textOf(phone.marks.find((mark) => mark.id === "edge:scanned>warning"))).toBe("An unmanifested warning, in none")
    expect(Swimlane.type.draw(model, { room: 4000 })).toEqual(wide)
  })

  it("names each line by its label's words, and by its ends' words where its label has none, as a label of an icon alone has none, as the wide drawing does", () => {
    const lined = Swimlane.make({
      title: "Names",
      layout: { type: "flow", direction: "down" },
      lanes: { one: { label: "One" }, two: { label: "Two" } },
      nodes: { a: { label: "Paid", lane: "one" }, b: { label: "Points", lane: "two" }, c: { label: "Caught", lane: "two" }, d: { label: "Kept", lane: "one" }, e: { label: "Sent", lane: "one" }, f: { label: "Filed", lane: "two" } },
      edges: [{ from: "a", to: "b" }, { from: "b", to: "c", label: "**matched**" }, { from: "c", to: "d", label: "" }, { from: "d", to: "e", label: "   " }, { from: "e", to: "f", label: "fa:fa-box" }]
    })
    const namesIn = (picture: Mark.Picture): Record<string, string | undefined> => Object.fromEntries(picture.marks.filter((mark) => mark.role === "line").map((mark) => [mark.id, mark.name]))
    const phone = namesIn(Swimlane.stacked(lined, { room: 326 }))
    expect(phone).toEqual({ "edge:a>b": "from Paid to Points", "edge:b>c": "matched", "edge:c>d": "from Caught to Kept", "edge:d>e": "from Kept to Sent", "edge:e>f": "from Sent to Filed" })
    expect(namesIn(Swimlane.type.draw(lined))).toEqual(phone)
  })

  it("leaves an icon the page gives no drawing for out of every card's, frame's and line's words, so a line whose label is that icon alone is said by its end alone", () => {
    const iconed = Swimlane.make({
      title: "Icons",
      layout: { type: "flow", direction: "down" },
      lanes: { one: { label: "One" }, two: { label: "Two" } },
      groups: { g: { label: "fa:fa-box" } },
      nodes: { a: { label: "Paid", lane: "one" }, b: { label: "fa:fa-user Points", lane: "two" }, c: { label: "Caught", lane: "two", group: "g" }, d: { label: "Kept", lane: "one" } },
      edges: [{ from: "a", to: "b", label: "fa:fa-box" }, { from: "a", to: "c", label: "fa:fa-box" }, { from: "a", to: "d", label: "fa:fa-box ships" }, { from: "b", to: "c" }, { from: "c", to: "d" }]
    })
    const phone = Swimlane.stacked(iconed, { room: 326 })
    const named = (picture: Mark.Picture): ReadonlyArray<string> => picture.marks.flatMap((mark) => (mark.words === undefined ? [] : [textOf(mark) ?? ""])).filter((text) => text.includes("fa:"))
    expect([named(phone), named(Swimlane.type.draw(iconed))]).toEqual([[], []])
    // Under Paid, the line to Caught is said by Caught's words alone, and the line to Kept by Kept's and the words after the icon.
    expect([textOf(phone.marks.find((mark) => mark.id === "edge:a>c")), textOf(phone.marks.find((mark) => mark.id === "edge:a>d"))]).toEqual(["Caught", "Kept, ships"])
    // The arrow down to Points has no words beside it, and the group's frame no name over it.
    expect(phone.marks.find((mark) => mark.id === "edge:a>b")?.shape.type).toBe("path")
    expect(phone.marks.filter((mark) => mark.id === "edge:a>b:label" || mark.id === "frame:g:label")).toEqual([])
    expect(textOf(phone.marks.find((mark) => mark.id === "node:b:label"))).toBe("Points")
  })

  it("names a line to a group by the group at any room, and has it join the group, so a pin on it, or on a line between the same nodes, lights the same parts when the room changes", () => {
    const grouped = Swimlane.make({
      title: "Packing",
      layout: { type: "flow", direction: "down" },
      lanes: { one: { label: "One" }, two: { label: "Two" } },
      groups: { g: { label: "Packing" } },
      nodes: { a: { label: "Order", lane: "one" }, b: { label: "Pack", lane: "two", group: "g" }, c: { label: "Wrap", lane: "two", group: "g" } },
      edges: [{ from: "a", to: "g" }, { from: "b", to: "c" }, { from: "a", to: "b" }]
    } as never)
    const linesIn = (picture: Mark.Picture): Record<string, readonly [Mark.Of, Mark.Mark["joins"]]> =>
      Object.fromEntries(picture.marks.filter((mark) => mark.role === "line").map((mark) => [mark.id, [mark.of, mark.joins] as const]))
    const phone = linesIn(Swimlane.type.draw(grouped, { room: 326 }))
    expect(phone).toEqual({
      "edge:a>g": [["edges", 0], [["nodes", 0], ["groups", 0]]],
      "edge:b>c": [["edges", 1], [["nodes", 1], ["nodes", 2]]],
      "edge:a>b": [["edges", 2], [["nodes", 0], ["nodes", 1]]]
    })
    expect(linesIn(Swimlane.type.draw(grouped))).toEqual(phone)
  })

  it("walks its steps down a rail beside the cards, the step being read numbered on it", () => {
    const walked = Swimlane.stacked(model, { room: 326, step: 1 })
    expect(walked.width).toBeLessThanOrEqual(326)
    expect(Picture.problems(walked)).toEqual([])
    const dots = walked.marks.filter((mark) => mark.role === "step-dot")
    const marker = walked.marks.find((mark) => mark.role === "marker")
    const card = (id: string) => Mark.shapeBox(walked.marks.find((mark) => mark.id === `node:${id}`)?.shape ?? { type: "box", x: 0, y: 0, width: 0, height: 0 })
    expect(dots).toHaveLength(3)
    expect(textOf(marker)).toBe("2")
    expect(marker?.of).toEqual(["steps", 1])
    expect(Mark.middle(marker as Mark.Mark).y).toBeCloseTo(card("charged").y + card("charged").height / 2)
    // The cards stand clear of the rail.
    expect(Mark.shapeBox((marker as Mark.Mark).shape).x + 24).toBeLessThanOrEqual(card("charged").x)
  })

  it("reads a code once in a line said under its step and on an arrow, as the step's own card reads it", () => {
    // A backslash keeps the `#` after it, so `\\#9731;` is the text `#9731;` and no snowman. Mermaid's reader writes `#35;9731;` so.
    const coded = Swimlane.make({
      title: "Ship",
      layout: { type: "flow", direction: "down" },
      lanes: { shipper: { label: "The shipper" }, ship: { label: "USPS Ship" } },
      nodes: {
        manifest: { label: "Sends its manifest of every package it ships today", lane: "shipper" },
        charged: { label: "Charges the postage", lane: "ship" },
        warning: { label: "A warning \\#9731; of **weight**", lane: "ship" },
        unnamed: { label: " ", lane: "shipper" }
      },
      edges: [
        { from: "manifest", to: "charged", label: "paid \\#9731; in full" },
        { from: "manifest", to: "warning", label: "in \\#9731; none" },
        { from: "charged", to: "unnamed" }
      ]
    })
    const phone = Swimlane.type.draw(coded, { room: 200 })
    expect(textOf(phone.marks.find((mark) => mark.id === "node:warning:label"))).toBe("A warning #9731; of weight")
    expect(textOf(phone.marks.find((mark) => mark.id === "edge:manifest>warning"))).toBe("A warning #9731; of weight, in #9731; none")
    expect(textOf(phone.marks.find((mark) => mark.id === "edge:manifest>charged:label"))).toBe("paid #9731; in full")
    // The line shows the step's label as the step's card does, its bold word bold.
    expect(phone.marks.find((mark) => mark.id === "edge:manifest>warning")?.words?.lines.flatMap((line) => line.runs).find((run) => run.text.includes("weight"))?.bold).toBe(true)
    // A step with no words is said by its id.
    expect(textOf(phone.marks.find((mark) => mark.id === "edge:charged>unnamed"))).toBe("unnamed")
    // A screen reader hears the same words, and a line with none of its own is named by its ends.
    expect(phone.marks.find((mark) => mark.id === "edge:manifest>warning")?.name).toBe("in #9731; none")
    const bare = Swimlane.type.draw({ ...coded, edges: coded.edges.map((edge) => (edge.to === "warning" ? { from: edge.from, to: edge.to } : edge)) }, { room: 200 })
    expect(bare.marks.find((mark) => mark.id === "edge:manifest>warning")?.name).toBe("from Sends its manifest of every package it ships today to A warning #9731; of weight")
  })
})

describe("a swimlane's steps", () => {
  const spec = {
    title: "Pay",
    lanes: { customer: { label: "Customer" }, shop: { label: "Shop" } },
    nodes: { order: { label: "Orders", lane: "customer" }, pay: { label: "Pays", lane: "customer" }, pack: { label: "Packs", lane: "shop" }, ship: { label: "Ships", lane: "shop" } },
    edges: [{ from: "order", to: "pay" }, { from: "pay", to: "pack" }, { from: "pack", to: "ship" }]
  } as const
  // Step 2 is about two nodes in two lanes, and the line between them.
  const model = Swimlane.make({
    ...spec,
    steps: [{ nodes: ["order"], note: "The customer orders." }, { nodes: ["pay", "pack"], note: "The shop packs what was paid for." }, { nodes: ["ship"], note: "The shop ships it." }]
  })
  // A route reaches one node a step, numbered where it reaches it.
  const routed = Swimlane.make({
    ...spec,
    route: true,
    steps: [{ nodes: ["order"], note: "Orders." }, { nodes: ["pay"], note: "Pays." }, { nodes: ["pack"], note: "Packs." }, { nodes: ["ship"], note: "Ships." }]
  })
  const nodesOf = (diagram: Flowchart.Model) => (diagram.steps ?? []).map((step) => step.nodes.map((id) => ["nodes", diagram.nodes.findIndex((node) => node.id === id)]))

  /** Each mark's opacity, by its id, as `draw` lights the diagram at the step and with the pin given, in the room given: 1 where it has none. */
  const lit = (diagram: Flowchart.Model, at: Readonly<{ room?: number; step?: number; pin?: string }>): Readonly<Record<string, number>> => {
    const { problems, picture } = answered(diagram, at)
    expect(problems).toEqual([])
    expect(picture?.width).toBeLessThanOrEqual(at.room ?? Infinity)
    return Object.fromEntries((picture?.marks ?? []).map((mark) => [mark.id, mark.opacity ?? 1]))
  }

  it("gives each step as the nodes its model's step names, and on a route the run of the route it is in", () => {
    expect(Swimlane.type.steps?.(model)).toEqual(nodesOf(model))
    expect(Swimlane.type.steps?.(routed)).toEqual(nodesOf(routed).map((parts, run) => [...parts, ["steps", run]]))
  })

  it("lights at draw --step the nodes the step names and the line between them, wide and in the narrow stack", () => {
    // Order, of step 1, is seen; ship, of step 3, is ahead; the lanes are no step's.
    const wide = lit(model, { step: 2 })
    expect(["node:pay", "node:pack", "edge:pay>pack", "node:order", "edge:order>pay", "node:ship", "lane:customer"].map((id) => wide[id])).toEqual([1, 1, 1, 0.55, 0.2, 0.2, 1])
    const narrow = lit(model, { room: 326, step: 2 })
    expect(["node:pay", "node:pack", "edge:pay>pack", "node:order", "edge:order>pay", "node:ship"].map((id) => narrow[id])).toEqual([1, 1, 1, 0.55, 0.2, 0.2])
    expect(Object.keys(narrow)).toContain("frame:lane:customer:0")
  })

  it("lights at draw --step a route's number and the leg into it, where the wide drawing draws the route", () => {
    const wide = lit(routed, { step: 2 })
    expect(["node:pay", "marker:1", "route:1", "node:order", "marker:0", "node:pack", "marker:2", "route:2"].map((id) => wide[id])).toEqual([1, 1, 1, 0.55, 0.55, 0.2, 0.2, 0.2])
    const narrow = lit(routed, { room: 326, step: 2 })
    expect(["node:pay", "node:order", "node:pack"].map((id) => narrow[id])).toEqual([1, 0.55, 0.2])
  })

  it("lights a pinned card's lines in the narrow stack, an arrow or a line said under its step, and the nodes a line away, as the wide drawing does", () => {
    // Pay's second way out, to ship, is said under pay's card in the stack, where its first is an arrow down to pack.
    const forked = Swimlane.make({ ...spec, edges: [...spec.edges, { from: "pay", to: "ship", label: "picked up" }] })
    const ids = ["node:ship", "edge:pack>ship", "edge:pay>ship", "node:pack", "node:pay", "edge:pay>pack", "node:order", "edge:order>pay"]
    const narrow = lit(forked, { room: 326, pin: "node:ship" })
    expect(ids.map((id) => narrow[id])).toEqual([1, 1, 1, 1, 1, 0.2, 0.2, 0.2])
    expect(ids.map((id) => narrow[id])).toEqual(ids.map((id) => lit(forked, { pin: "node:ship" })[id]))
  })
})

describe("a swimlane's lines to and from a group, in a narrow room", () => {
  // The order goes to the packing, a group of two steps in the shop's lane, and the packing, once wrapped, to the shipping.
  const grouped = Swimlane.make({
    title: "Packing",
    lanes: { customer: { label: "Customer" }, shop: { label: "Shop" } },
    groups: { g: { label: "Packing" } },
    nodes: { a: { label: "Order", lane: "customer" }, x: { label: "Pack", lane: "shop", group: "g" }, y: { label: "Wrap", lane: "shop", group: "g" }, b: { label: "Ship", lane: "customer" } },
    edges: [{ from: "a", to: "g" }, { from: "x", to: "y" }, { from: "g", to: "b" }]
  } as never)
  const phone = Swimlane.type.draw(grouped, { room: 326 })
  const markOf = (id: string) => phone.marks.find((mark) => mark.id === id)
  const boxOf = (id: string) => Mark.shapeBox(markOf(id)?.shape ?? { type: "box", x: 0, y: 0, width: 0, height: 0 })

  it("draws the line to the group and the line from it, each by its id as written and joined to the group", () => {
    expect(Swimlane.check(grouped)).toEqual([])
    expect(phone.width).toBeLessThanOrEqual(326)
    expect(Picture.problems(phone)).toEqual([])
    expect([markOf("edge:a>g")?.joins, markOf("edge:g>b")?.joins]).toEqual([[["nodes", 0], ["groups", 0]], [["groups", 0], ["nodes", 3]]])
  })

  it("draws the line to the group as an arrow down into the shop's run, which opens with the group's frame, and calls each line by the group", () => {
    const arrow = boxOf("edge:a>g")
    expect(markOf("edge:a>g")?.shape.type).toBe("path")
    expect([arrow.y >= boxOf("node:a").y + boxOf("node:a").height, Math.abs(arrow.y + arrow.height - boxOf("frame:lane:shop:1").y) < 0.5, arrow.y + arrow.height <= boxOf("frame:g").y]).toEqual([true, true, true])
    expect([markOf("edge:a>g")?.name, markOf("edge:g>b")?.name]).toEqual(["from Order to Packing", "from Packing to Ship"])
  })

  it("says the group's label under the step a line to it leaves, where the group's frame isn't right under the step", () => {
    // The customer pays after ordering, so the shop's run, and the packing in it, come after Pay.
    const paid = Swimlane.make({
      title: "Paid",
      lanes: { customer: { label: "Customer" }, shop: { label: "Shop" } },
      groups: { g: { label: "Packing" } },
      nodes: { a: { label: "Order", lane: "customer" }, p: { label: "Pay", lane: "customer" }, x: { label: "Pack", lane: "shop", group: "g" }, y: { label: "Wrap", lane: "shop", group: "g" } },
      edges: [{ from: "a", to: "p" }, { from: "a", to: "g" }, { from: "x", to: "y" }]
    } as never)
    const said = Swimlane.stacked(paid, { room: 326 }).marks.find((mark) => mark.id === "edge:a>g")
    expect([said?.shape.type, said?.words?.lines.map((line) => line.runs.map((run) => run.text).join("")).join(" "), said?.name]).toEqual(["text", "Packing", "from Order to Packing"])
  })

  it("names each line in the wide drawing as the stack does, a line to or from the group by the group, though the drawing runs both to the group's first card", () => {
    const namesIn = (picture: Mark.Picture): Record<string, string | undefined> => Object.fromEntries(picture.marks.filter((mark) => mark.role === "line").map((mark) => [mark.id, mark.name]))
    const wide = Swimlane.type.draw(grouped)
    expect(wide.width).toBeGreaterThan(326)
    expect(namesIn(wide)).toEqual({ "edge:a>g": "from Order to Packing", "edge:x>y": "from Pack to Wrap", "edge:g>b": "from Packing to Ship" })
    expect(namesIn(phone)).toEqual(namesIn(wide))
  })

  it("leaves the group after its last card: the line from it is the arrow down from Wrap's lane to Ship's", () => {
    const arrow = boxOf("edge:g>b")
    expect(markOf("edge:g>b")?.shape.type).toBe("path")
    expect([arrow.y >= boxOf("node:y").y + boxOf("node:y").height, arrow.y + arrow.height <= boxOf("node:b").y]).toEqual([true, true])
  })

  it("frames the group under its label in its lane's run, as the wide drawing frames it, so the line to it names a frame that a pin on the line lights", () => {
    const label = markOf("frame:g:label")?.words?.lines.map((line) => line.runs.map((run) => run.text).join("")).join(" ")
    expect([markOf("frame:g")?.role, markOf("frame:g")?.of, label]).toEqual(["frame", ["groups", 0], "Packing"])
    // Pack and Wrap are in the packing's frame, in the shop's run; Order and Ship aren't.
    expect(["node:x", "node:y", "node:a", "node:b"].map((id) => TestPicture.within(boxOf("frame:g"), boxOf(id)))).toEqual([true, true, false, false])
    expect(TestPicture.within(boxOf("frame:lane:shop:1"), boxOf("frame:g"))).toBe(true)
    // The wide drawing's frame of the group is the same mark: the same id, of the same part.
    expect(Swimlane.type.draw(grouped).marks.find((mark) => mark.id === "frame:g")?.of).toEqual(markOf("frame:g")?.of)
    const { picture } = answered(grouped, { room: 326, pin: "edge:a>g" })
    const lit = Object.fromEntries((picture?.marks ?? []).map((mark) => [mark.id, mark.opacity ?? 1]))
    expect(["edge:a>g", "node:a", "frame:g", "node:b"].map((id) => lit[id])).toEqual([1, 1, 1, 0.2])
    // A collapsed group is a box in the wide drawing, which frames nothing for it, and the stack frames nothing either.
    const collapsed = { ...grouped, groups: (grouped.groups ?? []).map((group) => ({ ...group, collapsed: true })) }
    expect(Swimlane.stacked(collapsed, { room: 326 }).marks.filter((mark) => mark.role === "frame").map((mark) => mark.id)).toEqual(["frame:lane:customer:0", "frame:lane:shop:1", "frame:lane:customer:2"])
  })

  it.each([
    ["to and from the group", [{ from: "a", to: "g" }, { from: "x", to: "y" }, { from: "g", to: "b" }]],
    ["to and from the steps it holds", [{ from: "a", to: "x" }, { from: "x", to: "y" }, { from: "y", to: "b" }]]
  ] as const)("draws a collapsed group as the one box the wide drawing draws, of the same id and part, in its lane's run, so a pin on it, or on a line %s, lights the same parts at any room", (_, edges) => {
    const collapsed = { ...grouped, edges, groups: (grouped.groups ?? []).map((group) => ({ ...group, collapsed: true })) }
    const drawnAt = (room?: number) => Swimlane.type.draw(collapsed, room === undefined ? {} : { room })
    const parts = (picture: Mark.Picture) =>
      picture.marks.filter((mark) => mark.role === "node" || mark.role === "node-detail" || mark.role === "line").map((mark) => `${mark.id} ${JSON.stringify(mark.of)}`).sort()
    const narrow = drawnAt(326)
    expect(narrow.width).toBeLessThanOrEqual(326)
    expect(Picture.problems(narrow)).toEqual([])
    // Pack and Wrap, and the line between them, are inside the box, in both rooms, and the lines run to the box.
    expect(parts(drawnAt())).toEqual(['edge:a>g ["edges",0]', 'edge:g>b ["edges",2]', 'node:a ["nodes",0]', 'node:b ["nodes",3]', 'node:g ["groups",0]', 'node:g:behind:0 ["groups",0]'])
    expect(parts(narrow)).toEqual(parts(drawnAt()))
    const shapeIn = (id: string) => Mark.shapeBox(narrow.marks.find((mark) => mark.id === id)?.shape ?? { type: "box", x: 0, y: 0, width: 0, height: 0 })
    const [run, box] = [shapeIn("frame:lane:shop:1"), shapeIn("node:g")]
    expect([box.x >= run.x, box.y >= run.y, box.x + box.width <= run.x + run.width, box.y + box.height <= run.y + run.height]).toEqual([true, true, true, true])
    const lit = (pin: string, room?: number): ReadonlyArray<string> => {
      const { picture } = answered(collapsed, { ...(room === undefined ? {} : { room }), pin })
      return (picture?.marks ?? []).filter((mark) => (mark.role === "node" || mark.role === "line") && (mark.opacity ?? 1) === 1).map((mark) => mark.id).sort()
    }
    expect([lit("node:g", 326), lit("edge:a>g", 326)]).toEqual([["edge:a>g", "edge:g>b", "node:a", "node:b", "node:g"], ["edge:a>g", "node:a", "node:g"]])
    expect([lit("node:g"), lit("edge:a>g")]).toEqual([lit("node:g", 326), lit("edge:a>g", 326)])
  })

  // The packing is framed twice, since the customer pays between its two steps.
  const twice = Swimlane.make({
    title: "Twice",
    lanes: { customer: { label: "Customer" }, shop: { label: "Shop" } },
    groups: { g: { label: "Packing" } },
    nodes: { x: { label: "Pack", lane: "shop", group: "g" }, a: { label: "Pays", lane: "customer" }, y: { label: "Wrap", lane: "shop", group: "g" } },
    edges: [{ from: "x", to: "a" }, { from: "a", to: "y" }]
  } as never)

  it.each([
    // A group that names no lane of its own is in the lanes of what it holds, and the wide drawing draws one that holds nothing below the bands.
    ["by itself, at the end of the column and in no lane's run, as the wide drawing draws it below the bands", grouped, undefined, "b", "frame:lane:customer:2", []],
    ["in the packing, at the end of the packing's frame", grouped, "g", "y", "node:y", ["frame:lane:shop:1", "frame:g"]],
    ["in the packing framed twice, at the end of its last frame", twice, "g", "y", "node:y", ["frame:lane:shop:2", "frame:g:2"]]
  ] as const)("draws a group with nothing in it as the one box the wide drawing draws, of the same id and part, %s, so a pin on it, or on the line to it, lights the same parts at any room", (_, base, group, from, before, holders) => {
    const returns: Flowchart.Model = { ...base, groups: [...(base.groups ?? []), { id: "e", label: "Returns", ...(group === undefined ? {} : { group }) }], edges: [...base.edges, { from, to: "e" }] }
    // No warning: the swimlane draws a group with nothing in it as a card, on purpose.
    expect(Swimlane.check(returns)).toEqual([])
    const drawnAt = (room?: number) => Swimlane.type.draw(returns, room === undefined ? {} : { room })
    const narrow = drawnAt(326)
    expect(narrow.width).toBeLessThanOrEqual(326)
    expect(Picture.problems(narrow)).toEqual([])
    const parts = (picture: Mark.Picture) => picture.marks.filter((mark) => mark.role === "node" || mark.role === "line").map((mark) => `${mark.id} ${JSON.stringify(mark.of)}`).sort()
    expect(parts(drawnAt())).toContain('node:e ["groups",1]')
    expect(parts(narrow)).toEqual(parts(drawnAt()))
    // A card, as a step is, with the group's label, and the line to it an arrow down to it from what comes right before it.
    const markIn = (id: string) => narrow.marks.find((mark) => mark.id === id)
    const shapeIn = (id: string) => Mark.shapeBox(markIn(id)?.shape ?? { type: "box", x: 0, y: 0, width: 0, height: 0 })
    expect([markIn("node:e")?.card, markIn("node:e")?.press, markIn("node:e")?.shape, markIn("node:e:label")?.words?.lines.map((line) => line.runs.map((run) => run.text).join("")).join(" ")]).toEqual([
      true,
      true,
      { type: "box", ...shapeIn("node:e"), radius: 6 },
      "Returns"
    ])
    const [arrow, box, above] = [shapeIn(`edge:${from}>e`), shapeIn("node:e"), shapeIn(before)]
    expect([markIn(`edge:${from}>e`)?.shape.type, arrow.y >= above.y + above.height - 0.5, Math.abs(arrow.y + arrow.height - box.y) < 0.5]).toEqual(["path", true, true])
    expect(narrow.marks.filter((mark) => mark.role === "frame" && TestPicture.within(Mark.shapeBox(mark.shape), box)).map((mark) => mark.id)).toEqual(holders)
    const lit = (pin: string, room?: number): ReadonlyArray<string> => {
      const { picture } = answered(returns, { ...(room === undefined ? {} : { room }), pin })
      return (picture?.marks ?? []).filter((mark) => (mark.role === "node" || mark.role === "line") && (mark.opacity ?? 1) === 1).map((mark) => mark.id).sort()
    }
    expect(lit("node:e", 326)).toEqual([`edge:${from}>e`, `node:${from}`, "node:e"].sort())
    expect([lit("node:e"), lit(`edge:${from}>e`)]).toEqual([lit("node:e", 326), lit(`edge:${from}>e`, 326)])
  })

  // The frames a mark is drawn in: a lane's band wide, or a run's frame narrow, and a group's.
  const within = (picture: Mark.Picture, id: string): ReadonlyArray<string> => {
    const box = Mark.shapeBox(picture.marks.find((mark) => mark.id === id)?.shape ?? { type: "box", x: 0, y: 0, width: 0, height: 0 })
    return picture.marks
      .filter((mark) => {
        const outer = Mark.shapeBox(mark.shape)
        return mark.role === "frame" && mark.id !== id && TestPicture.within(outer, box)
      })
      .map((mark) => mark.id)
  }

  it("draws a group with nothing in it that names a lane in that lane: in its band wide, and narrow in a run of the lane at the end of the column, as the reader gives one written in a lane subgraph", () => {
    const returns: Flowchart.Model = { ...grouped, groups: [...(grouped.groups ?? []), { id: "e", label: "Returns", lane: "customer" }], edges: [...grouped.edges, { from: "b", to: "e" }] }
    expect(Swimlane.check(returns)).toEqual([])
    const wide = Swimlane.type.draw(returns)
    expect(within(wide, "node:e")).toEqual(["lane:customer"])
    expect(Picture.problems(wide)).toEqual([])
    const narrow = Swimlane.type.draw(returns, { room: 326 })
    expect(narrow.width).toBeLessThanOrEqual(326)
    expect(Picture.problems(narrow)).toEqual([])
    // In Ship's run of the customer's lane, right under Ship, and the line to it an arrow down from Ship.
    expect(within(narrow, "node:e")).toEqual(["frame:lane:customer:2"])
    const shapeIn = (id: string) => Mark.shapeBox(narrow.marks.find((mark) => mark.id === id)?.shape ?? { type: "box", x: 0, y: 0, width: 0, height: 0 })
    const [arrow, box, ship] = [shapeIn("edge:b>e"), shapeIn("node:e"), shapeIn("node:b")]
    expect([narrow.marks.find((mark) => mark.id === "edge:b>e")?.shape.type, arrow.y >= ship.y + ship.height - 0.5, Math.abs(arrow.y + arrow.height - box.y) < 0.5]).toEqual(["path", true, true])
    // The same group written in the customer's subgraph, read from Mermaid's text.
    const written = Result.getOrThrow(reader.decode("swimlane-beta TB\n  subgraph customer[Customer]\n    a[Order]\n    subgraph e[Returns]\n    end\n  end\n  subgraph shop[Shop]\n    x[Pack]\n  end\n  a --> x\n"))
    expect(within(Swimlane.type.draw(written), "node:e")).toEqual(["lane:customer"])
  })

  it("draws a collapsed group in the lanes of what it holds, a group with nothing in it among them, and one that holds nothing in its own lane", () => {
    const folded = (groups: NonNullable<Flowchart.Model["groups"]>): Flowchart.Model => ({ ...grouped, groups: [...(grouped.groups ?? []), ...groups], edges: [...grouped.edges, { from: "b", to: "c" }] })
    const alone = folded([{ id: "c", label: "Returns", lane: "customer", collapsed: true }])
    const holding = folded([{ id: "c", label: "Returns", collapsed: true }, { id: "e", label: "Refund", lane: "customer", group: "c" }])
    // One that holds something and names a lane too sits in the lanes of what it holds, and is warned its own isn't read.
    const named = folded([{ id: "c", label: "Returns", lane: "shop", collapsed: true }, { id: "e", label: "Refund", lane: "customer", group: "c" }])
    // The lane the third names that isn't read is warned of, at the group. The collapsed group with nothing in it is drawn
    // as a card on purpose, so no warning, where the group with nothing in it that a collapsed one holds is drawn as
    // nothing, wide or narrow, and is warned of.
    expect([alone, holding, named].map((diagram) => Swimlane.check(diagram).map((problem) => `${problem.code} ${problem.path}`))).toEqual([
      [],
      ["empty-group groups[2]"],
      ["unread-lane groups[1].lane", "empty-group groups[2]"]
    ])
    for (const diagram of [alone, holding, named]) {
      const [wide, narrow] = [Swimlane.type.draw(diagram), Swimlane.type.draw(diagram, { room: 326 })]
      expect([within(wide, "node:c"), within(narrow, "node:c"), Picture.problems(wide), Picture.problems(narrow)]).toEqual([["lane:customer"], ["frame:lane:customer:2"], [], []])
      const of = (picture: Mark.Picture, index: number) => picture.marks.filter((mark) => mark.of[0] === "groups" && mark.of[1] === index).map((mark) => mark.id)
      expect([of(wide, 1).length > 0, of(narrow, 1).length > 0, of(wide, 2), of(narrow, 2)]).toEqual([true, true, [], []])
    }
  })

  it("frames a group that holds only a group with nothing in it around that group's box, at the end of the column, as the wide drawing frames it", () => {
    const returns: Flowchart.Model = {
      ...grouped,
      groups: [...(grouped.groups ?? []), { id: "o", label: "After sales" }, { id: "e", label: "Returns", group: "o" }],
      edges: [...grouped.edges, { from: "b", to: "e" }]
    }
    expect(Swimlane.check(returns)).toEqual([])
    const wide = Swimlane.type.draw(returns)
    const narrow = Swimlane.type.draw(returns, { room: 326 })
    expect(narrow.width).toBeLessThanOrEqual(326)
    expect(Picture.problems(narrow)).toEqual([])
    const holders = (picture: Mark.Picture, id: string): ReadonlyArray<string> => {
      const box = Mark.shapeBox(picture.marks.find((mark) => mark.id === id)?.shape ?? { type: "box", x: 0, y: 0, width: 0, height: 0 })
      return picture.marks
        .filter((mark) => {
          const outer = Mark.shapeBox(mark.shape)
          return (mark.role === "frame" || mark.role === "lane") && mark.id !== id && TestPicture.within(outer, box)
        })
        .map((mark) => `${mark.id} ${JSON.stringify(mark.of)}`)
    }
    // In the wide drawing the frame is below the bands, and in the stack under every run, framed in none.
    expect([holders(wide, "node:e"), holders(wide, "frame:o")]).toEqual([['frame:o ["groups",1]'], []])
    expect([holders(narrow, "node:e"), holders(narrow, "frame:o")]).toEqual([['frame:o ["groups",1]'], []])
    const last = narrow.marks.filter((mark) => mark.id.startsWith("frame:lane:")).map((mark) => Mark.shapeBox(mark.shape)).at(-1)
    expect(Mark.shapeBox(narrow.marks.find((mark) => mark.id === "frame:o")?.shape ?? { type: "box", x: 0, y: 0, width: 0, height: 0 }).y).toBeGreaterThanOrEqual((last?.y ?? 0) + (last?.height ?? 0))
  })

  it("draws a line to the group as an arrow down into its frame, where the frame comes right under the card the line leaves", () => {
    // Sort is the shop's too, and comes before the packing, in the same run.
    const sorted = Swimlane.make({
      title: "Sorted",
      lanes: { customer: { label: "Customer" }, shop: { label: "Shop" } },
      groups: { g: { label: "Packing" } },
      nodes: { a: { label: "Order", lane: "customer" }, s: { label: "Sort", lane: "shop" }, x: { label: "Pack", lane: "shop", group: "g" }, y: { label: "Wrap", lane: "shop", group: "g" } },
      edges: [{ from: "a", to: "s" }, { from: "s", to: "g" }, { from: "x", to: "y" }]
    } as never)
    const picture = Swimlane.stacked(sorted, { room: 326 })
    const shapeOf = (id: string) => picture.marks.find((mark) => mark.id === id)?.shape ?? { type: "box" as const, x: 0, y: 0, width: 0, height: 0 }
    const arrow = Mark.shapeBox(shapeOf("edge:s>g"))
    const sort = Mark.shapeBox(shapeOf("node:s"))
    const frame = Mark.shapeBox(shapeOf("frame:g"))
    expect(shapeOf("edge:s>g").type).toBe("path")
    expect([arrow.y >= sort.y + sort.height, Math.abs(arrow.y + arrow.height - frame.y) < 0.5]).toEqual([true, true])
  })

  it("frames a group again in each run of its lane that holds a node of it, as a lane's runs are framed again, and a group in a group inside the outer one's frame", () => {
    // Pack and Wrap are packing's, in the shop floor's, and the customer pays between them; Label is the shop floor's alone.
    const split = Swimlane.make({
      title: "Split",
      lanes: { customer: { label: "Customer" }, shop: { label: "Shop" } },
      groups: { h: { label: "Shop floor" }, g: { label: "Packing", group: "h" } },
      nodes: { x: { label: "Pack", lane: "shop", group: "g" }, a: { label: "Pays", lane: "customer" }, y: { label: "Wrap", lane: "shop", group: "g" }, z: { label: "Label", lane: "shop", group: "h" } },
      edges: [{ from: "x", to: "a" }, { from: "a", to: "y" }, { from: "y", to: "z" }]
    } as never)
    expect(Swimlane.check(split)).toEqual([])
    const picture = Swimlane.stacked(split, { room: 326 })
    expect(Picture.problems(picture)).toEqual([])
    // Frames are drawn outermost first.
    expect(picture.marks.filter((mark) => mark.role === "frame").map((mark) => [mark.id, mark.of])).toEqual([
      ["frame:lane:shop:0", ["lanes", 1]],
      ["frame:lane:customer:1", ["lanes", 0]],
      ["frame:lane:shop:2", ["lanes", 1]],
      ["frame:h", ["groups", 0]],
      ["frame:h:2", ["groups", 0]],
      ["frame:g", ["groups", 1]],
      ["frame:g:2", ["groups", 1]]
    ])
    const boxIn = (id: string) => Mark.shapeBox(picture.marks.find((mark) => mark.id === id)?.shape ?? { type: "box", x: 0, y: 0, width: 0, height: 0 })
    const within = (outer: string, inner: string): boolean => TestPicture.within(boxIn(outer), boxIn(inner))
    expect([within("frame:g", "node:x"), within("frame:h", "frame:g"), within("frame:g:2", "node:y"), within("frame:h:2", "frame:g:2"), within("frame:h:2", "node:z"), within("frame:g:2", "node:z")]).toEqual([true, true, true, true, true, false])
  })
})

describe("a swimlane's group in the wide drawing", () => {
  const drawn = (nodes: Record<string, { label: string; lane: string; group?: string }>, edges: ReadonlyArray<{ from: string; to: string }>, collapsed = false) =>
    Swimlane.type.draw(Swimlane.make({ title: "Groups", lanes: { customer: { label: "Customer" }, shop: { label: "Shop" } }, groups: { g: { label: "Packing", ...(collapsed ? { collapsed: true } : {}) } }, nodes, edges } as never))
  const boxIn = (picture: Mark.Picture, id: string): Mark.Box => Mark.shapeBox(picture.marks.find((mark) => mark.id === id)?.shape ?? { type: "box", x: 0, y: 0, width: 0, height: 0 })

  it("is drawn in its lane's band, as a node of the lane is, where the nodes it holds are all in that lane", () => {
    // Pack and Wrap are the shop's; Order and Ship the customer's.
    const picture = drawn(
      { a: { label: "Order", lane: "customer" }, x: { label: "Pack", lane: "shop", group: "g" }, y: { label: "Wrap", lane: "shop", group: "g" }, b: { label: "Ship", lane: "customer" } },
      [{ from: "a", to: "g" }, { from: "x", to: "y" }, { from: "g", to: "b" }]
    )
    const box = (id: string) => boxIn(picture, id)
    expect(Picture.problems(picture)).toEqual([])
    expect([TestPicture.within(box("lane:shop"), box("frame:g")), TestPicture.within(box("frame:g"), box("node:x")), TestPicture.within(box("frame:g"), box("node:y"))]).toEqual([true, true, true])
    expect([TestPicture.within(box("lane:customer"), box("node:a")), TestPicture.within(box("lane:customer"), box("node:b"))]).toEqual([true, true])
  })

  type Across = Readonly<{
    name: string
    nodes?: Readonly<Record<string, Readonly<{ label: string; lane: string; group?: string }>>>
    edges?: ReadonlyArray<Readonly<{ from: string; to: string }>>
    groups?: Readonly<Record<string, Readonly<{ label: string }>>>
    /** Whether the group names the other way to read for its own flow. */
    turned?: boolean
    /** Whether the order's line and the shipping's end at the group's frame, so no line crosses it. */
    framed?: boolean
  }>
  // Pay is the customer's and Count the shop's, each a step the order leads to, as the packing is, so each is beside the group in its rank.
  const beside = { c: { label: "Pay", lane: "customer" }, d: { label: "Count", lane: "shop" } }
  const ACROSS: ReadonlyArray<Across> = [
    { name: "alone in its rank" },
    { name: "with a step of each lane beside it", nodes: beside, edges: [{ from: "a", to: "c" }, { from: "a", to: "d" }] },
    // The signing, written out at length, puts the line between the group's lanes far from its middle.
    {
      name: "with a step of each lane beside it and a long step of its first lane",
      nodes: { ...beside, y: { label: "Sign for it<br>at the door<br>with a pen", lane: "customer", group: "g" } },
      edges: [{ from: "a", to: "c" }, { from: "a", to: "d" }]
    },
    { name: "where it names its own way to read", turned: true },
    { name: "where it names its own way to read and its lines end at its frame", turned: true, framed: true },
    // The returns come after the shipping, a group of the customer's refund and the shop's restocking. The packing,
    // written out at length, puts the line between the packing's lanes before its middle, and the refund puts the
    // returns' after theirs.
    {
      name: "after a group across the same two lanes",
      groups: { h: { label: "Returns" } },
      nodes: {
        x: { label: "Pack it<br>in a box<br>with tape<br>and a label", lane: "shop", group: "g" },
        p: { label: "Refund<br>the order<br>in full<br>to the card", lane: "customer", group: "h" },
        q: { label: "Restock", lane: "shop", group: "h" }
      },
      edges: [{ from: "b", to: "p" }, { from: "p", to: "q" }]
    }
  ]

  it.each((["right", "down"] as const).flatMap((direction) => ACROSS.map((row) => [direction, row.name, row] as const)))("places each step of a group across two lanes in its own lane's band, reading %s, %s, with the group's frame around them across the bands, and the stack frames it in each run", (direction, _, row) => {
    // Pack is the shop's and Sign the customer's, both in the one group.
    const model = Swimlane.make({
      title: "Groups",
      layout: { type: "flow", direction },
      lanes: { customer: { label: "Customer" }, shop: { label: "Shop" } },
      groups: { g: { label: "Packing", ...(row.turned === true ? { direction: direction === "right" ? "down" : "right" } : {}) }, ...row.groups },
      nodes: { a: { label: "Order", lane: "customer" }, x: { label: "Pack", lane: "shop", group: "g" }, y: { label: "Sign", lane: "customer", group: "g" }, b: { label: "Ship", lane: "shop" }, ...row.nodes },
      edges: [...(row.framed === true ? [{ from: "a", to: "g" }, { from: "x", to: "y" }, { from: "g", to: "b" }] : [{ from: "a", to: "x" }, { from: "x", to: "y" }, { from: "y", to: "b" }]), ...(row.edges ?? [])]
    } as never)
    expect(Swimlane.check(model)).toEqual([])
    const picture = Swimlane.type.draw(model)
    expect(Picture.problems(picture)).toEqual([])
    const [customer, shop] = [boxIn(picture, "lane:customer"), boxIn(picture, "lane:shop")]
    const nodes = model.nodes.map((node) => node.id)
    const laneOf = (id: string) => (model.nodes.find((node) => node.id === id)?.lane === "customer" ? customer : shop)
    expect(nodes.map((id) => [id, TestPicture.within(laneOf(id), boxIn(picture, `node:${id}`))])).toEqual(nodes.map((id) => [id, true]))
    // Each group's frame holds its own steps, runs across the line between the two bands and stays inside them, and holds no other step.
    const bands = direction === "right" ? { ...customer, height: shop.y + shop.height - customer.y } : { ...customer, width: shop.x + shop.width - customer.x }
    for (const group of model.groups ?? []) {
      const frame = boxIn(picture, `frame:${group.id}`)
      const own = model.nodes.filter((node) => node.group === group.id).map((node) => node.id)
      const across = direction === "right" ? [frame.y < shop.y, frame.y + frame.height > shop.y] : [frame.x < shop.x, frame.x + frame.width > shop.x]
      expect([group.id, own.every((id) => TestPicture.within(frame, boxIn(picture, `node:${id}`))), ...across, TestPicture.within(bands, frame)]).toEqual([group.id, true, true, true, true])
      expect(nodes.filter((id) => !own.includes(id) && TestPicture.overlaps(frame, boxIn(picture, `node:${id}`)))).toEqual([])
    }
    // A path that moves its pen again partway is a line drawn in two pieces.
    expect(picture.marks.filter((mark) => mark.role === "line" && mark.shape.type === "path" && mark.shape.segments.filter((segment) => segment[0] === "M").length !== 1).map((mark) => mark.id)).toEqual([])
    // Reading down, the drawing is near a phone's width, so the room is narrower than either.
    expect(picture.width).toBeGreaterThan(300)
    const narrow = Swimlane.type.draw(model, { room: 300 })
    expect(narrow.width).toBeLessThanOrEqual(300)
    expect(narrow.marks.filter((mark) => mark.id.startsWith("frame:g")).map((mark) => mark.id)).toEqual(["frame:g", "frame:g:label", "frame:g:2", "frame:g:2:label"])
  })

  it.each(["right", "down"] as const)("frames the steps of a group across lanes as a group in one lane frames its own, reading %s: as far from them across, with no room kept for the lanes' titles", (direction) => {
    // Sign is the customer's, or the shop's as Pack is. No line comes into the group: reading down, the step a line
    // from above leads to is under the line's end, beside the group's name, and a group in one lane is widened to put
    // that step in its middle, where one across two lanes isn't.
    const picture = (customer: string, isAcross: boolean) =>
      Swimlane.type.draw(Swimlane.make({
        title: "Groups",
        layout: { type: "flow", direction },
        lanes: { customer: { label: customer }, shop: { label: "Shop" } },
        groups: { g: { label: "Packing" } },
        nodes: { x: { label: "Pack", lane: "shop", group: "g" }, y: { label: "Sign", lane: isAcross ? "customer" : "shop", group: "g" }, b: { label: "Ship", lane: "shop" } },
        edges: [{ from: "x", to: "y" }, { from: "y", to: "b" }]
      } as never))
    // Across the flow: from the frame's near side to the nearest step it holds, and from the farthest to its far side.
    const low = (box: Mark.Box) => (direction === "right" ? box.y : box.x)
    const high = (box: Mark.Box) => (direction === "right" ? box.y + box.height : box.x + box.width)
    const gaps = (drawn: Mark.Picture) => {
      const [frame, held] = [boxIn(drawn, "frame:g"), [boxIn(drawn, "node:x"), boxIn(drawn, "node:y")]]
      return [Math.min(...held.map(low)) - low(frame), high(frame) - Math.max(...held.map(high))].map(Math.round)
    }
    expect(gaps(picture("Customer", true))).toEqual(gaps(picture("Customer", false)))
    const size = (drawn: Mark.Picture) => [boxIn(drawn, "frame:g").width, boxIn(drawn, "frame:g").height].map(Math.round)
    expect(size(picture("Customers of the shop, and their returns", true))).toEqual(size(picture("Customer", true)))
  })

  it("frames a group across two lanes reading down around what it holds where a line from above comes into it, as where none does: a frame's padding past its step in its second lane, whose band is no wider", () => {
    // Pack is the customer's and Label the shop's, under a name wider than the packing. The order's line comes into
    // the packing, or passes the group to the shipping.
    const picture = (isInto: boolean) =>
      Swimlane.type.draw(Swimlane.make({
        title: "Groups",
        layout: { type: "flow", direction: "down" },
        lanes: { customer: { label: "Customer" }, shop: { label: "Shop" } },
        groups: { g: { label: "Packing and labelling the parcel" } },
        nodes: { a: { label: "Order", lane: "customer" }, x: { label: "Pack", lane: "customer", group: "g" }, y: { label: "Label", lane: "shop", group: "g" }, b: { label: "Ship", lane: "shop" } },
        edges: [{ from: "a", to: isInto ? "x" : "b" }, { from: "x", to: "y" }, { from: "y", to: "b" }]
      } as never))
    const [into, past] = [picture(true), picture(false)]
    const far = (drawn: Mark.Picture) => Math.round(boxIn(drawn, "frame:g").x + boxIn(drawn, "frame:g").width - boxIn(drawn, "node:y").x - boxIn(drawn, "node:y").width)
    expect([far(into), far(past)]).toEqual([FRAME_PADDING, FRAME_PADDING])
    expect(Math.round(boxIn(into, "lane:shop").width)).toBe(Math.round(boxIn(past, "lane:shop").width))
  })

  it.each((["the first two", "the last two"] as const).flatMap((lanes) => (["right", "down"] as const).map((direction) => [lanes, direction] as const)))("places each step of a group across %s of three lanes in its own lane's band, reading %s, with the group's frame around them across the line between its two lanes", (lanes, direction) => {
    // The packing holds the shop's packing, and the customer's signing or the carrier's weighing.
    const isFirst = lanes === "the first two"
    const model = Swimlane.make({
      title: "Groups",
      layout: { type: "flow", direction },
      lanes: { customer: { label: "Customer" }, shop: { label: "Shop" }, carrier: { label: "Carrier" } },
      groups: { g: { label: "Packing" } },
      nodes: {
        a: { label: "Order", lane: "customer" },
        x: { label: "Pack", lane: "shop", group: "g" },
        z: isFirst ? { label: "Sign", lane: "customer", group: "g" } : { label: "Weigh", lane: "carrier", group: "g" },
        b: { label: "Deliver", lane: "carrier" }
      },
      edges: [{ from: "a", to: "x" }, { from: "x", to: "z" }, { from: "z", to: "b" }]
    } as never)
    expect(Swimlane.check(model)).toEqual([])
    const picture = Swimlane.type.draw(model)
    expect(Picture.problems(picture)).toEqual([])
    const bandOf = (id: string) => boxIn(picture, `lane:${model.nodes.find((node) => node.id === id)?.lane ?? ""}`)
    const nodes = model.nodes.map((node) => node.id)
    expect(nodes.map((id) => [id, TestPicture.within(bandOf(id), boxIn(picture, `node:${id}`))])).toEqual(nodes.map((id) => [id, true]))
    // The line between its two lanes' bands runs through the frame, and the frame stays inside their bands.
    const first = boxIn(picture, `lane:${isFirst ? "customer" : "shop"}`)
    const second = boxIn(picture, `lane:${isFirst ? "shop" : "carrier"}`)
    const frame = boxIn(picture, "frame:g")
    const low = (box: Mark.Box) => (direction === "right" ? box.y : box.x)
    const high = (box: Mark.Box) => (direction === "right" ? box.y + box.height : box.x + box.width)
    expect([low(frame) < low(second), high(frame) > low(second), low(frame) >= low(first), high(frame) <= high(second)]).toEqual([true, true, true, true])
    const own = ["x", "z"]
    expect([own.every((id) => TestPicture.within(frame, boxIn(picture, `node:${id}`))), nodes.filter((id) => !own.includes(id) && TestPicture.overlaps(frame, boxIn(picture, `node:${id}`)))]).toEqual([true, []])
  })

  // Where a step's middle is across the flow, so steps in line share it.
  const middleOf = (picture: Mark.Picture, direction: "right" | "down", id: string): number => {
    const box = boxIn(picture, `node:${id}`)
    return Math.round(direction === "right" ? box.y + box.height / 2 : box.x + box.width / 2)
  }

  it.each(["right", "down"] as const)("draws a group across three lanes as before, reading %s: at its own size across their bands, with what it holds placed as in a group of one lane, in line, and the groups across two lanes before and after it with their steps in their lanes' bands", (direction) => {
    // The ordering is the customer's and the shop's, the shipping all three lanes', and the delivery the shop's and the carrier's.
    const model = Swimlane.make({
      title: "Groups",
      layout: { type: "flow", direction },
      lanes: { customer: { label: "Customer" }, shop: { label: "Shop" }, carrier: { label: "Carrier" } },
      groups: { e: { label: "Ordering" }, f: { label: "Shipping" }, g: { label: "Delivery" } },
      nodes: {
        a: { label: "Choose", lane: "customer", group: "e" },
        b: { label: "Confirm", lane: "shop", group: "e" },
        c: { label: "Pack", lane: "shop", group: "f" },
        d: { label: "Weigh", lane: "carrier", group: "f" },
        k: { label: "Sign", lane: "customer", group: "f" },
        m: { label: "Hand over", lane: "shop", group: "g" },
        n: { label: "Drop off", lane: "carrier", group: "g" }
      },
      edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "c", to: "d" }, { from: "d", to: "k" }, { from: "k", to: "m" }, { from: "m", to: "n" }]
    } as never)
    expect(Swimlane.check(model)).toEqual([])
    const picture = Swimlane.type.draw(model)
    expect(Picture.problems(picture)).toEqual([])
    const bandOf = (id: string) => boxIn(picture, `lane:${model.nodes.find((node) => node.id === id)?.lane ?? ""}`)
    const stepsOf = (group: string) => model.nodes.filter((node) => node.group === group).map((node) => node.id)
    const paired = [...stepsOf("e"), ...stepsOf("g")]
    expect(paired.map((id) => [id, TestPicture.within(bandOf(id), boxIn(picture, `node:${id}`))])).toEqual(paired.map((id) => [id, true]))
    expect(stepsOf("f").map((id) => middleOf(picture, direction, id))).toEqual(stepsOf("f").map(() => middleOf(picture, direction, "c")))
    const [customer, carrier] = [boxIn(picture, "lane:customer"), boxIn(picture, "lane:carrier")]
    const bands = { x: customer.x, y: customer.y, width: carrier.x + carrier.width - customer.x, height: carrier.y + carrier.height - customer.y }
    expect(TestPicture.within(bands, boxIn(picture, "frame:f"))).toBe(true)
    const nodes = model.nodes.map((node) => node.id)
    for (const group of ["e", "f", "g"]) {
      const frame = boxIn(picture, `frame:${group}`)
      const own = stepsOf(group)
      expect([group, own.every((id) => TestPicture.within(frame, boxIn(picture, `node:${id}`))), nodes.filter((id) => !own.includes(id) && TestPicture.overlaps(frame, boxIn(picture, `node:${id}`)))]).toEqual([group, true, []])
    }
    expect([TestPicture.overlaps(boxIn(picture, "frame:e"), boxIn(picture, "frame:f")), TestPicture.overlaps(boxIn(picture, "frame:f"), boxIn(picture, "frame:g"))]).toEqual([false, false])
  })

  it.each(["right", "down"] as const)("draws a group across two lanes inside a group across three as the one around it is drawn, reading %s: what it holds in line, as in a group of one lane", (direction) => {
    // The shipping is across all three lanes, and the packing in it the shop's and the carrier's.
    const model = Swimlane.make({
      title: "Groups",
      layout: { type: "flow", direction },
      lanes: { customer: { label: "Customer" }, shop: { label: "Shop" }, carrier: { label: "Carrier" } },
      groups: { f: { label: "Shipping" }, h: { label: "Packing", group: "f" } },
      nodes: {
        a: { label: "Order", lane: "customer" },
        c: { label: "Pack", lane: "shop", group: "h" },
        d: { label: "Weigh", lane: "carrier", group: "h" },
        k: { label: "Sign", lane: "customer", group: "f" },
        b: { label: "Deliver", lane: "carrier" }
      },
      edges: [{ from: "a", to: "c" }, { from: "c", to: "d" }, { from: "d", to: "k" }, { from: "k", to: "b" }]
    } as never)
    expect(Swimlane.check(model)).toEqual([])
    const picture = Swimlane.type.draw(model)
    expect(Picture.problems(picture)).toEqual([])
    expect(middleOf(picture, direction, "d")).toBe(middleOf(picture, direction, "c"))
    expect([TestPicture.within(boxIn(picture, "frame:h"), boxIn(picture, "node:c")), TestPicture.within(boxIn(picture, "frame:h"), boxIn(picture, "node:d")), TestPicture.within(boxIn(picture, "frame:f"), boxIn(picture, "frame:h"))]).toEqual([true, true, true])
  })

  it.each(["right", "down"] as const)("draws two groups across the same two lanes in one rank side by side, reading %s, since no drawing can run both across the line between the bands there, each around its own steps and no other", (direction) => {
    // The order leads to both the packing and the returns, so they share a rank.
    const model = Swimlane.make({
      title: "Groups",
      layout: { type: "flow", direction },
      lanes: { customer: { label: "Customer" }, shop: { label: "Shop" } },
      groups: { g: { label: "Packing" }, h: { label: "Returns" } },
      nodes: {
        a: { label: "Order", lane: "customer" },
        x: { label: "Pack", lane: "shop", group: "g" },
        y: { label: "Sign", lane: "customer", group: "g" },
        p: { label: "Refund", lane: "customer", group: "h" },
        q: { label: "Restock", lane: "shop", group: "h" },
        b: { label: "Ship", lane: "shop" }
      },
      edges: [{ from: "a", to: "x" }, { from: "a", to: "p" }, { from: "x", to: "y" }, { from: "p", to: "q" }, { from: "y", to: "b" }, { from: "q", to: "b" }]
    } as never)
    expect(Swimlane.check(model)).toEqual([])
    const picture = Swimlane.type.draw(model)
    expect(Picture.problems(picture)).toEqual([])
    expect(TestPicture.overlaps(boxIn(picture, "frame:g"), boxIn(picture, "frame:h"))).toBe(false)
    const nodes = model.nodes.map((node) => node.id)
    for (const group of ["g", "h"]) {
      const frame = boxIn(picture, `frame:${group}`)
      const own = model.nodes.filter((node) => node.group === group).map((node) => node.id)
      expect([group, own.every((id) => TestPicture.within(frame, boxIn(picture, `node:${id}`))), nodes.filter((id) => !own.includes(id) && TestPicture.overlaps(frame, boxIn(picture, `node:${id}`)))]).toEqual([group, true, []])
    }
  })

  // A group in the customer's lane, with the order before it in that lane and the shipping after it in the shop's.
  type Centred = Readonly<{ name: string; label: string; held: Readonly<Record<string, string>>; edges: ReadonlyArray<readonly [string, string]>; customer?: string }>
  const long = "Packing and labelling the parcel"
  const CENTRED: ReadonlyArray<Centred> = [
    { name: "a line from above and a name wider than its step", label: long, held: { p: "Pack" }, edges: [["a", "p"], ["p", "b"]] },
    { name: "a line from above and a name half as wide as its step", label: "Packing up", held: { p: "Pack" }, edges: [["a", "p"], ["p", "b"]] },
    { name: "a line from above, in a lane whose title is wider than the group", label: "Packing", held: { p: "Pack" }, edges: [["a", "p"], ["p", "b"]], customer: "Customers of the shop, and their returns" },
    { name: "no line from above", label: long, held: { p: "Pack" }, edges: [["a", "b"], ["p", "b"]] },
    { name: "two steps one after the other", label: long, held: { p: "Pack", q: "Label" }, edges: [["a", "p"], ["p", "q"], ["q", "b"]] },
    { name: "two steps side by side", label: long, held: { p: "Pack", q: "Label" }, edges: [["a", "p"], ["a", "q"], ["p", "b"], ["q", "b"]] },
    // The line from the packing to the sealing skips the labelling, beside it.
    { name: "a line that skips a step", label: long, held: { p: "Pack", q: "Label", s: "Seal" }, edges: [["a", "p"], ["p", "q"], ["q", "s"], ["p", "s"], ["s", "b"]] }
  ]

  it.each(CENTRED.map((row) => [row.name, row] as const))("centres what a group in one lane holds in its frame reading down, with %s, a line from above straight into its step and clear of the group's name", (_, { label, held, edges, customer = "Customer" }) => {
    const model = Swimlane.make({
      title: "Groups",
      layout: { type: "flow", direction: "down" },
      lanes: { customer: { label: customer }, shop: { label: "Shop" } },
      groups: { g: { label } },
      nodes: {
        a: { label: "Order", lane: "customer" },
        ...Object.fromEntries(Object.entries(held).map(([id, words]) => [id, { label: words, lane: "customer", group: "g" }])),
        b: { label: "Ship", lane: "shop" }
      },
      edges: edges.map(([from, to]) => ({ from, to }))
    } as never)
    expect(Swimlane.check(model)).toEqual([])
    const picture = Swimlane.type.draw(model)
    expect(Picture.problems(picture).filter((problem) => problem.severity === "error")).toEqual([])
    const frame = boxIn(picture, "frame:g")
    const steps = Object.keys(held).map((id) => boxIn(picture, `node:${id}`))
    expect(steps.every((step) => TestPicture.within(frame, step))).toBe(true)
    // The middle across of what it holds is the frame's.
    const middle = (Math.min(...steps.map((step) => step.x)) + Math.max(...steps.map((step) => step.x + step.width))) / 2
    expect(Math.abs(middle - (frame.x + frame.width / 2))).toBeLessThan(0.5)
    const name = Mark.bounds(picture.marks.find((mark) => mark.id === "frame:g:label")!)
    const into = edges.filter(([from, to]) => from === "a" && to in held)
    for (const [from, to] of into) {
      const line = picture.marks.find((mark) => mark.id === `edge:${from}>${to}`)
      const points = line?.shape.type === "path"
        ? line.shape.segments.flatMap((segment) => {
          const values = segment.slice(1).filter((value): value is number => typeof value === "number")
          return values.flatMap((x, index) => (index % 2 === 0 ? [{ x, y: values[index + 1] ?? 0 }] : []))
        })
        : []
      // Straight down from the order into the one step it leads to in the group.
      if (into.length === 1) expect(Math.max(...points.map((point) => point.x)) - Math.min(...points.map((point) => point.x)), `${from} to ${to}`).toBeLessThan(0.01)
      // Where it crosses the frame's top, beside the group's name.
      const top = points.filter((point) => Math.abs(point.y - frame.y) < 0.5)
      expect([top.length > 0, top.every((point) => point.x < name.x || point.x > name.x + name.width)], `${from} to ${to}`).toEqual([true, true])
    }
  })

  it.each([
    ["a name wider than its step", "Packing and labelling the parcel", { x: "Pack" }],
    ["a name half as wide as its step", "Packing up", { x: "Pack" }],
    ["two steps in the first lane, one after the other", "Packing and labelling the parcel", { x: "Pack", w: "Wrap" }]
  ] as const)("puts the step of a group across two lanes that a line from above leads to in the middle of its own lane's part of the frame reading down, with %s: under the line, straight down into it and clear of the name, the second lane's band no wider", (_, label, first) => {
    // The order's line comes into the customer's packing, or passes the group to the shipping.
    const ids = Object.keys(first)
    const picture = (isInto: boolean) =>
      Swimlane.type.draw(Swimlane.make({
        title: "Groups",
        layout: { type: "flow", direction: "down" },
        lanes: { customer: { label: "Customer" }, shop: { label: "Shop" } },
        groups: { g: { label } },
        nodes: {
          a: { label: "Order", lane: "customer" },
          ...Object.fromEntries(Object.entries(first).map(([id, words]) => [id, { label: words, lane: "customer", group: "g" }])),
          y: { label: "Label", lane: "shop", group: "g" },
          b: { label: "Ship", lane: "shop" }
        },
        edges: [{ from: "a", to: isInto ? "x" : "b" }, ...ids.map((id, at) => ({ from: id, to: ids[at + 1] ?? "y" })), { from: "y", to: "b" }]
      } as never))
    const [into, past] = [picture(true), picture(false)]
    expect(Picture.problems(into).filter((problem) => problem.severity === "error")).toEqual([])
    const middle = (box: Mark.Box) => box.x + box.width / 2
    // Before, the step sat under the line's end beside the name, toward the line between the lanes: with the long
    // name, 85 to the side of the order above it.
    expect(Math.abs(middle(boxIn(into, "node:x")) - middle(boxIn(into, "node:a")))).toBeLessThan(0.01)
    const line = into.marks.find((mark) => mark.id === "edge:a>x")
    const xs = line?.shape.type === "path" ? line.shape.segments.flatMap((segment) => segment.slice(1).filter((value, index): value is number => typeof value === "number" && index % 2 === 0)) : []
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(0.01)
    const name = Mark.bounds(into.marks.find((mark) => mark.id === "frame:g:label")!)
    expect(xs.every((x) => x < name.x || x > name.x + name.width)).toBe(true)
    expect([...ids, "y"].every((id) => TestPicture.within(boxIn(into, "frame:g"), boxIn(into, `node:${id}`)))).toBe(true)
    expect(Math.round(boxIn(into, "lane:shop").width)).toBe(Math.round(boxIn(past, "lane:shop").width))
  })

  it.each(CENTRED.map((row) => [row.name, row] as const))("centres what a group holds in its frame reading right, with %s, where its name is wider than what it holds", (_, { label, held, edges, customer = "Customer" }) => {
    const model = Swimlane.make({
      title: "Groups",
      layout: { type: "flow", direction: "right" },
      lanes: { customer: { label: customer }, shop: { label: "Shop" } },
      groups: { g: { label } },
      nodes: {
        a: { label: "Order", lane: "customer" },
        ...Object.fromEntries(Object.entries(held).map(([id, words]) => [id, { label: words, lane: "customer", group: "g" }])),
        b: { label: "Ship", lane: "shop" }
      },
      edges: edges.map(([from, to]) => ({ from, to }))
    } as never)
    expect(Swimlane.check(model)).toEqual([])
    const picture = Swimlane.type.draw(model)
    expect(Picture.problems(picture).filter((problem) => problem.severity === "error")).toEqual([])
    const frame = boxIn(picture, "frame:g")
    const steps = Object.keys(held).map((id) => boxIn(picture, `node:${id}`))
    expect(steps.every((step) => TestPicture.within(frame, step))).toBe(true)
    // Along the flow, the middle of what it holds is the frame's, where the name is wider than it, and the frame is a
    // padding past it either side where it isn't. Before, what it held sat a padding past the frame's start, and the
    // name's room was all after it.
    const [first, last] = [Math.min(...steps.map((step) => step.x)), Math.max(...steps.map((step) => step.x + step.width))]
    const name = Mark.bounds(picture.marks.find((mark) => mark.id === "frame:g:label")!)
    if (name.width + 2 * FRAME_PADDING > last - first + 2 * FRAME_PADDING) expect(Math.abs((first + last) / 2 - (frame.x + frame.width / 2))).toBeLessThan(0.5)
    else expect([first - frame.x, frame.x + frame.width - last].map(Math.round)).toEqual([FRAME_PADDING, FRAME_PADDING])
  })

  it("draws a collapsed group's box in the band of the lane the nodes it holds are in, or across the bands of their lanes, as it draws the group open", () => {
    const one = drawn(
      { a: { label: "Order", lane: "customer" }, x: { label: "Pack", lane: "shop", group: "g" }, y: { label: "Wrap", lane: "shop", group: "g" }, b: { label: "Ship", lane: "customer" } },
      [{ from: "a", to: "g" }, { from: "x", to: "y" }, { from: "g", to: "b" }],
      true
    )
    expect(Picture.problems(one)).toEqual([])
    expect(["node:g", "node:g:behind:0"].map((id) => TestPicture.within(boxIn(one, "lane:shop"), boxIn(one, id)))).toEqual([true, true])
    expect(["node:a", "node:b"].map((id) => TestPicture.within(boxIn(one, "lane:customer"), boxIn(one, id)))).toEqual([true, true])
    const two = drawn(
      { a: { label: "Order", lane: "customer" }, x: { label: "Pack", lane: "shop", group: "g" }, y: { label: "Sign", lane: "customer", group: "g" }, b: { label: "Ship", lane: "shop" } },
      [{ from: "a", to: "g" }, { from: "x", to: "y" }, { from: "g", to: "b" }],
      true
    )
    const [customer, shop, box] = [boxIn(two, "lane:customer"), boxIn(two, "lane:shop"), boxIn(two, "node:g")]
    expect(Picture.problems(two)).toEqual([])
    expect([TestPicture.within({ ...customer, height: shop.y + shop.height - customer.y }, box), box.y < customer.y + customer.height, box.y + box.height > shop.y]).toEqual([true, true, true])
  })
})
