/**
 * Quadrant chart, part 1 of 4: the model Schema. Points placed on a square by two measures from 0 to 1, in four
 * named quadrants, with words for each axis's two ends. Points are parts keyed by their label, so look rules and
 * layout rules address them. A point may take a radius and colours, its own or a named class's, as Mermaid's do:
 * a class carries a radius, which a look rule cannot.
 *
 * @since 1.0.0
 */
import * as Schema from "effect/Schema"
import * as Diagram from "../../Diagram.ts"
import { range } from "../../internal/chartModel.ts"
import * as Part from "../../Part.ts"

const said = (description: string) => ({ description })
const text = (description: string) => Schema.optionalKey(Schema.String.annotate(said(description)))
const px = (description: string) => Schema.optionalKey(Schema.Finite.check(range(0)).annotate(said(description)))
const unit = (description: string) => Schema.Finite.check(range(0, 1)).annotate(said(description))

const style = () => ({
  radius: px("The dot's radius in px; 5 when left out"),
  color: text("The dot's fill, a CSS colour; the look's when left out"),
  strokeColor: text("The dot's outline, a CSS colour; drawn when there is a strokeWidth"),
  strokeWidth: px("The outline's width in px")
})

export const Style = /*#__PURE__*/ (() => Schema.Struct(style()).annotate({ identifier: "Style" }))()

export const Point = /*#__PURE__*/ (() =>
  Schema.Struct({
    label: Schema.String.annotate(said("What the point is called, written beside it; no two points share one")),
    x: unit("How far across, from 0 at the left to 1 at the right"),
    y: unit("How far up, from 0 at the bottom to 1 at the top"),
    class: text("The name of a style in `classes` that the point takes; its own style wins"),
    ...style()
  }).annotate({ identifier: "Point" }))()

const ends = (description: string) =>
  Schema.optionalKey(
    Schema.Struct({
      low: text("What the axis's start, at the left or the bottom, stands for"),
      high: text("What the axis's end, at the right or the top, stands for")
    }).annotate(said(description))
  )

export const Model = /*#__PURE__*/ (() =>
  Schema.Struct({
    ...Diagram.fields,
    xAxis: ends("What the axis across measures, at its left and right ends"),
    yAxis: ends("What the axis up measures, at its bottom and top ends"),
    quadrants: Schema.optionalKey(
      Schema.Struct({
        topRight: text("Mermaid's quadrant-1"),
        topLeft: text("Mermaid's quadrant-2"),
        bottomLeft: text("Mermaid's quadrant-3"),
        bottomRight: text("Mermaid's quadrant-4")
      }).annotate(said("The name of each quarter of the chart"))
    ),
    points: Part.collection(Point, { role: "item", id: "label", label: "label" }),
    classes: Schema.optionalKey(Schema.Record(Schema.String, Style).annotate(said("Styles points share, by name"))),
    width: Schema.optionalKey(
      Schema.Finite.check(range(1)).annotate(said("The chart's width in px, 100 to 4000; 500 when left out"))
    ),
    height: Schema.optionalKey(
      Schema.Finite.check(range(1)).annotate(said("The chart's height in px, 100 to 4000; 500 when left out"))
    )
  }).annotate({
    identifier: "QuadrantChart",
    title: "Quadrant chart",
    description: "Points placed on a square by two measures, in four named quadrants"
  }))()

export type QuadrantChart = typeof Model.Type
export type Point = typeof Point.Type
export type Style = typeof Style.Type
