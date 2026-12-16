/**
 * What a type's Mermaid grammar is written with, as the built-in types write theirs (`Grammar.make` reads and writes
 * the lines; `Mermaid.make` pairs the grammar with a diagram):
 *
 * - Lines: `joinLines`, `descrLines` (`opensDescr`) and `braced` cut a text into the lines a grammar reads;
 *   `csvRow` and `splitComma` cut one line; `metaOf` and `formatMeta` read and write `@{ ... }` metadata.
 * - Patterns: `header`, `directedHeader`, `stmt`, `rest`, `skipLine`, `direction`, `title`, `accTitle`, `accDescr`,
 *   `titles` and `readMeta`.
 * - Front matter: the fields `num`, `bool`, `str` and `oneOf`; what a writer puts there (`plainFront`, `chartFront`,
 *   `graphFront`, `orderFront`) and the lines it writes instead (`writeChartMeta`, `writeDescr`).
 * - Text: cleaning and quoting labels (`clean`, `quote`, `unquote` and `unescape` with their `Quoting`, `replaceWith`
 *   for a replacer function…), ids (`slug`, `uniqueId`, `idOf`), problems
 *   (`lossy`, `unsupported`, `warn`, `expected`), and a grammar state's fields (`Mut`, `opt`, `arr`).
 * - Styles and classes: Mermaid's CSS as look rules and back (`styleOf`, `cssOf`, `classDefLine`, `styleLine`,
 *   `ruleLine`, `carry`…), node brackets (`BRACKETS`), the spans a read keeps (`spans`, `ensure`, `flushSpans`), and
 *   group blocks that own what is first named inside them (`Group`, `openGroup`, `closeOwner`).
 * - Sections, as the order types use them: `section`, `inSection`, `writeSectioned`.
 * - Trees written as indented outlines: `TreeState`, `initTree`, `pushTree`, `onceHeader`, `checkId`, `writeTree`.
 *
 * @since 1.0.0
 */
export * from "../internal/formats/mermaid/meta.ts"
export * from "../internal/formats/mermaid/order.ts"
export * from "../internal/formats/mermaid/scan.ts"
export * from "../internal/formats/mermaid/style.ts"
export * from "../internal/formats/mermaid/text.ts"
export * from "../internal/formats/mermaid/tree.ts"
