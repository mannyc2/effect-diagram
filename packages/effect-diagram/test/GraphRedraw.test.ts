/**
 * The graph kit's paint says what it finds (here a line end the look lacks) as its own draw's, not
 * into the preparation a form's `needs` and its draw share (B13): a drawing drawn again over the same preparation says
 * each problem once, and leaves the problems of a scene drawn before as they were.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Kit from "effect-diagram/kit/Graph"
import * as Testing from "effect-diagram/testing"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { Model as ToyModel, options } from "./toy.ts"

/** Two nodes and a line between them whose head the look has no marker for. */
const spec: Kit.Spec = {
  type: "redrawToy",
  title: undefined,
  description: "Two steps.",
  nodes: [
    { key: "nodes/a", id: "a", element: {}, label: "a", shape: "box" },
    { key: "nodes/b", id: "b", element: {}, label: "b", shape: "box" }
  ],
  edges: [{
    key: "edges/e",
    id: "e",
    element: {},
    from: "nodes/a",
    to: "nodes/b",
    line: "solid",
    head: "nope",
    tail: "none"
  }],
  groups: []
}

/** A drawing that measures its spec once and draws every time over that preparation, as flowchart's `needs` hands it on. */
const redrawn = () => {
  let kept: Kit.Prepared | undefined
  return Diagram.make(ToyModel, {
    ...options,
    name: "redrawToy",
    forms: [],
    drawing: (_, context) => Kit.draw(spec, context, undefined, kept ??= Kit.prepare(spec, context))
  })
}

const said = (problems: ReadonlyArray<{ readonly code: string; readonly at: string }>) =>
  Array.map(Array.filter(problems, (p) => p.code === "unknown-marker" || p.code === "omitted"), (p) => [p.code, p.at])

describe("Kit.draw over a kept preparation", () => {
  it.effect("says each problem its paint finds once, however often it draws", () =>
    Effect.gen(function*() {
      const Redrawn = redrawn()
      const first = yield* Diagram.draw(Redrawn, { nodes: [], edges: [] })
      const before = said(first.scene.fit.problems)
      expect(before).toEqual([["unknown-marker", "/edges/e"]])
      const again = yield* Diagram.draw(Redrawn, { nodes: [], edges: [] })
      expect(said(again.scene.fit.problems)).toEqual(before)
      expect(said(first.scene.fit.problems)).toEqual(before)
    }).pipe(Effect.provide(Testing.fixedText())))
})
