import { describe, expect, it } from "@effect/vitest"
import { Result, Schema } from "effect"
import { Type } from "effect-diagram"
import { Flowchart } from "effect-diagram/types"

const shipping = () =>
  Flowchart.make({
    title: "Typed",
    lanes: { pay: { label: "Pay" }, enter: { label: "Enter" } },
    layout: { type: "columns", widths: { enter: 200 }, sizes: { usps: { height: 80 } } },
    nodes: {
      shipper: { label: "Shipper", lane: "pay" },
      usps: { label: "USPS", lane: "enter" }
    },
    edges: [{ from: "shipper", to: "usps", label: "pays" }],
    route: true,
    steps: [{ nodes: ["shipper"], lane: "pay", note: "The shipper pays for the label." }]
  })

describe("make", () => {
  it("turns the nodes and lanes objects into lists with ids, in the order written", () => {
    expect(shipping().nodes.map((node) => node.id)).toEqual(["shipper", "usps"])
    expect(shipping().nodes[1]).toEqual({ id: "usps", label: "USPS", lane: "enter" })
    expect(shipping().lanes).toEqual([{ id: "pay", label: "Pay" }, { id: "enter", label: "Enter" }])
  })

  it("gives a group with nothing in it the lane it names, by the lane's id", () => {
    const returns = Flowchart.make({ title: "Typed", lanes: { pay: {} }, groups: { returns: { label: "Returns", lane: "pay" } }, nodes: { shipper: { label: "Shipper", lane: "pay" } } })
    expect(returns.groups).toEqual([{ id: "returns", label: "Returns", lane: "pay" }])
  })

  it("keeps where and how big a node is in the layout, out of the nodes", () => {
    expect(shipping().layout).toEqual({ type: "columns", widths: { enter: 200 }, sizes: { usps: { height: 80 } } })
  })

  it("rejects an id or lane the diagram doesn't have, before it runs", () => {
    const misspelled = () => [
      Flowchart.make({
        title: "Typed",
        layout: { type: "pinned", at: { shipper: { x: 120, y: 60 } } },
        nodes: { shipper: { label: "Shipper" } },
        // @ts-expect-error -- "shiper" is no node's id
        edges: [{ from: "shiper", to: "shipper" }]
      }),
      Flowchart.make({
        title: "Typed",
        lanes: { pay: {} },
        // @ts-expect-error -- "payy" is no lane's id
        nodes: { shipper: { label: "Shipper", lane: "payy" } }
      }),
      Flowchart.make({
        title: "Typed",
        lanes: { pay: {} },
        // @ts-expect-error -- "payy" is no lane's id
        groups: { returns: { lane: "payy" } },
        nodes: { shipper: { label: "Shipper", lane: "pay" } }
      }),
      Flowchart.make({
        title: "Typed",
        nodes: { shipper: { label: "Shipper" } },
        // @ts-expect-error -- "usps" is no node's id
        steps: [{ nodes: ["usps"], note: "USPS takes it." }]
      }),
      Flowchart.make({
        title: "Typed",
        lanes: { pay: {} },
        nodes: { shipper: { label: "Shipper", lane: "pay" } },
        route: true,
        // @ts-expect-error -- "payy" is no lane's id
        steps: [{ nodes: ["shipper"], lane: "payy", note: "The shipper pays." }]
      }),
      Flowchart.make({
        title: "Typed",
        nodes: { shipper: { label: "Shipper" }, usps: { label: "USPS" } },
        // @ts-expect-error -- a pinned layout needs a pin for every node
        layout: { type: "pinned", at: { shipper: { x: 120, y: 60 } } }
      }),
      Flowchart.make({
        title: "Typed",
        lanes: { pay: {} },
        nodes: { shipper: { label: "Shipper", lane: "pay" } },
        // @ts-expect-error -- "shiper" is no node's id
        layout: { type: "columns", rows: { shiper: 1 } }
      })
    ]
    expect(misspelled).toBeTypeOf("function")
  })

  it("rejects what else Check would find that a type can say, before it runs", () => {
    const wrong = () => [
      Flowchart.make({
        title: "Typed",
        // @ts-expect-error -- a group can't sit inside itself
        groups: { money: { label: "Money", group: "money" } },
        nodes: { bank: { label: "Bank", group: "money" } }
      }),
      Flowchart.make({
        title: "Typed",
        nodes: { shipper: { label: "Shipper" } },
        // @ts-expect-error -- a columns layout needs lanes to be its columns
        layout: { type: "columns" }
      }),
      Flowchart.make({
        title: "Typed",
        lanes: { pay: {} },
        bands: { site: { label: "Site" } },
        nodes: { shipper: { label: "Shipper", lane: "pay", band: "site" } },
        // @ts-expect-error -- only a columns layout draws bands
        layout: { type: "flow" }
      }),
      // @ts-expect-error -- bands need their columns layout given outright
      Flowchart.make({
        title: "Typed",
        lanes: { pay: {} },
        bands: { site: { label: "Site" } },
        nodes: { shipper: { label: "Shipper", lane: "pay", band: "site" } }
      }),
      Flowchart.make({
        title: "Typed",
        nodes: { shipper: { label: "Shipper" }, usps: { label: "USPS" } },
        route: true,
        // @ts-expect-error -- a route's step is about one node
        steps: [{ nodes: ["shipper", "usps"], note: "Both." }]
      }),
      // @ts-expect-error -- a route needs a step at least
      Flowchart.make({
        title: "Typed",
        nodes: { shipper: { label: "Shipper" } },
        route: true
      })
    ]
    expect(wrong).toBeTypeOf("function")
  })

  it("still takes the same diagrams written right", () => {
    const right = [
      Flowchart.make({
        title: "Typed",
        groups: { money: { label: "Money" }, cash: { label: "Cash", group: "money" } },
        nodes: { bank: { label: "Bank", group: "cash" } }
      }),
      Flowchart.make({
        title: "Typed",
        lanes: { pay: {} },
        bands: { site: { label: "Site" } },
        nodes: { shipper: { label: "Shipper", lane: "pay", band: "site" } },
        layout: { type: "columns", bandWidth: 120 }
      }),
      Flowchart.make({
        title: "Typed",
        nodes: { shipper: { label: "Shipper" }, usps: { label: "USPS" } },
        steps: [{ nodes: ["shipper", "usps"], note: "Both, walked as one step." }]
      })
    ]
    expect(right.map((diagram) => diagram.nodes.length)).toEqual([1, 1, 2])
  })
})

describe("a checked diagram", () => {
  it("is drawn with no Result to unwrap, the same as Type.render draws it", () => {
    const checked = Result.getOrThrow(Flowchart.checked(shipping()))
    expect(Type.still(Flowchart.type, checked)).toEqual(Result.getOrThrow(Type.render(Flowchart.type, shipping())))
  })
})

describe("the flowchart's JSON Schema", () => {
  it("carries the words an agent needs to write a diagram, as the MCP server's `schema` tool gives it", () => {
    const text = JSON.stringify(Schema.toJsonSchemaDocument(Flowchart.Model))
    expect(text).toContain("Never two facts joined by a dot")
    expect(text).toContain("The id of the last lane the node stretches across")
    expect(text).toContain("with no place or size in any of them")
  })
})
