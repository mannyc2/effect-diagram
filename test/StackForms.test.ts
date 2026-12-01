/**
 * The stacks' forms: the architecture diagram's loose, tight and stack, and the drawn and stack of the C4 diagram, the
 * state diagram and the swimlane. A room takes the first that fits it across, and the stack in any room none before
 * it fits, though the stack comes out wider than the room, as each type's draw took its stack before; each form is
 * drawn by its name and named in the picture. Each size here is the one the type drew in that room before it had
 * forms, which commit 1's holds keep for every example and drill block in every room they draw.
 */
import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Type } from "effect-diagram"
import { digest } from "./digest.ts"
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

/** Each stacking type's corpus file, with its forms' names in order. */
const STACKS = [["architecture", ["loose", "tight", "stack"]], ["c4", ["drawn", "stack"]], ["state", ["drawn", "stack"]], ["swimlane", ["drawn", "stack"]]] as const

describe("the stacks' forms", () => {
  it.each(STACKS)("%s's are %j, each holding in every room and setting nothing", (file, names) => {
    for (const [at] of corpus(file).entries()) {
      const { type, model } = example(file, at)
      expect(type.forms?.(model).map((form) => [form.name, form.when, form.set, form.reader]), `${file} ${at}`).toEqual(names.map((name) => [name, undefined, {}, undefined]))
    }
  })

  it.each(STACKS)("%s: each form drawn by its name is named in the picture, and the stack drawn by its name is the one a narrow room takes", (file, names) => {
    const { type, model } = example(file, 0)
    for (const name of names) expect(Type.still(type, model, { room: 100, form: name }).form, name).toEqual({ name })
    const taken = Type.still(type, model, { room: 100 })
    expect([taken.form, digest(taken)]).toEqual([{ name: "stack" }, digest(Type.still(type, model, { room: 100, form: "stack" }))])
  })

  it("take the architecture diagram's loose drawing where it fits, the tight one where only that fits, and the stack in a room narrower than both", () => {
    expect(takes("architecture", 3, [undefined, 720, 448, 447, 368, 367, 336])).toEqual([
      ["none", "loose", 448, 458],
      [720, "loose", 448, 458],
      [448, "loose", 448, 458],
      [447, "tight", 368, 402],
      [368, "tight", 368, 402],
      [367, "stack", 367, 793],
      [336, "stack", 336, 793]
    ])
  })

  it("take the C4 diagram drawn with fewer elements to a row where that fits, and the stack in a room narrower than one to a row", () => {
    expect(takes("c4", 4, [undefined, 760, 759, 384, 383, 300])).toEqual([
      ["none", "drawn", 760, 508],
      [760, "drawn", 760, 508],
      [759, "drawn", 384, 990],
      [384, "drawn", 384, 990],
      [383, "stack", 383, 623],
      [300, "stack", 300, 659]
    ])
  })

  it("take the state diagram's stack in a room its drawing doesn't fit, though the stack is wider than the room and than the drawing", () => {
    expect(takes("state", 7, [undefined, 101, 100])).toEqual([["none", "drawn", 101, 182], [101, "drawn", 101, 182], [100, "stack", 120, 114]])
  })

  it("take the swimlane's stack a pixel under its drawing's width", () => {
    expect(takes("swimlane", 10, [undefined, 640, 639])).toEqual([["none", "drawn", 640, 699.875], [640, "drawn", 640, 699.875], [639, "stack", 639, 554]])
  })

  it("take, in a room with a height, a form before the stack that fits it both ways, and the stack never for its height", () => {
    const at = (file: string, index: number, room: Type.At) => {
      const { type, model } = example(file, index)
      const picture = Type.still(type, model, room)
      return [picture.form?.name, picture.width, picture.height]
    }
    // Loose, 248 by 307, fits 300 across but not down; tight, 216 by 275, fits both.
    expect([at("architecture", 4, { room: 300 }), at("architecture", 4, { room: 300, height: 300 })]).toEqual([["loose", 248, 307], ["tight", 216, 275]])
    // Drawn, 219 by 871, fits 1280 across but not 720 down, and the stack drawn as wide as the room would fit both.
    expect(at("state", 2, { room: 1280, height: 720 })).toEqual(["drawn", 219, 871])
  })
})
