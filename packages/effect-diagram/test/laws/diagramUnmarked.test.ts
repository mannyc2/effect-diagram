/**
 * The parts a type gives no mark by design (`Diagram.Options.unmarked`): `fitSound` reads them from the type, with
 * nothing told it by the caller, and still wants a mark (or an `omitted` problem) for every part the type does not
 * name. Each type's word is checked against a stand-in that lost it, so a law that stopped looking shows here.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Part from "effect-diagram/Part"
import * as Testing from "effect-diagram/testing"
import * as Types from "effect-diagram/Types"
import { BlockDiagram } from "effect-diagram/types/block"
import { Flowchart } from "effect-diagram/types/flowchart"
import { Swimlane } from "effect-diagram/types/swimlane"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"

const types = Array.map(Types.all, (codec) => codec.diagram)
const held = { law: "fitSound", ok: true }

/** The same type with another word for its unmarked parts. */
const saying = <M, E>(d: Diagram.Diagram<M, E>, unmarked: Diagram.Unmarked<M> | undefined): Diagram.Diagram<M, E> =>
  Diagram.make(d.schema, {
    name: d.name,
    drawing: d.drawing,
    forms: d.forms,
    engines: d.engines,
    lint: d.lint,
    guide: d.guide,
    draws: d.draws,
    unmarked
  })

const unmarkedOf = <M, E>(d: Diagram.Diagram<M, E>, model: M): ReadonlyArray<string> =>
  Array.map(Array.filter(Part.select(d)(model, {}), (p) => d.unmarked?.(model, p) === true), Part.key)

const spaced = {
  blocks: [{ id: "a" }, { kind: "space" as const }, { id: "gap", kind: "space" as const }, { id: "b" }],
  edges: []
}
const lined = {
  nodes: [{ id: "a" }, { id: "b" }],
  edges: [
    { from: "a", to: "b" },
    { from: "a", to: "b", line: "invisible" as const },
    { id: "c", from: "b", to: "a", line: "invisible" as const }
  ]
}

describe("a type's own word for its unmarked parts", () => {
  it("names only those parts, by the keys the catalog gives them", () => {
    expect(unmarkedOf(BlockDiagram, spaced)).toEqual(["blocks/#1", "blocks/gap"])
    expect(unmarkedOf(Flowchart, lined)).toEqual(["edges/a->b#2", "edges/c"])
    expect(unmarkedOf(Swimlane, lined)).toEqual(["edges/a->b#2", "edges/c"])
    // A part of another collection with an unmarked part's id is not let off.
    expect(Flowchart.unmarked?.({ ...lined, nodes: [{ id: "c" }] }, { collection: "nodes", id: "c" })).toBe(false)
    expect(Array.map(Array.filter(types, (d) => d.unmarked !== undefined), (d) => d.name))
      .toEqual(["block", "flowchart", "swimlane"])
  })

  it.effect("fitSound takes it from the type, and without it fails at the first of them", () =>
    Effect.gen(function*() {
      expect(yield* Testing.fitSound(BlockDiagram, { models: [spaced] })).toEqual(held)
      expect(yield* Testing.fitSound(Flowchart, { models: [lined] })).toEqual(held)
      expect(yield* Testing.fitSound(Swimlane, { models: [lined] })).toEqual(held)
      expect(yield* Testing.fitSound(saying(BlockDiagram, undefined), { models: [spaced] }))
        .toMatchObject({ ok: false, message: "blocks/#1 is neither drawn nor reported omitted" })
      expect(yield* Testing.fitSound(saying(Flowchart, undefined), { models: [lined] }))
        .toMatchObject({ ok: false, message: "edges/a->b#2 is neither drawn nor reported omitted" })
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("a missing mark the type does not name still fails", () =>
    Effect.gen(function*() {
      const some = saying(Flowchart, (_, part) => part.id === "a->b#2")
      expect(yield* Testing.fitSound(some, { models: [lined] }))
        .toMatchObject({ ok: false, message: "edges/c is neither drawn nor reported omitted" })
    }).pipe(Effect.provide(Testing.fixedText())))
})
