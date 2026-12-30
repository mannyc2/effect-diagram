/** A shape and a style tested as the plain data they are: no runtime, no layer, no picture to compare. */
import { expect, it } from "@effect/vitest"
import * as Scene from "effect-diagram/Scene"
import * as Shape from "effect-diagram/Shape"
import { shapeSound } from "effect-diagram/testing"
import * as Array from "effect/Array"
import * as Record from "effect/Record"
import { mule } from "../src/cast.ts"
import { engraved } from "../src/looks.ts"

it("a mule keeps to its box and is made of what the looks can paint", () => {
  expect(shapeSound(mule, { materials: Record.keys(engraved.finish?.surfaces ?? {}) })).toMatchObject({ ok: true })
})

it("an engraving cuts what lies in shade closer than what is lit", () => {
  const scene = Shape.drawn({ width: 200, height: 100, look: engraved }, (brush) => {
    brush.body("lit", "M0 0H90V90H0Z", "metal", "lit")
    brush.body("shade", "M100 0H190V90H100Z", "metal", "shade")
  })
  const fills = Array.map(Scene.finished(scene, { sheet: false }).marks, (mark) => mark.paint?.fill)
  expect(fills).toEqual(["cut90/4", "cut90/8"])
})
