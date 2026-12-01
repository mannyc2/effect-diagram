// What a rule may set on a part, in three classes by the stage that reads them, and a rule itself: a selector, the
// channels it sets, and while which named selection it holds (REWRITE.md at f57f40e5a, step 2). test/RuleResolve.test.ts runs them.
import { describe, expect, it } from "@effect/vitest"
import { pipe, Schema } from "effect"
import { Channel, Part, Rule } from "effect-diagram"

const strict = { onExcessProperty: "error" } as const

describe("Channel", () => {
  it("says which stage reads each channel", () => {
    expect((["grow", "size", "shape", "words", "order", "hidden"] as const).map(Channel.classOf)).toEqual(Array(6).fill("layout"))
    expect((["fill", "stroke", "width", "dash", "opacity", "ink"] as const).map(Channel.classOf)).toEqual(Array(6).fill("paint"))
    expect((["enter", "leave"] as const).map(Channel.classOf)).toEqual(["motion", "motion"])
  })

  it("lays the figure out again only where a layout channel is set", () => {
    expect(Channel.laysOut({ fill: "accent", opacity: 0.5 })).toBe(false)
    expect(Channel.laysOut({ fill: "accent", grow: 1.2 })).toBe(true)
    expect(Channel.laysOut({})).toBe(false)
  })

  it("decodes the channels it knows, an opacity from 0 to 1, and fails a misspelt one", () => {
    const decode = Schema.decodeUnknownSync(Channel.Channels, strict)
    expect(decode({ fill: "accent", opacity: 0.25, order: "last" })).toEqual({ fill: "accent", opacity: 0.25, order: "last" })
    expect(() => decode({ opacity: 1.5 })).toThrow()
    expect(() => decode({ fil: "accent" })).toThrow(/fil/)
  })
})

describe("Rule", () => {
  const grow = Rule.make("node", { grow: 1.2 })

  it("is a selector and the channels it sets, and holds while a selection does, setting others where it doesn't", () => {
    expect(grow).toEqual({ select: "node", set: { grow: 1.2 } })
    expect(Rule.when(grow, "pin")).toEqual({ select: "node", set: { grow: 1.2 }, when: "pin" })
    expect(pipe(grow, Rule.when("pin"))).toEqual(Rule.when(grow, "pin"))
    expect(pipe(grow, Rule.when({ selection: "hover", empty: "none" }), Rule.orElse({ opacity: 0.2 }))).toEqual({
      select: "node",
      set: { grow: 1.2 },
      when: { selection: "hover", empty: "none" },
      else: { opacity: 0.2 }
    })
  })

  it("decodes any type's rule, and one type's only with its own parts", () => {
    const rule = { select: { node: true, not: "edge" }, set: { fill: "accent" }, when: "pin" }
    expect(Schema.decodeUnknownSync(Rule.Rule, strict)(rule)).toEqual(rule)
    expect(Schema.decodeUnknownSync(Rule.Selections, strict)({ pin: { select: "node", reach: "joined" } })).toEqual({ pin: { select: "node", reach: "joined" } })
    const parts = Part.fromSchema(Schema.Struct({ nodes: Schema.Array(Schema.Struct({ id: Schema.String }).annotate(Part.named("node"))) }))
    const own = Schema.decodeUnknownSync(Rule.schemaOf(parts), strict)
    expect(own({ select: "node", set: { fill: "accent" } })).toEqual({ select: "node", set: { fill: "accent" } })
    expect(() => own({ select: "edge", set: { fill: "accent" } })).toThrow(/"diagram" \| "node"/)
    expect(() => own({ select: "node", set: { fil: "accent" } })).toThrow(/fil/)
  })
})
