// One check per type (REDESIGN.md at f57f40e5a, step 8): a flowchart a drag keeps is one the flowchart type draws, and one a
// page's board takes is one the study app's gate passes, so neither refuses what the type passes, as each did when
// it checked with the core's own rule.
import { describe, expect, it, layer } from "@effect/vitest"
import { Effect, Result } from "effect"
import { RpcTest } from "effect/rpc"
import * as Root from "effect-diagram"
import { Picture as PictureOps, Problem } from "effect-diagram"
import { Handlers } from "effect-diagram/cli"
import { Drag } from "effect-diagram/drag"
import { LabelsBank, Ptr, Where } from "effect-diagram/examples"
import { Diagrams } from "effect-diagram/cli/mcp"
import { Mermaid } from "effect-diagram/mermaid"
import * as Types from "effect-diagram/types"
import { Flowchart } from "effect-diagram/types"
import { corpus } from "../harness.ts"

/** The drag a page gives a flowchart: its own moves and its Schema's, each state it keeps one its type's check passes. */
const DRAG = Drag.of(Flowchart)

/** A flowchart as a drag walks it: drawn with each part it can move pressable, and the check every state it keeps passes. */
const subjectOf = (diagram: Flowchart.Model) => Drag.subject(DRAG, diagram)

/** The contract's client, answered as the command line answers it. */
const client = RpcTest.makeClient(Diagrams, { flatten: true })

const decode = (text: string): Flowchart.Model => Result.getOrThrow(Mermaid.Flowchart.decode(text))

/** A box with a line back to itself, which the flowchart type draws as a loop beside the box. */
const LOOP_TEXT = "flowchart LR\n  a[Ask] --> a\n  a --> b[Done]"
const SELF_LOOP = decode(LOOP_TEXT)

/** Whether the flowchart type draws the diagram: its check finds no error. */
const draws = (diagram: Flowchart.Model): boolean => Problem.errors(Flowchart.type.check(diagram)).length === 0

/** Every state a drag of one part can leave, unchecked: each node's orders, lanes, bands and groups, and each line's ends and places. */
const listed = (diagram: Flowchart.Model): ReadonlyArray<Flowchart.Model> => [
  ...diagram.nodes.flatMap((_, index) => DRAG.moves(diagram, ["nodes", index]).states.map((moved) => moved.state)),
  ...diagram.edges.flatMap((_, index) => DRAG.moves(diagram, ["edges", index]).states.map((moved) => moved.state))
]

describe("a flowchart with a self-loop", () => {
  it("the flowchart type draws", () => {
    expect(draws(SELF_LOOP)).toBe(true)
  })

  it("is a state a drag keeps, and a drag moves its nodes", () => {
    expect(subjectOf(SELF_LOOP).check?.(SELF_LOOP)).toBe(true)
    // The second box, held, goes before the first: the one order of the two besides the diagram as it stands.
    expect(DRAG.moves(SELF_LOOP, ["nodes", 1]).states.map((moved) => moved.state.nodes.map((node) => node.id))).toEqual([["b", "a"]])
  })

  it("is drawn by a drag's drawer, both its boxes", () => {
    const picture = subjectOf(SELF_LOOP).draw(SELF_LOOP)
    expect(PictureOps.find(picture, "node:a")).toBeDefined()
    expect(PictureOps.find(picture, "node:b")).toBeDefined()
  })
})

describe("a drag and the flowchart type", () => {
  it("agree on each of Mermaid's documented flowcharts: a drag keeps exactly those the type draws", () => {
    const texts = corpus("flowchart")
    expect(texts.length).toBeGreaterThan(100)
    for (const text of texts) {
      const read = Mermaid.Flowchart.decode(text)
      if (Result.isSuccess(read)) expect(subjectOf(read.success).check?.(read.success), text).toBe(draws(read.success))
    }
  })

  it("keep only states the type draws, from a self-loop, a subgraph and kace's own flowcharts", () => {
    const subgraph = decode("flowchart LR\n  subgraph s[Stage]\n    a[Ask] --> b[Check]\n  end\n  x[Start] --> s\n  s --> y[End]")
    for (const diagram of [SELF_LOOP, subgraph, Ptr.feeds, LabelsBank.links, LabelsBank.flowing, Where.everyRecord]) {
      const check = subjectOf(diagram).check
      const kept = listed(diagram).filter((state) => check?.(state) === true)
      expect(kept.length, diagram.title).toBeGreaterThan(0)
      expect(kept.filter((state) => !draws(state)).length, diagram.title).toBe(0)
    }
  })
})

describe("a flowchart a reader or a person gave, checked for a page's board", () => {
  it("passes with a self-loop, as the checked diagram a board takes", () => {
    const checked = Flowchart.checked(SELF_LOOP)
    expect(Result.isSuccess(checked) ? checked.success : checked.failure.message).toBe(SELF_LOOP)
  })

  it("refuses one it can't draw, saying why", () => {
    const checked = Flowchart.checked({ ...SELF_LOOP, edges: [...SELF_LOOP.edges, { from: "b", to: "c" }] })
    expect(Result.isFailure(checked) ? checked.failure.problems.map((problem) => `${problem.code} ${problem.path}`) : []).toEqual(["missing-node edges[2].to"])
  })
})

layer(Handlers)("a flowchart a reader or a person gave, checked by the command line", (it) => {
  it.effect("passes exactly what the study app's gate, the command line's check, passes, on the self-loop and each of Mermaid's documented flowcharts", () =>
    Effect.gen(function*() {
      const ask = yield* client
      const texts = [LOOP_TEXT, ...corpus("flowchart")]
      for (const text of texts) {
        // The page reads a block with Mermaid's flowchart reader, and the gate reads the file it's in.
        const read = Mermaid.Flowchart.decode(text)
        const checked = yield* ask("check", { text, format: "mermaid" })
        expect(Result.isSuccess(read) && checked.type === "flowchart", text).toBe(true)
        if (Result.isFailure(read)) continue
        expect(Result.isSuccess(Flowchart.checked(read.success)), text).toBe(Problem.errors(checked.problems).length === 0)
      }
    }))
})

describe("the core's checks", () => {
  it("give no check of a flowchart beside its own: no namespace the root or effect-diagram/types gives has a `diagram` for a page to check one with", () => {
    const namespaces = [...Object.entries(Root), ...Object.entries(Types)].filter(([, value]) => typeof value === "object" && value !== null)
    expect(namespaces.length).toBeGreaterThan(30)
    expect(namespaces.filter(([, value]) => "diagram" in value).map(([name]) => name)).toEqual([])
  })
})
