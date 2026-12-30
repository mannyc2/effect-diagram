/**
 * The feel laws on a pointer that stays where it is, right at what each allows and just past it: a mark moves half a px
 * as a picture comes in, a colour as far as writing it to whole bytes puts it off, and tremor moves a mark as fast as
 * the places themselves do. The tray is 400 × 300, so a whole fade counts as 500 px of a move at zoom 1.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import type * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { cardBy, DESK, flickering, lampAs, PLAIN, saidOf, verdict } from "./lawful.ts"
import { drawn, HOME, nearest, type Place } from "./places.ts"

type During = (scene: Scene.Scene, preview: Drag.Preview<Place>) => Scene.Scene

const plain = (during: During) => cardBy(() => Drag.during(nearest(PLAIN), during))

describe("still: as a picture comes in, no sample sent, nothing moves by more than half a px", () => {
  /** One picture while any is still to come, and another once all are in. */
  const landing = (change: (scene: Scene.Scene) => Scene.Scene) =>
    plain((scene, p) => p.settled ? change(scene) : scene)
  const painted = (fill: string, then: string, zoom = 1) =>
    Effect.map(
      verdict(
        plain((scene, p) => lampAs((m) => ({ ...m, paint: { fill: p.settled ? then : fill } }))(scene, p)),
        "still",
        zoom
      ),
      (result) =>
        result.ok ? "let be" : globalThis.Number(/ (\d+\.\d\d) px at rest$/.exec(saidOf(result, zoom) ?? "")?.[1])
    )
  const moved = (by: number) =>
    landing((scene) => ({
      ...scene,
      marks: Array.map(scene.marks, (m) => m.id === "lamp" ? { ...m, transform: [1, 0, 0, 1, 0, by] } : m)
    }))

  it.effect("lets a mark go 0.4 px, and refuses 0.6, on the screen", () =>
    Effect.gen(function*() {
      expect(yield* verdict(moved(0.4), "still")).toMatchObject({ ok: true })
      expect(saidOf(yield* verdict(moved(0.6), "still"))).toBe("mark lamp jumped 0.60 px at rest")
      expect(saidOf(yield* verdict(moved(0.4), "still", 2), 2)).toBe("mark lamp jumped 0.80 px at rest")
    }))

  it.effect("lets a grey be a byte off, half a one for each of the two, and refuses three", () =>
    Effect.gen(function*() {
      // A byte of a grey is some 1 / 255 of the way from black to white, 2 px of the 500, far past half a px.
      expect(yield* painted("#808080", "#818181")).toBe("let be")
      expect(yield* painted("#808080", "#838383")).toBeGreaterThan(4)
      expect(yield* painted("#808080", "#838383")).toBeLessThan(9)
      // White has no byte above it.
      expect(yield* painted("#ffffff", "#fefefe")).toBe("let be")
      expect(yield* painted("#ffffff", "#fcfcfc")).toBeGreaterThan(4)
    }))
})

describe("still: what a paint is", () => {
  type Painted = (scene: Scene.Scene) => Scene.Scene
  const lamp = (paint: Scene.Paint): Painted => (scene) => ({
    ...scene,
    marks: Array.map(scene.marks, (m) => m.id === "lamp" ? { ...m, paint } : m)
  })
  const inked = (light: string, dark?: string): Painted => (scene) => ({
    ...lamp({ fill: "ink" })(scene),
    palette: { ...scene.palette, ink: dark === undefined ? { light } : { light, dark } }
  })
  it.effect.each<{ readonly name: string; readonly even: Painted; readonly odd: Painted; readonly px: number }>([
    {
      name: "a word that is no colour says nothing beside one",
      even: lamp({ fill: "sheen" }),
      odd: lamp({ fill: "#ffffff" }),
      px: 0
    },
    {
      name: "it is still a paint beside none",
      even: lamp({ fill: "sheen" }),
      odd: lamp({ fill: "none" }),
      px: 500
    },
    {
      name: "a name in the scene's palette is its colour",
      even: inked("#ffffff"),
      odd: inked("#000000"),
      px: 500
    },
    {
      name: "and its dark one's, where that changes more",
      even: inked("#ffffff", "#ffffff"),
      odd: inked("#ffffff", "#000000"),
      px: 500
    },
    {
      name: "a name for the colour written out is no change",
      even: inked("#336699"),
      odd: lamp({ fill: "#336699" }),
      px: 0
    }
  ])("$name", ({ even, odd, px }) =>
    Effect.gen(function*() {
      const result = yield* verdict(plain((scene, p) => (p.pointerSeq % 2 === 0 ? even : odd)(scene)), "still")
      if (px === 0) return expect(result).toMatchObject({ ok: true })
      expect(saidOf(result)).toBe(`mark lamp jumped ${px.toFixed(2)} px at rest`)
    }))

  it.effect("names the mark that goes furthest, by its move or its paint", () =>
    Effect.gen(function*() {
      // The lamp goes 60 px and the shelf is painted white and black: a whole fade, 500.
      const shelf = (scene: Scene.Scene, p: Drag.Preview<Place>): Scene.Scene => ({
        ...scene,
        marks: Array.map(scene.marks, (m) =>
          m.id === "shelf" ? { ...m, paint: { fill: p.pointerSeq % 2 === 0 ? "#ffffff" : "#000000" } } : m)
      })
      const both = (by: number): During => (scene, p) =>
        flickering(by)(shelf(scene, p), p)
      expect(saidOf(yield* verdict(plain(both(60)), "still"))).toBe("mark shelf jumped 500.00 px at rest")
      expect(saidOf(yield* verdict(plain(both(600)), "still"))).toBe("mark lamp jumped 600.00 px at rest")
    }))
})

describe("jitter: a mark the places move fast may go as fast under tremor", () => {
  // From home to the desk the pointer goes 70 px and the lamp 140 down: 2 px a px, so 8 px for the 2 of tremor.
  const quick = (by: number) =>
    cardBy(() =>
      Drag.during(
        nearest([HOME, { ...DESK, lamp: { x: 300, y: 160 } }]),
        lampAs((m, p) => ({ ...m, y: m.y + by * p.pointer.y }))
      )
    )

  it.effect("twice as fast as the places move it, and no more", () =>
    Effect.gen(function*() {
      expect(yield* verdict(quick(3.9), "jitter")).toMatchObject({ ok: true })
      expect(saidOf(yield* verdict(quick(5), "jitter"))).toMatch(
        /^tremor moved mark lamp (8|9)\.\d\d px, past the 8\.00 px its rate allows$/
      )
    }))
})

describe("a drag that stops answering", () => {
  it.effect("fails its law at the first sample it left, rather than hang it", () =>
    Effect.gen(function*() {
      // What it shows is given up on at the twelfth sample.
      const target = plain((scene, p) => {
        if (p.pointerSeq === 12) throw new Error("no picture")
        return scene
      })
      expect(saidOf(yield* verdict(target, "fresh"))).toBe("no preview answered sample 12")
    }))
})
