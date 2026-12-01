import { describe, expect, it } from "@effect/vitest"
import { LabelsBank, Where } from "effect-diagram/examples"
import { Flowchart } from "effect-diagram/types"
import { permitAtBmeu } from "./repeats.ts"

/** A diagram in words, as its type says it under its drawing and to a screen reader. */
const markdownOf = (diagram: Flowchart.Model): string => Flowchart.describe(diagram)

/** The lines of a list the words give under a heading, such as "Edges", up to the blank line that ends it. */
const listOf = (markdown: string, heading: string): ReadonlyArray<string> => {
  const lines = markdown.split("\n")
  const start = lines.indexOf(`${heading}:`)
  if (start < 0) return []
  const rest = lines.slice(start + 1)
  const end = rest.indexOf("")
  return end < 0 ? rest : rest.slice(0, end)
}

/** A list's line up to the place and lane it names, before its note: "1. PostalOne! (Pay)". */
const headOf = (line: string): string => line.slice(0, line.indexOf("): ") + 1)

describe("lines", () => {
  it("says each edge once, in order, with its source", () => {
    const edges = listOf(markdownOf(LabelsBank.links), "Edges")
    expect(edges).toEqual(LabelsBank.links.edges.map((edge) => `- ${edge.sentence ?? ""} [${edge.source ?? ""}]`))
    expect(edges[0]).toBe("- Faheem Akram owned LabelsBank.com. [Indictment, general allegations, paragraph 6]")
  })

  it("says an edge without a sentence from its ends and label", () => {
    const edges = listOf(markdownOf({
      ...LabelsBank.links,
      edges: [{ from: "akram", to: "site", label: "owns" }]
    }), "Edges")
    expect(edges).toEqual(["- Faheem Akram to LabelsBank.com: owns."])
  })
})

describe("steps", () => {
  it("numbers each step of a route and names the lane it happens in", () => {
    expect(listOf(markdownOf(permitAtBmeu), "Route").map(headOf)).toEqual([
      "1. PostalOne! (Pay)",
      "2. PostalOne! (Document)",
      "3. PostalOne! (Enter)",
      "4. Product Tracking and Reporting (PTR) (Process)",
      "5. Product Tracking and Reporting (PTR) (Deliver)",
      "6. Enterprise Data Warehouse (Settle)"
    ])
  })
})

describe("markdown", () => {
  it("names every node and says every edge, after its title and how many of each it has", () => {
    const text = markdownOf(LabelsBank.links)
    LabelsBank.links.nodes.forEach((node) => expect(text).toContain(node.label))
    LabelsBank.links.edges.forEach((edge) => expect(text).toContain(edge.sentence ?? ""))
    expect(text.split("\n").slice(0, 3)).toEqual(["# How LabelsBank.com’s owner, money and buyers are linked", "", "8 nodes and 7 edges."])
  })

  it("says a walk's steps by their notes", () => {
    const text = markdownOf(LabelsBank.explained)
    expect(text.split("\n")[2]).toContain(`and ${LabelsBank.explained.steps?.length ?? 0} steps.`)
    expect(text).toContain(`1. ${LabelsBank.explained.steps?.[0]?.note ?? ""}`)
  })

  it("says the band a route's step happens in, before its lane", () => {
    const diagram: Flowchart.Model = {
      title: "A route through bands",
      lanes: [{ id: "pay", label: "Pay" }],
      bands: [{ id: "eps", label: "Enterprise Payment System" }],
      nodes: [{ id: "account", label: "Enterprise Payment Account", lane: "pay", band: "eps" }],
      edges: [],
      steps: [{ nodes: ["account"], note: "It pays." }],
      route: true
    }
    expect(markdownOf(diagram)).toContain("1. Enterprise Payment Account, in Enterprise Payment System (Pay): It pays.")
  })

  it("gives a route's steps as a numbered list in Markdown", () => {
    const markdown = markdownOf(permitAtBmeu)
    expect(markdown).toContain("1. PostalOne! (Pay): The mailer’s advance deposit account, which the postage is drawn from. [oig-dormant-accounts-2014]")
    expect(markdown.split("\n").filter((line) => /^\d+\. /.test(line))).toHaveLength(6)
  })
})

describe("nodes", () => {
  it("lists each node in the diagram's order with the lane and band it sits in, and says each one before the lines, with its note, which no line says", () => {
    const diagram = Where.recordsOf("pcPostage", "counter")
    const nodes = listOf(markdownOf(diagram), "Nodes")
    expect(nodes.map((line) => line.slice("- ".length, line.indexOf(", in ")))).toEqual(diagram.nodes.map((node) => node.label))
    const named = (id: string | undefined, of: ReadonlyArray<{ id: string; label?: string | undefined }> | undefined): string => of?.find((part) => part.id === id)?.label ?? ""
    expect(nodes.map(headOf)).toEqual(diagram.nodes.map((node) => `- ${node.label}, in ${named(node.band, diagram.bands)} (${named(node.lane, diagram.lanes)})`))
    expect(diagram.nodes.map((node) => `${node.id} ${node.lane ?? ""} ${node.band ?? ""}`)).toEqual([
      "epsPay pay eps",
      "nmatsLabel label nmats",
      "ptrLabel label ptr",
      "ptrHandover handover ptr",
      "ptrSort sort ptr",
      "ptrDeliver deliver ptr",
      "apvSettle settle apv"
    ])
    expect(markdownOf(diagram)).toContain(
      "- Enterprise Payment Account, in Enterprise Payment System (Pay): The mailer’s Enterprise Payment Account funds its account with the PC Postage provider. [pdf-eps-pc-postage]"
    )
    expect(markdownOf(LabelsBank.links).split("\n").filter((line) => line.startsWith("- "))).toHaveLength(LabelsBank.links.nodes.length + LabelsBank.links.edges.length)
  })
})

describe("kinds", () => {
  /** Kinds named by a line, a node and a group, one that no part names, and a node and a line of none. */
  const paid: Flowchart.Model = {
    title: "Paid for",
    kinds: [{ id: "money", label: "Money #amp; goods" }, { id: "person", label: "Person", note: "Charged" }, { id: "unused", label: "Not drawn" }, { id: "ring", label: "Ring" }],
    groups: [{ id: "g", label: "The ring #amp; its wallet", kind: "ring" }],
    nodes: [{ id: "a", label: "Akram", kind: "person" }, { id: "b", label: "Site" }, { id: "c", label: "Wallet", group: "g" }, { id: "d", label: "Broker", kind: "person" }],
    edges: [{ from: "a", to: "b", label: "pays", kind: "money" }, { from: "b", to: "c" }, { from: "d", to: "b", kind: "money" }]
  }

  it("says each kind a part names, as the legend under a flowchart shows it, in the order `kinds` gives, by its label and its note, and the parts it marks, which a reader who can't see the tones can't tell: last, as a list after a blank line", () => {
    expect(markdownOf(paid).split("\n").slice(-5)).toEqual(["", "Kinds:", "- Money & goods: Akram to Site; Broker to Site", "- Person (Charged): Akram; Broker", "- Ring: The ring & its wallet"])
  })

  it("says none where no part names a kind, so such a diagram's words are as they were", () => {
    const { kinds: _, ...plain } = paid
    const unnamed: Flowchart.Model = { ...plain, kinds: [{ id: "cold", label: "Cold" }] }
    expect(markdownOf(unnamed)).toBe(markdownOf(plain))
    expect(markdownOf(plain)).not.toContain("Kinds")
  })
})

describe("an untitled diagram and a label that ends a sentence", () => {
  const untitled: Flowchart.Model = {
    title: "",
    nodes: [
      { id: "a", label: "Run the checks" },
      { id: "b", label: "Do the checks pass?" }
    ],
    edges: [{ from: "a", to: "b", label: "then ask: Do the checks pass?" }]
  }

  it("starts its Markdown with its type's name as a heading, as each type heads a diagram with no title, then how many nodes and lines it has, and puts no full stop after a question", () => {
    expect(markdownOf(untitled).split("\n")).toEqual([
      "# Flowchart",
      "",
      "2 nodes and 1 edge.",
      "",
      "Nodes:",
      "- Run the checks",
      "- Do the checks pass?",
      "",
      "Edges:",
      "- Run the checks to Do the checks pass?: then ask: Do the checks pass?"
    ])
  })
})
