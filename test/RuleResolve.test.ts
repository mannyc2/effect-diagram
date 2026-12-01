// The rules run (REWRITE.md at f57f40e5a, step 4): every rule in order over every instance, the later winning channel by channel,
// each channel kept by the stage that reads it, and a rule's `when` read per instance against the selections held.
// Then paint writes the paint channels on the marks each instance owns, as step 2's Part rule finds a mark's part.
import { describe, expect, it } from "@effect/vitest"
import { pipe, Schema } from "effect"
import { Channel, Mark, Paint, Part, Rule, Selector } from "effect-diagram"

const Node = Schema.Struct({ id: Schema.String, label: Schema.optional(Schema.String) }).annotate(Part.named("node"))
const Edge = Schema.Struct({ from: Schema.String, to: Schema.String }).annotate(Part.named("edge"))
const Model = Schema.Struct({ nodes: Schema.Array(Node), edges: Schema.Array(Edge) })

// The diagram, nodes a, b and c, and the edge from a to b.
const instances = Part.instances(Model, { nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }, { id: "c" }], edges: [{ from: "a", to: "b" }] })

type Stage = "layout" | "paint" | "motion"

/** The channels of one stage each instance was given, by its part and key, for the instances given any. */
const given = (resolved: Rule.Resolved, stage: Stage): Readonly<Record<string, object>> =>
  Object.fromEntries(resolved.instances.flatMap((instance, at) => {
    const set = resolved[stage][at] ?? {}
    return Object.keys(set).length === 0 ? [] : [[`${instance.part}:${instance.key}`, set]]
  }))

/** A held selection: the nodes of the keys given. */
const nodes = (...keys: ReadonlyArray<string>): Rule.Held[string] => Selector.toPredicate({ node: keys })

describe("Rule.resolve", () => {
  const every = Rule.make("node", { fill: "accent", stroke: "line", grow: 1.2, enter: "fade" })
  const b = Rule.make({ node: "b" }, { fill: "series-2", size: 40 })

  it("gives each instance the channels of every rule that picks it, the later winning channel by channel", () => {
    const resolved = Rule.resolve([every, b], instances)
    expect(resolved.instances).toBe(instances)
    expect(given(resolved, "paint")).toEqual({
      "node:a": { fill: "accent", stroke: "line" },
      "node:b": { fill: "series-2", stroke: "line" },
      "node:c": { fill: "accent", stroke: "line" }
    })
    expect(given(resolved, "layout")).toEqual({ "node:a": { grow: 1.2 }, "node:b": { grow: 1.2, size: 40 }, "node:c": { grow: 1.2 } })
    expect(given(resolved, "motion")).toEqual({ "node:a": { enter: "fade" }, "node:b": { enter: "fade" }, "node:c": { enter: "fade" } })
    // In the other order, the rule on every node comes last and wins b's fill back.
    expect(given(Rule.resolve([b, every], instances), "paint")["node:b"]).toEqual({ fill: "accent", stroke: "line" })
    // An instance no rule picks is given nothing, in its place.
    expect([resolved.layout, resolved.paint, resolved.motion].map((stage) => stage.length)).toEqual([5, 5, 5])
    expect(resolved.paint[0]).toEqual({})
  })

  it("keeps each channel by the stage Channel says reads it", () => {
    const all: Channel.Channels = {
      grow: 1.2, size: 4, shape: "round", words: "Hi", order: "last", hidden: false,
      fill: "accent", stroke: "fg", width: 2, dash: "dotted", opacity: 0.5, ink: "muted",
      enter: "fade", leave: "fade", move: "pulse"
    }
    const resolved = Rule.resolve([Rule.make({ node: "a" }, all)], instances)
    const keys = (stage: Stage): ReadonlyArray<string> => Object.keys(resolved[stage][1] ?? {})
    expect(keys("layout")).toEqual(Object.keys(Channel.Layout.fields))
    expect(keys("paint")).toEqual(Object.keys(Channel.Paint.fields))
    expect(keys("motion")).toEqual(Object.keys(Channel.Motion.fields))
  })

  it("sets a rule's channels where its selection holds the instance, and its else where it doesn't", () => {
    const pinned = pipe(Rule.make("node", { fill: "accent" }), Rule.when("pin"), Rule.orElse({ opacity: 0.2 }))
    expect(given(Rule.resolve([pinned], instances, { pin: nodes("b") }), "paint")).toEqual({
      "node:a": { opacity: 0.2 },
      "node:b": { fill: "accent" },
      "node:c": { opacity: 0.2 }
    })
    // A selection holding a part the rule doesn't pick still holds, so the nodes it doesn't hold take the else.
    expect(given(Rule.resolve([pinned], instances, { pin: Selector.toPredicate("edge") }), "paint")).toEqual({
      "node:a": { opacity: 0.2 },
      "node:b": { opacity: 0.2 },
      "node:c": { opacity: 0.2 }
    })
    // With no else, an instance it doesn't hold is given nothing.
    expect(given(Rule.resolve([Rule.when(Rule.make("node", { fill: "accent" }), "pin")], instances, { pin: nodes("b") }), "paint")).toEqual({ "node:b": { fill: "accent" } })
    // A rule with no `when` holds everywhere it picks, and its else is never read.
    expect(given(Rule.resolve([Rule.orElse(Rule.make({ node: "a" }, { fill: "accent" }), { opacity: 0.2 })], instances), "paint")).toEqual({ "node:a": { fill: "accent" } })
  })

  it("takes a selection by its name alone to hold nothing while it is empty, and `empty: \"all\"` to hold every part", () => {
    const named = pipe(Rule.make("node", { fill: "accent" }), Rule.when("pin"), Rule.orElse({ opacity: 0.2 }))
    const faded = { "node:a": { opacity: 0.2 }, "node:b": { opacity: 0.2 }, "node:c": { opacity: 0.2 } }
    expect(given(Rule.resolve([named], instances, { pin: nodes() }), "paint")).toEqual(faded)
    // A selection not given is empty.
    expect(given(Rule.resolve([named], instances), "paint")).toEqual(faded)
    expect(given(Rule.resolve([Rule.when(named, { selection: "pin", empty: "none" })], instances), "paint")).toEqual(faded)
    const all = Rule.when(named, { selection: "pin", empty: "all" })
    expect(given(Rule.resolve([all], instances, { pin: nodes() }), "paint")).toEqual({ "node:a": { fill: "accent" }, "node:b": { fill: "accent" }, "node:c": { fill: "accent" } })
    expect(given(Rule.resolve([all], instances), "paint")).toEqual({ "node:a": { fill: "accent" }, "node:b": { fill: "accent" }, "node:c": { fill: "accent" } })
    // Once it holds a part, it is read per instance again.
    expect(given(Rule.resolve([all], instances, { pin: nodes("c") }), "paint")).toEqual({ "node:a": { opacity: 0.2 }, "node:b": { opacity: 0.2 }, "node:c": { fill: "accent" } })
  })

  it("says which selections a rule that sets a layout channel reads, so a change of one lays the figure out again", () => {
    expect(Rule.resolve([Rule.when(Rule.make("node", { grow: 1.2 }), "hover")], instances).laysOut).toEqual(new Set(["hover"]))
    expect(Rule.resolve([pipe(Rule.make("node", { fill: "accent" }), Rule.when("pin"), Rule.orElse({ hidden: true }))], instances).laysOut).toEqual(new Set(["pin"]))
    // A paint channel on a selection, and a layout channel on none, lay nothing out again.
    expect(Rule.resolve([pipe(Rule.make("node", { fill: "accent" }), Rule.when("pin"), Rule.orElse({ opacity: 0.2 })), Rule.make("node", { size: 3 })], instances).laysOut).toEqual(new Set())
  })
})

describe("Paint.apply", () => {
  const box = (id: string, of: Mark.Of, own: Partial<Mark.Mark> = {}): Mark.Mark => ({ id, role: "node", of, shape: { type: "box", x: 0, y: 0, width: 40, height: 20 }, ...own })
  const words = (text: string): Mark.Words => ({ size: 12, lineHeight: 16, align: "middle", width: 30, height: 16, lines: [{ runs: [{ text }], width: 30, baseline: 12 }] })
  const picture: Mark.Picture = {
    title: "Three",
    width: 200,
    height: 100,
    marks: [
      box("node:a", ["nodes", 0], { fill: "bg", stroke: "line" }),
      { id: "node:a:label", role: "node-label", of: ["nodes", 0, "label"], fill: "muted", shape: { type: "text", x: 0, y: 0, width: 30, height: 16 }, words: words("A") },
      box("node:b", ["nodes", 1], { fill: "bg", words: words("B") }),
      { id: "edge:a>b", role: "line", of: ["edges", 0], stroke: "line", opacity: 0.8, shape: { type: "path", segments: [["M", 0, 0], ["L", 40, 0]] } },
      { id: "title", role: "title", of: [], shape: { type: "text", x: 0, y: 0, width: 60, height: 16 }, words: words("Three") }
    ]
  }
  const resolved = Rule.resolve([
    Rule.make("node", { fill: "accent", stroke: "fg", width: 2, dash: "dashed", ink: "series-3" }),
    Rule.make("edge", { opacity: 0.5, grow: 2 })
  ], instances)
  const painted = Object.fromEntries(Paint.apply(picture, resolved).marks.map((mark) => [mark.id, mark]))
  const drawn = Object.fromEntries(picture.marks.map((mark) => [mark.id, mark]))

  it("paints each mark with the paint channels of the part whose path is the longest start of its own", () => {
    expect(painted["node:a"]).toEqual({ ...drawn["node:a"], fill: "accent", stroke: "fg", strokeWidth: 2, dash: "dashed" })
    // A mark at a path inside its part's is the part's: the label of node a.
    expect(painted["node:a:label"]).toEqual({ ...drawn["node:a:label"], ink: "series-3" })
    expect(pipe(picture, Paint.apply(resolved))).toEqual(Paint.apply(picture, resolved))
  })

  it("fills, strokes and dashes a mark's shape, and not a mark of words alone, and inks the words of any mark that says some", () => {
    // The label's own fill, which a text mark's words take where it has no ink, stays; the ink paints its words.
    expect(painted["node:a:label"]?.fill).toBe("muted")
    const label = painted["node:a:label"]
    expect(label === undefined ? undefined : Mark.inkOf(label)).toBe("series-3")
    // A box with words takes the fill and the ink both, and a box with none takes no ink.
    expect(painted["node:b"]).toEqual({ ...drawn["node:b"], fill: "accent", stroke: "fg", strokeWidth: 2, dash: "dashed", ink: "series-3" })
    expect(painted["node:a"]?.ink).toBeUndefined()
  })

  it("fades a mark by its own opacity, writes no layout channel, and leaves a mark its part paints nothing on as it is", () => {
    expect(painted["edge:a>b"]).toEqual({ ...drawn["edge:a>b"], opacity: 0.4 })
    expect(painted["title"]).toBe(drawn["title"])
    expect(Paint.apply(picture, Rule.resolve([], instances)).marks).toEqual(picture.marks)
  })
})
