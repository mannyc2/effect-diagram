/**
 * What a drag keeps in Drag's module: each state's picture, place and check by the function that made it and the
 * state, a between's triangulation by its spec and the points it was of, and a page's spec for a press by its drag,
 * the state and the part. Each is what the function it keeps gives, for every key it's kept by, so no caller can
 * tell a kept one from one made fresh.
 */
import { describe, expect, it } from "@effect/vitest"
import type { Mark } from "effect-diagram"
import { Drag } from "effect-diagram/drag"

type Dot = Readonly<{ x: number; y: number }>

/** A dot at the state's point, scaled across by `across`, and a label under it. */
const drawn = (across: number) => (state: Dot): Mark.Picture => ({
  title: "",
  width: 600,
  height: 300,
  marks: [
    { id: "dot", role: "dot", of: [], shape: { type: "ellipse", cx: state.x * across, cy: state.y, rx: 8, ry: 8 }, press: true },
    { id: "label", role: "label", of: [], shape: { type: "box", x: state.x * across - 20, y: state.y + 12, width: 40, height: 16 } }
  ]
})

const contextOf = (draw: (state: Dot) => Mark.Picture, start: Dot, extra: Partial<Drag.Context<Dot>> = {}): Drag.Context<Dot> => ({ draw, start, part: "dot", anchor: { x: 0.5, y: 0.5 }, ...extra })

describe("what a drag keeps", () => {
  it("draws and places a state as its draw and its place do, for each draw, state and part", () => {
    const [one, two] = [drawn(1), drawn(2)]
    const [a, b] = [{ x: 10, y: 20 }, { x: 100, y: 40 }]
    for (let round = 0; round < 2; round++) {
      for (const draw of [one, two]) {
        for (const state of [a, b]) {
          expect(Drag.drawOf(contextOf(draw, a), state)).toEqual(draw(state))
          for (const part of ["dot", "label"]) {
            expect(Drag.markOf(contextOf(draw, a), state, part)).toEqual(draw(state).marks.find((mark) => mark.id === part))
          }
        }
      }
    }
    // A place the page gives is read in place of the drawing, for each place, for a part it puts in the start: a
    // state it puts the part nowhere in has none. A part it puts nowhere in the start, as a line a placement doesn't
    // run, is found in the drawing.
    const nowhere = (): undefined => undefined
    const at = (state: Dot, part: string) => ({ ...one(state).marks.find((mark) => mark.id === part)!, id: `${part} placed` })
    const atStart = (state: Dot, part: string) => (state === a ? at(state, part) : undefined)
    expect(Drag.markOf(contextOf(one, a, { place: nowhere }), b, "dot")?.id).toBe("dot")
    expect(Drag.markOf(contextOf(one, a, { place: at }), b, "dot")?.id).toBe("dot placed")
    expect(Drag.markOf(contextOf(one, a, { place: atStart }), b, "dot")).toBeUndefined()
    expect(Drag.markOf(contextOf(one, a), a, "dot")?.id).toBe("dot")
  })

  it("keeps a state from a drop as its check does, for each check and state", () => {
    const [a, b] = [{ x: 0, y: 100 }, { x: 200, y: 100 }]
    const spec = Drag.closest([a, b])
    const dropAt = (check: (state: Dot) => boolean) => Drag.step(spec, contextOf(drawn(1), a, { check }), {}, { x: 190, y: 100 }).drop
    const notB = (state: Dot): boolean => state !== b
    const all = (): boolean => true
    for (let round = 0; round < 2; round++) {
      expect(dropAt(notB)).toBe(a)
      expect(dropAt(all)).toBe(b)
    }
  })

  it("blends a between as a copy of its spec does, whose triangulation is made for the step, for the points each draw gives", () => {
    const states = [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 0, y: 200 }]
    const spec = Drag.between(states)
    const pointer = { x: 60, y: 50 }
    const stepped = (each: Drag.Spec<Dot>, draw: (state: Dot) => Mark.Picture) => {
      const step = Drag.step(each, contextOf(draw, states[0]!), {}, pointer)
      return { drop: step.drop, gap: step.gap, grab: step.grab, preview: step.preview() }
    }
    for (let round = 0; round < 2; round++) {
      for (const draw of [drawn(1), drawn(2)]) expect(stepped(spec, draw)).toEqual(stepped(Drag.between(states), draw))
    }
    expect(stepped(spec, drawn(1)).grab).not.toEqual(stepped(spec, drawn(2)).grab)
  })

  it("gives the page's spec for a press made once for each drag, state and part, and the spec the drag makes", () => {
    const [a, b] = [{ x: 0, y: 0 }, { x: 100, y: 0 }]
    const toward = (to: Dot) => (state: Dot, part: string): Drag.Spec<Dot> | undefined => (part === "label" ? undefined : Drag.closest([state, to]))
    const [toA, toB] = [toward(a), toward(b)]
    for (let round = 0; round < 2; round++) {
      for (const drag of [toA, toB]) {
        for (const state of [a, b]) {
          const spec = Drag.specFor(drag, state, "dot")
          expect(Drag.specFor(drag, state, "dot")).toBe(spec)
          expect(spec).toEqual(drag(state, "dot"))
          expect(Drag.specFor(drag, state, "label")).toBeUndefined()
        }
      }
    }
  })
})
