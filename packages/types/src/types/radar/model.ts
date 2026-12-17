/**
 * Radar, part 1 of 4: the model Schema. Axes are the things measured, each a spoke from the middle; curves are the
 * things measured on every axis, each a shape around the middle. Both are parts keyed by their id, so look rules and
 * layout rules address them, and a curve holds one value per axis in the axes' order. The scale runs from `min` at
 * the middle to `max` at the rim in `ticks` rings, round or straight-sided.
 *
 * @since 1.0.0
 */
import * as M from "@effect-diagram/core/kit/Model"
import * as Part from "@effect-diagram/doc/Part"
import * as Schema from "effect/Schema"

/** The scale's rings when `ticks` is absent. */
export const TICKS = 5
/** The value at the middle when `min` is absent. */
export const MIN = 0
/** The circle's width and height in px when either is absent. */
export const SIZE = 320

export const Axis = /*#__PURE__*/ (() =>
  M.struct({
    id: M.id("What a curve's value for this axis is found by; no two axes share one"),
    label: M.optStr("What is written past the axis's end; its id when left out")
  }, "Axis"))()

export const Curve = /*#__PURE__*/ (() =>
  M.struct({
    id: M.id("What the curve is called; no two curves share one"),
    label: M.optStr("What the legend writes; its id when left out"),
    values: Schema.Array(Schema.Finite).annotate(M.said("One value for each axis, in the axes' order"))
  }, "Curve"))()

const _Model = /*#__PURE__*/ (() =>
  M.model({
    axes: Part.collection(Axis, { role: "item", label: "label" }).annotate(M.said("Clockwise from the top")),
    curves: Part.collection(Curve, { role: "item", label: "label" }),
    ticks: M.optInt(0, 32, `The scale's rings, 0 to 32; ${TICKS} when left out`),
    min: M.opt(Schema.Finite.annotate(M.said(`The value at the middle; ${MIN} when left out`))),
    max: M.opt(Schema.Finite.annotate(M.said("The value at the rim; the largest value when left out"))),
    graticule: M.optLit(["circle", "polygon"], "Round rings, or straight-sided ones; round when left out"),
    legend: M.optBool("Whether the legend is drawn; it is when left out"),
    width: M.px(1, undefined, `The circle's width in px; ${SIZE} when left out, never wider than its room`),
    height: M.px(1, undefined, `The circle's height in px; ${SIZE} when left out`)
  }, {
    identifier: "Radar",
    title: "Radar chart",
    description: "Several things measured on the same axes, each a shape around the middle"
  }))()

export interface Radar extends M.Of<typeof _Model> {}
export type Axis = typeof Axis.Type
export type Curve = typeof Curve.Type
export const Model: Schema.Codec<Radar, unknown> = _Model
