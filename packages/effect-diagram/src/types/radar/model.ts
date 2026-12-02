/**
 * Radar, part 1 of 4: the model Schema. Axes are the things measured, each a spoke from the middle; curves are the
 * things measured on every axis, each a shape around the middle. Both are parts keyed by their id, so look rules and
 * layout rules address them, and a curve holds one value per axis in the axes' order. The scale runs from `min` at
 * the middle to `max` at the rim in `ticks` rings, round or straight-sided.
 *
 * @since 1.0.0
 */
import * as Schema from "effect/Schema"
import * as Diagram from "../../Diagram.ts"
import { range } from "../../internal/chartModel.ts"
import * as Part from "../../Part.ts"

const said = (description: string) => ({ description })

export const Axis = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id.annotate(said("What a curve's value for this axis is found by; no two axes share one")),
    label: Schema.optionalKey(Schema.String.annotate(said("What is written past the axis's end; its id when left out")))
  }).annotate({ identifier: "Axis" }))()

export const Curve = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id.annotate(said("What the curve is called; no two curves share one")),
    label: Schema.optionalKey(Schema.String.annotate(said("What the legend writes; its id when left out"))),
    values: Schema.Array(Schema.Finite).annotate(said("One value for each axis, in the axes' order"))
  }).annotate({ identifier: "Curve" }))()

export const Model = /*#__PURE__*/ (() =>
  Schema.Struct({
    ...Diagram.fields,
    axes: Part.collection(Axis, { role: "item", label: "label" }).annotate(said("Clockwise from the top")),
    curves: Part.collection(Curve, { role: "item", label: "label" }),
    ticks: Schema.optionalKey(
      Schema.Int.check(range(0, 32)).annotate(said("The scale's rings, 0 to 32; 5 when left out"))
    ),
    min: Schema.optionalKey(Schema.Finite.annotate(said("The value at the middle; 0 when left out"))),
    max: Schema.optionalKey(Schema.Finite.annotate(said("The value at the rim; the largest value when left out"))),
    graticule: Schema.optionalKey(
      Schema.Literals(["circle", "polygon"]).annotate(said("Round rings, or straight-sided ones; round when left out"))
    ),
    legend: Schema.optionalKey(Schema.Boolean.annotate(said("Whether the legend is drawn; it is when left out"))),
    width: Schema.optionalKey(
      Schema.Finite.check(range(1)).annotate(
        said("The circle's width in px; 320 when left out, never wider than its room")
      )
    ),
    height: Schema.optionalKey(
      Schema.Finite.check(range(1)).annotate(said("The circle's height in px; 320 when left out"))
    )
  }).annotate({
    identifier: "Radar",
    title: "Radar chart",
    description: "Several things measured on the same axes, each a shape around the middle"
  }))()

export type Radar = typeof Model.Type
export type Axis = typeof Axis.Type
export type Curve = typeof Curve.Type
