/**
 * Schema atoms shared across diagram models, so repeated fields and descriptions are written once.
 * Every export is pure so Bun drops this module from bundles that only draw or parse Mermaid.
 */
import { Schema } from "effect"
import { ClassName } from "../model/DiagramSchema.ts"

/** Heading and screen-reader fields for chart models whose keys are omitted when absent. */
export const ChartAcc = /* @__PURE__ */ (() => ({
  title: Schema.optionalKey(Schema.String.annotate({ description: "The chart's heading" })),
  accTitle: Schema.optionalKey(Schema.String.annotate({ description: "The words a screen reader gives the chart in place of its title" })),
  accDescr: Schema.optionalKey(Schema.String.annotate({ description: "A longer description a screen reader gives after the title" }))
}))()

/** Title and screen-reader fields for diagram models whose fields accept `undefined`. */
export const DiagramAcc = /* @__PURE__ */ (() => ({
  title: Schema.optional(Schema.String.annotate({ description: "The diagram's title" })),
  accTitle: Schema.optional(Schema.String.annotate({ description: "A short name a screen reader gives the drawing" })),
  accDescr: Schema.optional(Schema.String.annotate({ description: "A longer description a screen reader gives the drawing" }))
}))()

/** Inline CSS by property, kept to the allow-list a style may set. */
export const StyleRecord = /* @__PURE__ */ (() =>
  Schema.Record(Schema.String, Schema.String).annotate({
    description: "Inline CSS by property, kept to the ones a style may set: fill, stroke, colour, widths and dashes"
  }))()

/** The four flow directions shared by UML and ER graph diagrams. */
export const Direction = /* @__PURE__ */ (() =>
  Schema.Literals(["TB", "BT", "LR", "RL"]).annotate({
    description: "The way it reads: TB from the top down, BT from the bottom up, LR left to right, RL right to left"
  }))()

/** A positive whole number, one or more. */
export const PositiveInt = /* @__PURE__ */ (() => Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)))()

/** Style class ids referenced by a part. */
export const StyleClasses = /* @__PURE__ */ (() => Schema.Array(Schema.String).annotate({ description: "The ids of the styles it takes" }))()

/** A named set of inline CSS properties that diagram parts reference by class id. */
export const styleClass = (description: string, title = "Style") =>
  Schema.Struct({ id: ClassName, style: StyleRecord }).annotate({ title, description })
