/**
 * Quadrant chart, part 1 of 4: the model Schema. Points placed on a square by two measures from 0 to 1, in four
 * named quadrants, with words for each axis's two ends. Points are parts keyed by their label, so look rules and
 * layout rules address them. A point may take a radius and colours, its own or a named class's, as Mermaid's do:
 * a class carries a radius, which a look rule cannot.
 *
 * @since 1.0.0
 */
import * as M from "@effect-diagram/core/kit/Model"
import * as Part from "@effect-diagram/doc/Part"
import * as Schema from "effect/Schema"

const style = () => ({
  radius: M.px(0, 500, "The dot's radius in px; 5 when left out"),
  color: M.optStr("The dot's fill, a CSS colour; the look's when left out"),
  strokeColor: M.optStr("The dot's outline, a CSS colour; drawn when there is a strokeWidth"),
  strokeWidth: M.px(0, 200, "The outline's width in px")
})

export const Style = /*#__PURE__*/ (() => M.struct(style(), "QuadrantStyle"))()

export const Point = /*#__PURE__*/ (() =>
  M.struct({
    label: M.nonEmpty("What the point is called, written beside it; no two points share one"),
    x: M.numRange(0, 1, "How far across, from 0 at the left to 1 at the right"),
    y: M.numRange(0, 1, "How far up, from 0 at the bottom to 1 at the top"),
    class: M.optStr("The name of a style in `classes` that the point takes; its own style wins"),
    ...style()
  }, "Point"))()

const axisEnds = (description: string) =>
  M.opt(
    Schema.Struct({
      low: M.optStr("What the axis's start, at the left or the bottom, stands for"),
      high: M.optStr("What the axis's end, at the right or the top, stands for")
    }).annotate(M.said(description))
  )

const _Model = /*#__PURE__*/ (() =>
  M.model({
    xAxis: axisEnds("What the axis across measures, at its left and right ends"),
    yAxis: axisEnds("What the axis up measures, at its bottom and top ends"),
    quadrants: M.opt(
      Schema.Struct({
        topRight: M.optStr("Mermaid's quadrant-1"),
        topLeft: M.optStr("Mermaid's quadrant-2"),
        bottomLeft: M.optStr("Mermaid's quadrant-3"),
        bottomRight: M.optStr("Mermaid's quadrant-4")
      }).annotate(M.said("The name of each quarter of the chart"))
    ),
    points: Part.collection(Point, { role: "item", id: "label", label: "label" }),
    classes: M.opt(Schema.Record(M.nonEmpty(), Style).annotate(M.said("Styles points share, by name"))),
    width: M.px(100, 4000, "The chart's width in px, 100 to 4000; 500 when left out"),
    height: M.px(100, 4000, "The chart's height in px, 100 to 4000; 500 when left out")
  }, {
    identifier: "QuadrantChart",
    title: "Quadrant chart",
    description: "Points placed on a square by two measures, in four named quadrants"
  }))()

export interface QuadrantChart extends M.Of<typeof _Model> {}
export type Point = typeof Point.Type
export type Style = typeof Style.Type
export const Model: Schema.Codec<QuadrantChart, unknown> = _Model
