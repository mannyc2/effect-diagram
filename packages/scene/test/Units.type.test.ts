/**
 * Units: a world length where a screen length is wanted, frames where milliseconds are, or a group's id where a mark's
 * is, does not compile (each `@ts-expect-error` fails the types gate if the line it covers compiles), and the wrapping
 * costs nothing when running.
 */
import * as Units from "@effect-diagram/scene/Units"
import { describe, expect, it } from "@effect/vitest"

const onScreen = (length: Units.ScreenPx): number => Units.ScreenPx.get(length)
const after = (span: Units.Ms): number => Units.Ms.get(span)
const markNamed = (id: Units.MarkId): string => Units.value(id)

describe("Units", () => {
  it("tells units apart when compiling", () => {
    const world = Units.WorldPx.set(10)
    const frames = Units.Tick.set(3)
    const group = Units.GroupId.set("g")
    // @ts-expect-error TS2345 a world length is not a screen length
    onScreen(world)
    // @ts-expect-error TS2345 a plain number is not a screen length
    onScreen(10)
    // @ts-expect-error TS2345 frames are not milliseconds
    after(frames)
    // @ts-expect-error TS2345 a group's id is not a mark's
    markNamed(group)
    expect(onScreen(Units.toScreen(world, 2))).toBe(20)
    expect(after(Units.ticksToMs(frames, 60))).toBe(50)
    expect(markNamed(Units.MarkId.set("a"))).toBe("a")
  })

  it("costs nothing when running: a unit is its number or string", () => {
    expect(Units.ScreenPx.set(12)).toBe(12)
    expect(Units.WorldPx.get(Units.toWorld(Units.ScreenPx.set(12), 4))).toBe(3)
    expect(Units.GroupId.set("g")).toBe("g")
  })
})
