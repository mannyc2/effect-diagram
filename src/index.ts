// The root entry, effect-diagram: the core, by the names a page imports. A type draws its model as a Picture of
// marks (`Type`, `Picture`, `Mark`), which `Svg` writes as a string and effect-diagram/board's `Board` shows to a
// reader, and `Motion` and `Diff` play and say what changes from one picture to the next. A `Figure` draws a type's
// model with a look of its own (`Look`), which may hold forms by room (`Form`), and a `Drawer` draws a figure with a
// host's choices, such as its `Font` and the `Algorithm` each type is placed by. A text is read and drawn through
// `Format`, with the formats a caller provides as `Format.Formats`. The types are effect-diagram/types', Mermaid's
// grammars effect-diagram/mermaid's, and the data formats effect-diagram/formats'.
export * as Algorithm from "./draw/Algorithm.ts"
export * as Channel from "./model/Channel.ts"
export * as Diff from "./scene/Diff.ts"
export * as Drawer from "./draw/Drawer.ts"
export * as Figure from "./draw/Figure.ts"
export * as Font from "./text/Font.ts"
export * as Form from "./draw/Form.ts"
export * as Format from "./draw/Format.ts"
export * as Guide from "./model/Guide.ts"
export * as Limits from "./draw/Limits.ts"
export * as Look from "./model/Look.ts"
export * as Mark from "./model/Mark.ts"
export * as Motion from "./picture/Motion.ts"
export * as Paint from "./picture/Paint.ts"
export * as Panel from "./draw/Panel.ts"
export * as Part from "./model/Part.ts"
export * as Picture from "./picture/Picture.ts"
export * as Problem from "./model/Problem.ts"
export * as Rule from "./model/Rule.ts"
export * as Selector from "./model/Selector.ts"
export * as Svg from "./picture/Svg.ts"
export * as Type from "./draw/Type.ts"
export * as View from "./picture/View.ts"
