/**
 * What a read and a wait cost Seek to plan. A key with no goals has nothing to read off a drawing, so it isn't drawn
 * (`Drag.solve`'s `scoreIn`): a read draws Parcel once, for its touch, and a wait never. Before that rule each drew him
 * 113 times, 40 to 50 ms a plan. Each act is planned as a page plans one, from where he stands, at a third of his
 * size, eased out of the pose he was in. The places are seven a site's visits asked for, from a read of a two-line
 * paragraph to a wait on a ledge's edge. The time is each act's best of 25 after a warm plan, under 15 ms: five
 * times the slowest best of five on a quiet gpu (a citation's number, 2.78 ms; the others 1.1 to 1.8), as deddaed64's
 * 10 ms was for onsite's models. A best of five once took 15.4 ms inside a whole `bun run check`, where the other
 * gates' load can cover five plans; the best of 200 stayed under 5 ms even beside a second whole suite. A plan that
 * draws him again, the regression this guards, takes 40 to 50 ms every time.
 */
import { describe, expect, it } from "@effect/vitest"
import type { Mark } from "effect-diagram"
import { Character } from "effect-diagram/examples"
import { Seek } from "effect-diagram/score/seek"

const { Cast, Perform, Poses, Specs } = Character
type Point = Mark.Point
type Box = Mark.Box

const BAR = 15
const OPTIONS: Character.Scene.Options = { style: "kraft", size: { width: 1280, height: 720 } }
const SCALE = 0.3
const PARCEL = Perform.handless(Cast.make("parcel"))
const actor = { model: PARCEL, scale: SCALE, seed: 3 }
/** The pose he is in as an act starts, which the act eases him out of over its join. */
const WAS = Perform.handless(Poses.apply(Cast.make("parcel"), "tilt"))
const JOIN = 120

type Asked =
  | Readonly<{ key: string; verb: "read"; mark: number; from: Point; box: Box; lines: number }>
  | Readonly<{ key: string; verb: "wait"; mark: number; from: Point; length: number; edge?: Character.Perform.Edge; join?: number }>

const ASKED: ReadonlyArray<Asked> = [
  { key: "a wait as a visit starts", verb: "wait", mark: 459, from: { x: 40, y: 894 }, length: 8_000 },
  { key: "a citation's number", verb: "read", mark: 3_342, from: { x: 372.67, y: 455.91 }, box: { x: 390.67, y: 443.91, width: 11.2, height: 12 }, lines: 1 },
  { key: "a held citation", verb: "read", mark: 6_903, from: { x: 445, y: 192.88 }, box: { x: 463, y: 180.88, width: 11, height: 12 }, lines: 1 },
  { key: "an accepted code", verb: "read", mark: 7_040, from: { x: 850, y: 458.75 }, box: { x: 868, y: 439.75, width: 27, height: 19 }, lines: 1 },
  { key: "a two-line answer", verb: "read", mark: 10_794, from: { x: 87, y: 468.48 }, box: { x: 105, y: 432.48, width: 464, height: 36 }, lines: 2 },
  { key: "a wait on a ledge", verb: "wait", mark: 11_683, from: { x: 872, y: 788 }, length: 15_000, edge: { x0: 824, x1: 1264, y: 788 }, join: JOIN },
  { key: "a wait as a visit ends", verb: "wait", mark: 12_358, from: { x: 40, y: 894 }, length: 12_000, join: JOIN }
]

/** The act and the state it's planned from: standing where it starts, in the pose he was in. */
const specOf = (asked: Asked): Readonly<{ act: Seek.Act; start: Character.Specs.State }> => {
  if (asked.verb === "read") {
    const dir = Perform.middleOf(asked.box).x >= asked.from.x ? 1 : -1
    const stand = Specs.startOf(actor, asked.from, dir, { target: asked.box })
    const act = Specs.read({ id: asked.key, mark: asked.mark, base: stand.model, scale: SCALE, mood: "calm", from: asked.from, target: "target", box: asked.box, lines: asked.lines, join: JOIN })
    return { act, start: { ...stand, model: WAS } }
  }
  const stand = Specs.startOf(actor, asked.from, 1)
  const act = Specs.wait({ id: asked.key, mark: asked.mark, base: stand.model, scale: SCALE, mood: "calm", seed: actor.seed, at: asked.from, length: asked.length, edge: asked.edge, join: asked.join })
  return { act, start: asked.join === undefined ? stand : { ...stand, model: WAS } }
}

/** A read draws him once, for its touch; a wait, with nothing to touch, never. */
const drawsOf = (asked: Asked): number => (asked.verb === "read" ? 1 : 0)

describe("what a read and a wait cost Seek to plan", () => {
  it.each(ASKED)("$key: draws him as often as it has goals to read, planned in under 15 ms", (asked) => {
    const { act, start } = specOf(asked)
    const plan = () => Seek.resolve([act], Specs.contextOf(start, OPTIONS))
    const warm = plan()
    expect(warm.problems).toEqual([])
    expect(warm.acts).toHaveLength(1)
    expect(warm.tries).toBe(drawsOf(asked))
    const best = Math.min(
      ...Array.from({ length: 25 }, () => {
        const t = performance.now()
        plan()
        return performance.now() - t
      })
    )
    expect(best).toBeLessThan(BAR)
  })
})
