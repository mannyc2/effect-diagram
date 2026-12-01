/**
 * The listed types' forms: the timeline's LR and TD, the user journey's across and list, and the sequence's natural,
 * tight and rows. The timeline and the journey took the narrower of their two ways inside their draws before, and the
 * sequence took rows wherever a lifeline's share of the room was under 120 pixels for its words, and else the narrower
 * of natural and tight; now a room takes the first form that holds and fits it, and where none does the narrowest
 * (`Form.choose`), but the sequence's rows, which hold only below that share and are taken there in any room the
 * natural drawing doesn't fit across, as they were. Each size here is the one the type drew in that room before it
 * had forms, which commit 1's holds keep for every example and drill block in every room they draw.
 */
import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Type } from "effect-diagram"
import type { Timeline } from "effect-diagram/types"
import { corpus } from "./harness.ts"
import { renderMermaid } from "./reading.ts"

/** A documented example of a type, by its corpus file and its place there, read and drawn. */
const example = (file: string, index: number) => {
  const rendered = renderMermaid(corpus(file)[index] ?? "")
  if (Result.isFailure(rendered)) throw new Error(`${file} ${index} isn't read`)
  return rendered.success
}

/** The form a still of the example takes in each room, and its size. */
const takes = (file: string, index: number, rooms: ReadonlyArray<number | undefined>) => {
  const { type, model } = example(file, index)
  return rooms.map((room) => {
    const picture = Type.still(type, model, room === undefined ? {} : { room })
    return [room ?? "none", picture.form?.name, picture.width, picture.height]
  })
}

describe("the listed types' forms", () => {
  it("are the timeline's LR and TD for one written left to right, and TD alone for one written TD", () => {
    const seen = new Set<string>()
    corpus("timeline").forEach((_, at) => {
      const { type, model } = example("timeline", at)
      const direction = (model as Timeline.Model).direction
      expect(type.forms?.(model).map((form) => [form.name, form.when]), `timeline ${at}`).toEqual(direction === "TD" ? [["TD", undefined]] : [["LR", undefined], ["TD", undefined]])
      seen.add(direction)
    })
    expect([...seen].sort()).toEqual(["LR", "TD"])
  })

  it("are the journey's across and list", () => {
    const { type, model } = example("journey", 0)
    expect(type.forms?.(model).map((form) => [form.name, form.when])).toEqual([["across", undefined], ["list", undefined]])
  })

  it("are the sequence's natural, tight from a room that gives each lifeline 120 pixels for its words, and rows below it, the last fitting any room with no height", () => {
    // Two lifelines: 12 pixels of padding each side, and 8 and 24 round each lifeline's 120.
    const { type, model } = example("sequence", 32)
    const forms = type.forms?.(model) ?? []
    expect(forms.map((form) => [form.name, form.when])).toEqual([["natural", undefined], ["tight", { from: 328 }], ["rows", { below: 328 }]])
    expect([forms[2]?.fits?.({ width: 9999, height: 1, marks: [] }, { width: 1 }, () => undefined), forms[2]?.fits?.({ width: 1, height: 1, marks: [] }, { width: 1, height: 1 }, () => undefined)]).toEqual([true, false])
    expect(example("sequence", 35).type.forms?.(example("sequence", 35).model).map((form) => form.when)).toEqual([undefined, { from: 480 }, { below: 480 }])
  })

  it("take the timeline TD where LR doesn't fit, and TD, the narrower, where neither does", () => {
    expect(takes("timeline", 0, [undefined, 800, 799, 100])).toEqual([["none", "LR", 800, 204], [800, "LR", 800, 204], [799, "TD", 528, 318], [100, "TD", 302, 318]])
  })

  it("take the journey's list where its tasks across don't fit, and the list, the narrower, where neither does", () => {
    expect(takes("journey", 0, [undefined, 808, 807, 100])).toEqual([["none", "across", 808, 315], [808, "across", 808, 315], [807, "list", 807, 578], [100, "list", 156, 578]])
  })

  it("take the sequence tight from where each lifeline has its 120 pixels, and in rows below that, though they come out wider than the room and than tight", () => {
    expect(takes("sequence", 35, [undefined, 526, 525, 480, 479, 100])).toEqual([
      ["none", "natural", 526, 380],
      [526, "natural", 526, 380],
      [525, "tight", 386, 414],
      [480, "tight", 386, 414],
      [479, "rows", 487, 380],
      [100, "rows", 259, 515]
    ])
  })
})
