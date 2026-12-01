/**
 * Layers by part (the parcel library's IDEAS.md, item 10, which its table gives step 8): a type's Schema names the
 * layer each of its parts is drawn in, `Part.named("eye", { layer: "eyes" })`; a figure's drawing puts each mark of
 * the part in that layer, a mark under a part of a layer of its own in that one; `Picture.layers` lists them; and the
 * SVG writes each run of one layer's marks in a group of its own, `<g data-layer>`, so a page moves or hides a layer
 * as one, as the character studio grouped its parts by hand.
 */
import { describe, expect, it } from "@effect/vitest"
import { pipe, Schema } from "effect"
import { Figure, type Mark, Part, Picture, Svg, Type } from "effect-diagram"

const Brow = Schema.Struct({ id: Schema.String }).annotate(Part.named("brow", { layer: "brows" }))
const Lash = Schema.Struct({ id: Schema.String }).annotate(Part.named("lash"))
const Eye = Schema.Struct({ id: Schema.String, brow: Brow, lash: Lash }).annotate(Part.named("eye", { layer: "eyes" }))
const Mouth = Schema.Struct({ id: Schema.String }).annotate(Part.named("mouth", { layer: "mouth" }))
const FaceModel = Schema.Struct({ eyes: Schema.Array(Eye), mouth: Mouth })
type Face = typeof FaceModel.Type

const box = (id: string, of: Mark.Of, x: number): Mark.Mark => ({ id, role: "node", of, shape: { type: "box", x, y: 0, width: 8, height: 8 } })

/** A face drawn in one pass: its head, each eye with its pupil and its lash, the mouth, and each brow last, over the rest. */
const face: Type.Type<Face> = Type.make<Face>({
  name: "face",
  title: () => "A face",
  check: () => [],
  draw: (model) => ({
    title: "A face",
    width: 100,
    height: 40,
    marks: [
      box("head", [], 0),
      ...model.eyes.flatMap((eye, at) => [
        box(`eye:${eye.id}`, ["eyes", at], 10 + at * 30),
        box(`pupil:${eye.id}`, ["eyes", at, "id"], 12 + at * 30),
        box(`lash:${eye.id}`, ["eyes", at, "lash"], 10 + at * 30)
      ]),
      box("mouth", ["mouth"], 40),
      ...model.eyes.map((eye, at) => box(`brow:${eye.id}`, ["eyes", at, "brow"], 10 + at * 30))
    ]
  }),
  describe: (model) => `A face of ${model.eyes.length} eyes`
})

const Face = { type: face, Model: FaceModel }

const FACE: Face = {
  eyes: [{ id: "left", brow: { id: "left" }, lash: { id: "left" } }, { id: "right", brow: { id: "right" }, lash: { id: "right" } }],
  mouth: { id: "smile" }
}

/** Each mark's layer, by its id, none where it's in none. */
const layersOf = (picture: Mark.Picture): Readonly<Record<string, string | undefined>> =>
  Object.fromEntries(picture.marks.map((mark) => [mark.id, mark.layer]))

describe("layers by part", () => {
  it("are named on a part's Schema, beside its name, and read with its parts", () => {
    expect(Part.named("eye", { layer: "eyes" })).toEqual({ "effect-diagram/part": { name: "eye", layer: "eyes" } })
    const parts = Part.fromSchema(FaceModel)
    expect([parts["eye"]?.layer, parts["brow"]?.layer, parts["mouth"]?.layer, parts["diagram"]?.layer]).toEqual(["eyes", "brows", "mouth", undefined])
  })

  it("put each mark a figure draws in its part's layer, a mark under a part of no layer in the layer round it, one under a part of a layer of its own in that one, and the rules' paint keeps them", () => {
    const drawn = pipe(Figure.make(Face), Figure.rule({ select: { brow: "left" }, set: { fill: "accent" } }), Figure.draw(FACE))
    expect(layersOf(drawn)).toEqual({
      head: undefined,
      "eye:left": "eyes",
      "pupil:left": "eyes",
      "lash:left": "eyes",
      "eye:right": "eyes",
      "pupil:right": "eyes",
      "lash:right": "eyes",
      mouth: "mouth",
      "brow:left": "brows",
      "brow:right": "brows"
    })
    expect(drawn.marks.find((mark) => mark.id === "brow:left")?.fill).toBe("accent")
  })

  it("aren't the type's own: a type drawn without its Schema puts no mark in one", () => {
    expect(face.draw(FACE).marks.filter((mark) => mark.layer !== undefined)).toEqual([])
  })

  it("are listed in the order the picture first draws each", () => {
    expect(Picture.layers(Figure.draw(Figure.make(Face), FACE))).toEqual(["eyes", "mouth", "brows"])
    expect(Picture.layers(face.draw(FACE))).toEqual([])
  })

  it("are each run of one layer's marks in a group of its own in the SVG, in the order they're painted, and a picture in none is written as before", () => {
    const svg = Svg.render(Figure.draw(Figure.make(Face), FACE), { theme: "none" })
    // Each group's layer and the marks after it, up to the next group: the last group is the drawing's last.
    const groups = svg.split('<g data-layer="').slice(1).map((chunk) => [chunk.slice(0, chunk.indexOf('"')), [...chunk.matchAll(/data-mark="ed-([^"]+)"/g)].map(([, id]) => id)])
    expect(groups).toEqual([["eyes", ["eye:left", "pupil:left", "lash:left", "eye:right", "pupil:right", "lash:right"]], ["mouth", ["mouth"]], ["brows", ["brow:left", "brow:right"]]])
    expect(svg.indexOf('data-mark="ed-head"') < svg.indexOf("data-layer")).toBe(true)
    expect(Svg.render(face.draw(FACE), { theme: "none" })).not.toContain("data-layer")
  })
})
