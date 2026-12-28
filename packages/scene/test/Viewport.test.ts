/** Viewports: the sizes and the clear margins their docs name, and the room those margins leave. */
import * as Viewport from "@effect-diagram/scene/Viewport"
import { describe, expect, it } from "@effect/vitest"
import { pipe } from "effect/Function"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"

const decode = Schema.decodeUnknownOption(Viewport.Schema)
const encode = Schema.encodeUnknownOption(Viewport.Schema)

const branded = (fields: Viewport.ViewportOptions) => ({ [Viewport.TypeId]: Viewport.TypeId, ...fields })

describe("the ready viewports", () => {
  const cases: ReadonlyArray<readonly [name: string, typeof Viewport.og, Viewport.ViewportOptions]> = [
    ["vertical", Viewport.vertical, { width: 1080, height: 1920, safe: { top: 220, bottom: 420 } }],
    ["landscape", Viewport.landscape, { width: 1920, height: 1080 }],
    ["square", Viewport.square, { width: 1080, height: 1080 }],
    ["slide", Viewport.slide, { width: 1600, height: 900, safe: { top: 60, right: 80, bottom: 60, left: 80 } }],
    ["og", Viewport.og, { width: 1200, height: 630 }]
  ]
  for (const [name, preset, fields] of cases) {
    it(`${name} has its own size and clear margins`, () => {
      expect(preset()).toStrictEqual(branded(fields))
    })

    it(`${name} takes what it is given, and keeps its own for what is undefined`, () => {
      const own = { width: 10, height: 20, safe: { left: 1 }, fit: "cover", backdrop: "canvas" } as const
      expect(preset(own)).toStrictEqual(branded(own))
      const nothing = { width: undefined, height: undefined, safe: undefined, fit: undefined, backdrop: undefined }
      expect(preset(nothing)).toStrictEqual(preset())
    })
  }
})

describe("Viewport.make", () => {
  it("holds what it is given and no key for the rest", () => {
    expect(Viewport.make({ width: 3, height: 4 })).toStrictEqual(branded({ width: 3, height: 4 }))
    const full = { width: 3, height: 4, safe: { top: 1 }, fit: "none", backdrop: "#ffffff" } as const
    expect(Viewport.make(full)).toStrictEqual(branded(full))
  })

  it("is told by its brand", () => {
    expect(Viewport.isViewport({ ...Viewport.og(), width: 5 })).toBe(true)
    for (const other of [undefined, null, 3, { width: 3, height: 4 }, { [Viewport.TypeId]: "other" }]) {
      expect(Viewport.isViewport(other), JSON.stringify(other)).toBe(false)
    }
  })

  it("is changed one field at a time", () => {
    const view = Viewport.slide()
    expect(Viewport.withFit(view, "cover")).toStrictEqual({ ...view, fit: "cover" })
    expect(Viewport.withSafe(view, { top: 1 })).toStrictEqual({ ...view, safe: { top: 1 } })
    expect(Viewport.withBackdrop(view, "canvas")).toStrictEqual({ ...view, backdrop: "canvas" })
    expect(pipe(view, Viewport.withFit("cover"), Viewport.withSafe({ top: 1 }), Viewport.withBackdrop("canvas")))
      .toStrictEqual({ ...view, fit: "cover", safe: { top: 1 }, backdrop: "canvas" })
  })
})

describe("Viewport.Schema", () => {
  it("brands what it decodes, and writes it without its brand", () => {
    const plain = { width: 0.5, height: 1, safe: { top: 2 }, fit: "contain", backdrop: "canvas" } as const
    expect(decode(plain)).toEqual(Option.some(Viewport.make(plain)))
    expect(encode(Viewport.make(plain))).toEqual(Option.some(plain))
  })

  const wrong: ReadonlyArray<readonly [name: string, fields: object]> = [
    ["no width", { width: 0 }],
    ["a width under 0", { width: -1 }],
    ["a height that is not finite", { height: Infinity }],
    ["a height that is no number", { height: NaN }],
    ["a margin that is no number", { safe: { top: NaN } }],
    ["a fit it does not know", { fit: "stretch" }]
  ]
  for (const [name, fields] of wrong) {
    it(`refuses ${name}`, () => {
      expect(decode({ width: 3, height: 4, ...fields })).toEqual(Option.none())
    })
  }
})

describe("Viewport.safeBox", () => {
  it("is the frame without its clear margins, each taken from its own side", () => {
    const view = Viewport.make({ width: 100, height: 200, safe: { top: 1, right: 20, bottom: 30, left: 4 } })
    expect(Viewport.safeBox(view)).toEqual({ x: 4, y: 1, width: 76, height: 169 })
  })

  it("is the whole frame where no margin is given", () => {
    const whole = { x: 0, y: 0, width: 100, height: 200 }
    expect(Viewport.safeBox({ width: 100, height: 200 })).toEqual(whole)
    expect(Viewport.safeBox({ width: 100, height: 200, safe: {} })).toEqual(whole)
  })

  it("has no room, not less than none, where the margins meet", () => {
    const found = Viewport.safeBox({ width: 10, height: 10, safe: { top: 6, bottom: 6, left: 8, right: 8 } })
    expect(found).toEqual({ x: 8, y: 6, width: 0, height: 0 })
  })
})
