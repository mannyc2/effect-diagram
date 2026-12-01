/**
 * Every type's problems say where, in the model as it is written, the part each is about is, so a reader finds the
 * part there in the diagram's text and a fix edits it there. A type that draws its model as a graph finds some of
 * its problems on the graph, whose parts are numbered as the graph has them, and says each at the part of the model
 * that the graph's part came from.
 */
import { describe, expect, it } from "@effect/vitest"
import { JsonPatch, Result, type Schema } from "effect"
import { readdirSync } from "node:fs"
import { Problem as Problems, Type } from "effect-diagram"
import { Flowchart } from "effect-diagram/types"
import { corpus, mutations } from "./harness.ts"
import { grammarOf as grammarNamed } from "./reading.ts"

type Diagram = Flowchart.Model
type Problem = Problems.Problem

const ENDING = "-docs.json"

/** The corpus's files, each named for the type its examples are of, and the grammar of each. */
const NAMED: Readonly<Record<string, string>> = { git: "gitGraph", quadrant: "quadrantChart", treeview: "treeView" }
const names = readdirSync(new URL("./corpus/", import.meta.url))
  .filter((name) => name.endsWith(ENDING))
  .map((name) => name.slice(0, -ENDING.length))
  .sort()
const grammarOf = (name: string) => grammarNamed(NAMED[name] ?? name)

/** Whether a path names a part of the model: each item and key it steps through is there, but for a last key, which a fix may add. */
const resolves = (model: unknown, path: string): boolean => {
  const steps = Problems.stepsOf(path)
  let at: unknown = model
  for (const [index, step] of steps.entries()) {
    if (typeof step === "number") {
      if (!Array.isArray(at) || step >= at.length) return false
      at = at[step]
    } else {
      if (typeof at !== "object" || at === null || Array.isArray(at)) return false
      if (!(step in at) && index < steps.length - 1) return false
      at = Reflect.get(at, step)
    }
  }
  return true
}

/** The value a path names in a model, or nothing where it names none. */
const valueAt = (model: unknown, path: string): unknown =>
  Problems.stepsOf(path).reduce<unknown>((at, step) => (typeof at === "object" && at !== null ? Reflect.get(at, step) : undefined), model)

/**
 * Whether a flowchart's problem is at the part it's about, not only at a part: the node or the group at its path
 * is the one whose id its words quote, and the line there the one whose two ends they quote, or the words at its
 * path are the ones its words quote, as a dotted label's are. A problem at no node, group or line, as at a lane or a
 * layout's key, is left to the sweep of paths that resolve.
 */
const atItsPart = (model: Diagram, problem: Problem): boolean => {
  const found = /^(nodes|groups|edges)\[(\d+)\]/.exec(problem.path)
  if (found === null) return true
  const quotes = (text: unknown): boolean => typeof text === "string" && problem.what.includes(`"${text}"`)
  if (problem.path !== found[0] && quotes(valueAt(model, problem.path))) return true
  const at = Number(found[2])
  if (found[1] === "edges") {
    const edge = model.edges[at]
    return edge !== undefined && quotes(edge.from) && quotes(edge.to)
  }
  const part = found[1] === "nodes" ? model.nodes[at] : (model.groups ?? [])[at]
  return part !== undefined && quotes(part.id)
}

/** Each problem as its code and its path. */
const codesOf = (problems: ReadonlyArray<Problem>): ReadonlyArray<string> => problems.map((problem) => `${problem.code} ${problem.path}`)

/** What each problem a type finds in a model is and where it says it is. */
const said = (name: string, text: string): ReadonlyArray<readonly [string, string]> => {
  const grammar = grammarOf(name)
  return Type.problems(grammar.type, Result.getOrThrow(grammar.decode(text))).map((problem) => [problem.code, problem.path] as const)
}

// Two relations each way between the shop and the till: their lines run side by side, too close for both their words.
// It was C4's dynamic example, whose third relation's words sat on an element until the grid looked for a spot by the
// room of its words as drawn, wrapped onto two lines.
const C4_BOTH_WAYS = `C4Context
  Person(c, "Clerk")
  System(a, "Shop")
  System(b, "Till")
  Rel(c, a, "Uses")
  Rel(a, b, "Sends orders to")
  Rel(b, a, "Sends receipts to")
`

/** Each problem a type finds in its corpus's examples and 30 mutations of each, in a page's room and a phone's, with the model and the text it was found in. */
const swept = new Map<string, ReadonlyArray<Readonly<{ model: unknown; problem: Problem; text: string }>>>()
const sweepOf = (name: string): ReadonlyArray<Readonly<{ model: unknown; problem: Problem; text: string }>> => {
  const known = swept.get(name)
  if (known !== undefined) return known
  const grammar = grammarOf(name)
  const found = corpus(name).flatMap((text, index) =>
    [text, ...mutations(text, 3 + index * 7919, 30)].flatMap((variant) => {
      const read = grammar.decode(variant)
      if (Result.isFailure(read)) return []
      return [undefined, { room: 390 }].flatMap((options) => Type.problems(grammar.type, read.success, options).map((problem) => ({ model: read.success, problem, text: variant })))
    })
  )
  swept.set(name, found)
  return found
}

describe("a type's problems", () => {
  // A type's case draws its examples and their mutations twice, a few hundred pictures, and a C4 diagram is laid out
  // up to five times for one, so a case can take ten seconds of a processor, and longer beside other work.
  it.each(names)("%s names, at each problem, a part of the model it was given, for its examples and their mutations, in a page's room and a phone's", (name) => {
    const astray = sweepOf(name).flatMap(({ model, problem, text }) =>
      [
        ...(resolves(model, problem.path) ? [] : [`${problem.code} at ${problem.path} in ${JSON.stringify(text)}`]),
        // A change applies to the model it was found in: Effect's JsonPatch finds every step but a last key it adds.
        ...(problem.change === undefined || Result.isSuccess(Result.try(() => JsonPatch.apply([problem.change!], model as Schema.Json))) ? [] : [`${problem.code}'s change at ${problem.change.path} in ${JSON.stringify(text)}`])
      ]
    )
    expect(astray.slice(0, 5)).toEqual([])
  }, 300_000)

  it("finds enough problems in the types' examples for their paths to say something", () => {
    expect(names.reduce((sum, name) => sum + sweepOf(name).length, 0)).toBeGreaterThan(1500)
  }, 300_000)

  it.each([
    ["a block's line too short for its words, at its link", "block", "block\n  A-- \"X\" -->B\n", [["short-line", "links[0]"]]],
    ["a C4 relation's words on another's, at the relation", "c4", C4_BOTH_WAYS, [["short-line", "relations[2]"], ["labels-overlap", "relations[2]"]]],
    // The flowchart draws a group with nothing in it as a box, which no line reaches, and says it once, as Check.all did:
    // the group is empty, not a node with no edges.
    ["a flowchart's group with nothing in it and no line, once, at the group", "flowchart", "flowchart LR\n  a --> b\n  c\n  subgraph s\n  end\n", [["empty-group", "groups[0]"], ["orphan-node", "nodes[2]"]]],
    ["a flowchart's collapsed group with nothing in it and no line, once, at the group", "flowchart", "flowchart LR\n  a --> b\n  subgraph s\n  end\n  s@{ view: collapsed }\n", [["empty-group", "groups[0]"]]],
    ["a flowchart's group with nothing in it inside a group, and no line, once, at the group", "flowchart", "flowchart LR\n  a --> b\n  subgraph o\n    subgraph s\n    end\n  end\n", [["empty-group", "groups[1]"]]]
  ] as const)("says %s, and not at the part of the graph it is drawn as", (_, name, text, expected) => {
    expect(said(name, text)).toEqual(expected)
  })

  it("says a flowchart's node that comes after a collapsed group's at its own place, and the collapsed group at the group", () => {
    // Drawn, b is inside g and left out, g is a box after the nodes, and c is the second node.
    const diagram: Diagram = {
      title: "t",
      nodes: [{ id: "a", label: "a" }, { id: "b", label: "b", group: "g" }, { id: "c", label: "c" }, { id: "d", label: "d" }],
      edges: [{ from: "a", to: "d" }],
      groups: [{ id: "g", label: "g", collapsed: true }]
    }
    expect(Type.problems(Flowchart.type, diagram).map((problem) => [problem.code, problem.path, problem.what])).toEqual([
      ["orphan-node", "nodes[2]", "\"c\" has no edges"],
      ["orphan-node", "groups[0]", "\"g\" has no edges"]
    ])
  })

  it("says a flowchart's line its drawing runs under a box at the line, after a line inside a collapsed group that isn't drawn", () => {
    // Drawn, x and y are inside g and left out, and so is the line between them, so a to b is the first line, and c is the third node.
    const diagram: Diagram = {
      title: "t",
      nodes: [{ id: "x", label: "x", group: "g" }, { id: "y", label: "y", group: "g" }, { id: "a", label: "a" }, { id: "b", label: "b" }, { id: "c", label: "c" }],
      edges: [{ from: "x", to: "y" }, { from: "a", to: "b" }, { from: "c", to: "g" }],
      groups: [{ id: "g", label: "g", collapsed: true }],
      layout: { type: "pinned", at: { a: { x: 100, y: 60 }, c: { x: 300, y: 60 }, b: { x: 500, y: 60 }, g: { x: 300, y: 300 } } }
    }
    expect(Type.problems(Flowchart.type, diagram).map((problem) => [problem.code, problem.path, problem.what])).toEqual([
      ["apart", "nodes[4]", "\"c\" and \"g\" connect to each other and to none of the rest"],
      ["crosses-node", "edges[1]", "The line from \"a\" to \"b\" runs under \"c\""]
    ])
  })

  it.each(["flowchart", "swimlane"])("says each of a %s's problems at the part it's about, the one whose id, ends or words its words quote, for its examples and their mutations, in a page's room and a phone's", (name) => {
    const astray = sweepOf(name).flatMap(({ model, problem, text }) => (atItsPart(model as Diagram, problem) ? [] : [`${problem.code} at ${problem.path}, "${problem.what}", in ${JSON.stringify(text)}`]))
    expect(astray.slice(0, 5)).toEqual([])
  }, 300_000)
})

describe("what a flowchart's parts say", () => {
  // A group in a lane with nothing in it, one in a lane no lane has, one that holds a node and names a lane too, and
  // one that holds only a group, with nothing in it, and names a lane too. The flowchart draws a group with nothing
  // in it as a box after the nodes, and closes up the other groups.
  const lanes: Diagram = {
    title: "Groups",
    lanes: [{ id: "pay" }, { id: "enter" }],
    groups: [{ id: "empty", lane: "pay" }, { id: "lost", lane: "payy" }, { id: "full", lane: "enter" }, { id: "outer", lane: "pay" }, { id: "inner", group: "outer" }],
    nodes: [{ id: "a", label: "A", lane: "pay", group: "full" }],
    edges: []
  }

  it("says a group's lane that no lane has, a group's lane that isn't read and each group with nothing in it at the group, as the model's check says them, wherever the flowchart draws the group", () => {
    // What the model's check said of the diagram, which the flowchart's rule and its check say.
    const expected = ["missing-lane groups[1].lane", "unread-lane groups[2].lane", "unread-lane groups[3].lane", "empty-group groups[0]", "empty-group groups[1]", "empty-group groups[4]"]
    expect([codesOf(Flowchart.rule(lanes)), codesOf(Flowchart.check(lanes))]).toEqual([expected, expected])
    // With the model's check's change, at the group's lane.
    expect(Flowchart.check(lanes)[0]?.change).toEqual(Problems.set("groups[1].lane", "pay"))
    expect(Flowchart.check(lanes).filter((problem) => !atItsPart(lanes, problem))).toEqual([])
  })

  it("says a group with nothing in it, on a pinned layout, at the group, as the model's check says it, with words that say the flowchart draws it as a box, and asks for the pin of that box", () => {
    const money: Diagram = { title: "Money", nodes: [{ id: "akram", label: "Akram" }], edges: [], groups: [{ id: "money" }], layout: { type: "pinned", at: { akram: { x: 300, y: 120 } } } }
    expect([codesOf(Flowchart.rule(money)), codesOf(Flowchart.check(money))]).toEqual([["empty-group groups[0]"], ["empty-group groups[0]", "no-pin layout.at.money"]])
    expect(Flowchart.check(money).filter((problem) => !atItsPart(money, problem))).toEqual([])
    // Its words say what the flowchart draws, a box, where the model's check, which draws nothing, said a frame.
    const box = "The flowchart draws it as a box, as it draws a node"
    expect([Flowchart.rule(money)[0]?.why, Flowchart.check(money)[0]?.why]).toEqual([box, box])
    // One with a node's id is refused at its id, once, as a group drawn any other way is.
    const named: Diagram = { title: "Money", nodes: [{ id: "akram", label: "Akram" }], edges: [], groups: [{ id: "akram" }] }
    expect(codesOf(Flowchart.rule(named))).toEqual(["duplicate-id groups[0].id", "empty-group groups[0]"])
  })

  it("says a group with nothing in it inside a collapsed group with words that say it isn't drawn, since the collapsed group's box stands in its place", () => {
    const folded: Diagram = {
      title: "Folded",
      nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
      edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }],
      groups: [{ id: "c", label: "Returns", collapsed: true }, { id: "e", label: "Refund", group: "c" }]
    }
    expect(Flowchart.check(folded).map((problem) => [problem.code, problem.path, problem.why])).toEqual([
      ["empty-group", "groups[1]", "It isn't drawn: the collapsed group \"c\" around it is drawn as one box"]
    ])
  })

  it("refuses a group with a node's id wherever the flowchart draws the group, as a frame, a collapsed box or an empty box, since a line to that id could end at either", () => {
    // `a --> g` runs to the node g, and the group g is drawn too: as a frame around x, as a box in its place, or as a box with nothing in it.
    const framed: Diagram = {
      title: "Shared",
      nodes: [{ id: "a", label: "A" }, { id: "g", label: "G" }, { id: "x", label: "X", group: "g" }],
      edges: [{ from: "a", to: "g" }, { from: "a", to: "x" }],
      groups: [{ id: "g", label: "Group" }]
    }
    const collapsed: Diagram = { ...framed, groups: [{ id: "g", label: "Group", collapsed: true }] }
    const empty: Diagram = { ...framed, nodes: framed.nodes.slice(0, 2), edges: framed.edges.slice(0, 1) }
    expect([framed, collapsed, empty].map((diagram) => codesOf(Flowchart.check(diagram)))).toEqual([
      ["duplicate-id groups[0].id"],
      ["duplicate-id groups[0].id"],
      ["duplicate-id groups[0].id", "empty-group groups[0]"]
    ])
    expect(Flowchart.check(framed).map((problem) => [problem.severity, problem.what])).toEqual([["error", "A node and a group have the id \"g\""]])
    expect(Flowchart.check(framed).filter((problem) => !atItsPart(framed, problem))).toEqual([])
  })

  it("says what each part inside a collapsed group says, which the flowchart doesn't draw, as the model's check says it, and refuses a node there with the id of a node outside, which the drawing leaves out with it", () => {
    // A refund with no label, in a lane no lane has, of a kind `kinds` doesn't have, and a line to the slip with dotted words, in a collapsed group that names a lane too.
    const folded: Diagram = {
      title: "Returns",
      lanes: [{ id: "customer" }, { id: "shop" }],
      kinds: [{ id: "parcel", label: "Parcel" }],
      groups: [{ id: "returns", label: "Returns", lane: "shop", collapsed: true }],
      nodes: [{ id: "order", label: "Order", lane: "customer" }, { id: "refund", label: "", lane: "shopp", kind: "parcl", group: "returns" }, { id: "slip", label: "Slip", lane: "shop", group: "returns" }],
      edges: [{ from: "order", to: "returns" }, { from: "refund", to: "slip", label: "Refund · Slip" }]
    }
    const expected = ["missing-lane nodes[1].lane", "unread-lane groups[0].lane", "empty-label nodes[1].label", "dotted-words edges[1].label", "unknown-kind nodes[1].kind"]
    // The model's check said these, and `missing-node edges[0].to` before them, since it read no line to a group, which the flowchart draws.
    expect([codesOf(Flowchart.rule(folded)), codesOf(Flowchart.check(folded))]).toEqual([expected, expected])
    expect(Flowchart.check(folded).filter((problem) => !atItsPart(folded, problem))).toEqual([])
    // A slip outside the group with the id of the slip inside it, which the drawing leaves out with the slip inside.
    const again: Diagram = {
      title: "Returns",
      groups: [{ id: "returns", label: "Returns", collapsed: true }],
      nodes: [{ id: "order", label: "Order" }, { id: "slip", label: "Slip", group: "returns" }, { id: "slip", label: "Slip again" }],
      edges: [{ from: "order", to: "returns" }, { from: "order", to: "slip" }]
    }
    expect(codesOf(Flowchart.check(again))).toEqual(["duplicate-id nodes[2].id"])
  })

  it("says a loop and two lines of one name inside a collapsed group, which the flowchart doesn't draw, as it says them with the group open", () => {
    // x and y are in g, which the flowchart draws open, around them, or collapsed, as a box with their lines left out.
    const open = (edges: Diagram["edges"]): Diagram => ({
      title: "Folded",
      nodes: [{ id: "a", label: "A" }, { id: "x", label: "X", group: "g" }, { id: "y", label: "Y", group: "g" }],
      edges,
      groups: [{ id: "g", label: "G" }]
    })
    const shut = (diagram: Diagram): Diagram => ({ ...diagram, groups: [{ id: "g", label: "G", collapsed: true }] })
    const reach = [{ from: "a", to: "x" }, { from: "a", to: "y" }]
    const cases = [
      // A loop on x, and two lines named e, both inside g.
      open([...reach, { from: "x", to: "x" }]),
      open([...reach, { id: "e", from: "x", to: "y" }, { id: "e", from: "y", to: "x" }]),
      // A line named e drawn, to the box, and one inside, after it and before it.
      open([{ id: "e", from: "a", to: "x" }, { id: "e", from: "x", to: "y" }, { from: "a", to: "y" }]),
      open([{ id: "e", from: "x", to: "y" }, { id: "e", from: "a", to: "x" }, { from: "a", to: "y" }]),
      // One inside, then two drawn: each drawn one is said once, the second as the diagram placed says it.
      open([{ id: "e", from: "x", to: "y" }, { id: "e", from: "a", to: "x" }, { id: "e", from: "a", to: "y" }])
    ]
    const sorted = (diagram: Diagram): ReadonlyArray<string> => [...codesOf(Flowchart.check(diagram))].sort()
    expect(cases.map((diagram) => sorted(shut(diagram)))).toEqual([
      ["self-edge edges[2]"],
      ["duplicate-edge-id edges[3].id"],
      ["duplicate-edge-id edges[1].id"],
      ["duplicate-edge-id edges[1].id"],
      ["duplicate-edge-id edges[1].id", "duplicate-edge-id edges[2].id"]
    ])
    expect(cases.map((diagram) => sorted(shut(diagram)))).toEqual(cases.map(sorted))
  })

  it("says a step about a node inside a collapsed group is about a node the group's box stands for, and asks for the group, where a step about no node is missing one", () => {
    // x is in h, inside g, which is collapsed: the drawing has one box for g, where x, y and h would be. A step names
    // nodes, so one about the group h is about no node, as it is with g open.
    const folded: Diagram = {
      title: "Folded",
      nodes: [{ id: "a", label: "A" }, { id: "x", label: "X", group: "h" }, { id: "y", label: "Y", group: "g" }],
      edges: [{ from: "a", to: "x" }, { from: "a", to: "y" }],
      groups: [{ id: "g", label: "G", collapsed: true }, { id: "h", label: "H", group: "g" }],
      steps: [{ nodes: ["a"], note: "Start" }, { nodes: ["x", "zz", "h"], note: "Inside" }]
    }
    expect(codesOf(Flowchart.check(folded))).toEqual(["collapsed-node steps[1].nodes[0]", "missing-node steps[1].nodes[1]", "missing-node steps[1].nodes[2]"])
    const [step] = Flowchart.check(folded)
    expect([step?.severity, step?.what, step?.change]).toEqual(["error", "Step 2 is about \"x\", which the collapsed group \"g\" holds", Problems.set("steps[1].nodes[0]", "g")])
    // Its change is a step about the group's box, which the flowchart draws.
    const mended: Diagram = { ...folded, steps: [{ nodes: ["a"], note: "Start" }, { nodes: ["g"], note: "Inside" }] }
    expect(codesOf(Flowchart.check(mended))).toEqual([])
  })

  it("says what the model's check said of each of the flowchart's and the swimlane's examples, but a line to a group, which the flowchart draws", () => {
    // Each example the rule finds a problem in, and the ends of its lines that name a group, which the model's check
    // said had no node and the rule draws.
    const said = ["flowchart", "swimlane"].flatMap((name) =>
      corpus(name).flatMap((text, index) => {
        const read = grammarOf(name).decode(text)
        if (Result.isFailure(read)) return []
        const model: Diagram = read.success
        const groups = new Set((model.groups ?? []).map((group) => group.id))
        const toGroups = model.edges.flatMap((edge) => [edge.from, edge.to]).filter((end) => groups.has(end)).length
        const found = codesOf(Flowchart.rule(model))
        return found.length === 0 && toGroups === 0 ? [] : [`${name} example ${index}: ${found.join(", ")}${toGroups === 0 ? "" : `${found.length === 0 ? "" : ", "}${toGroups} ends at a group`}`]
      })
    )
    // The model's check said the same of each example, with a missing node for each end at a group.
    expect(said).toEqual([
      "flowchart example 96: apart nodes[3]",
      "flowchart example 98: 5 ends at a group",
      "flowchart example 99: 4 ends at a group",
      "flowchart example 100: 1 ends at a group",
      "flowchart example 101: 2 ends at a group",
      "flowchart example 102: apart nodes[2]"
    ])
  })
})
