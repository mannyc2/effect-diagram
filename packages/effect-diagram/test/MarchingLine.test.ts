/** A dashed line whose dashes march: drawn from its offset with its caps, kept by its JSON, and blended by a transition. */
import { expect, it } from "@effect/vitest"
import * as Scene from "effect-diagram/Scene"
import * as Svg from "effect-diagram/Svg"
import * as Transition from "effect-diagram/Transition"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

const sceneJson = Schema.toCodecJson(Scene.Schema)
const toJson = Schema.encodeEffect(sceneJson)
const fromJson = Schema.decodeUnknownEffect(sceneJson)

it.effect("draws a dash from its offset with its caps, reads both back, and blends the offset: a marching line", () =>
  Effect.gen(function*() {
    const line = (dashOffset: number): Scene.Scene => ({
      ...Scene.empty(200, 100),
      marks: [{
        _tag: "Path",
        id: "halo",
        role: "decoration",
        outline: Scene.cubicOutline([{ points: [10, 50, 70, 50, 130, 50, 190, 50], closed: false }]),
        paint: { stroke: "#000", strokeWidth: 4, dash: [6, 4], dashOffset, cap: "round" }
      }]
    })
    const svg = Svg.write(line(3), { colorMode: "literal" })
    expect(svg).toContain(`stroke-dashoffset="3"`)
    expect(svg).toContain(`stroke-linecap="round"`)
    const decoded = yield* fromJson(yield* toJson(line(3)))
    expect(decoded.marks[0]?.paint).toEqual({
      stroke: "#000",
      strokeWidth: 4,
      dash: [6, 4],
      dashOffset: 3,
      cap: "round"
    })
    const half = Transition.between(line(0), line(10), { duration: 400 }).at(200)
    expect(half.marks.length).toBe(1)
    expect(half.marks[0]?.paint?.dashOffset).toBeCloseTo(5, 0)
    expect(half.marks[0]?.paint?.cap).toBe("round")
  }))
