/**
 * The room's morph (islands/RoomMorph.ts) on the flowchart page's forms, as the build writes them (a JSON file, each
 * scene without its description): the form a width shows is the one the container queries show, a change of form
 * plays 200 ms from the drawing on screen, a reader who asks for less motion gets the cut, and every frame writes as
 * SVG with no script, since the morph sets it as the layer's markup.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Svg from "effect-diagram/Svg"
import * as Array from "effect/Array"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { forms, prepareExample } from "../src/draw.ts"
import { examplesOf } from "../src/files.ts"
import { duration, type Form, formAt, resized, ticked, unmeasured } from "../src/islands/RoomMorph.ts"
import { load } from "./load.ts"

const [flowchart] = await load(examplesOf(["flowchart-format-render"]))
if (flowchart === undefined) throw new Error("no flowchart-format-render example")
const json = Schema.fromJsonString(Schema.Unknown)
const file = Result.getOrThrow(
  Schema.encodeResult(json)(
    Array.map(forms(prepareExample(flowchart)), (f) => ({ from: f.from, scene: { ...f.scene, description: "" } }))
  )
)
// oxlint-disable-next-line typescript/consistent-type-assertions -- the file's JSON, as the build writes it (src/build/typePages.ts)
const drawn = Result.getOrThrow(Schema.decodeResult(json)(file)) as ReadonlyArray<Form>

describe("the room's morph", () => {
  it("has three forms, from 320, 544 and 815 px", () => {
    expect(Array.map(drawn, (f) => f.from)).toEqual([320, 544, 815])
  })

  it("shows the form the container queries show: the last starting at or under the width", () => {
    expect(Array.map([0, 302, 543.9, 544, 814, 815, 1422], (w) => formAt(drawn, w))).toEqual([0, 0, 0, 1, 1, 2, 2])
  })

  it("shows the first measured form as it is, and plays nothing within a form", () => {
    const first = resized(unmeasured, drawn, 622, false)
    expect(first).toEqual({ form: 1, moving: undefined, t: 0 })
    expect(resized(first, drawn, 700, false)).toBe(first)
  })

  it("plays a change of form from the form shown to the form due, and ends at its duration", () => {
    const playing = resized(resized(unmeasured, drawn, 622, false), drawn, 302, false)
    expect(playing.form).toBe(0)
    expect(playing.moving?.from).toBe(drawn[1]!.scene)
    expect(playing.moving?.to).toBe(drawn[0]!.scene)
    const half = ticked(playing, duration / 2)
    expect(half.t).toBe(100)
    expect(ticked(ticked(playing, 150), 150)).toEqual({ form: 0, moving: undefined, t: 0 })
    // A frame the page missed counts at most 100 ms.
    expect(ticked(playing, 5000).t).toBe(100)
  })

  it("starts a change while one plays from the frame on screen", () => {
    const playing = ticked(resized(resized(unmeasured, drawn, 622, false), drawn, 302, false), 80)
    const shown = playing.moving!.at(playing.t)
    const next = resized(playing, drawn, 1000, false)
    expect(next.form).toBe(2)
    expect(next.t).toBe(0)
    expect(next.moving?.from).toEqual(shown)
    expect(next.moving?.to).toBe(drawn[2]!.scene)
  })

  it("cuts for a reader who asks for less motion, even while a change plays", () => {
    const shown = resized(unmeasured, drawn, 622, false)
    expect(resized(shown, drawn, 302, true)).toEqual({ form: 0, moving: undefined, t: 0 })
    const playing = resized(shown, drawn, 302, false)
    expect(resized(playing, drawn, 1000, true)).toEqual({ form: 2, moving: undefined, t: 0 })
  })

  it("writes every frame as SVG with no script", () => {
    const playing = resized(resized(unmeasured, drawn, 622, false), drawn, 1000, false)
    for (let t = 0; t <= duration; t += duration / 8) {
      const svg = Svg.write(playing.moving!.at(t), { scheme: "auto", font: "none", idPrefix: "morph-" })
      expect(String.startsWith(svg, "<svg")).toBe(true)
      expect(svg).not.toMatch(/<script|\son\w+=/i)
    }
  })
})
