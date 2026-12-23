/**
 * What a type's Mermaid form is written with, as the built-in types write theirs. A `Form` is a line form of
 * `Grammar` and what front matter carries besides (`Setting`s); `Mermaid.make` pairs it with a diagram.
 *
 * - Statements: `meta` (titles and descriptions), `direction`, `styles` (`classDef`, `class` and `style` lines), `skip`.
 * - Pieces of a line: `heading`, `words`, `classes`, `className`, `dropped`, `SECTION`, and the texts `LABEL`, `QUOTED`
 *   and `bare`.
 * - Lines: `lines`, `joinLines`, `descrLines` and `braced` cut a text into the lines a form reads; `metaOf` and
 *   `formatMeta` read and write `@{ ... }` metadata.
 * - Text: labels (`clean`, `quote`, `unquote`, `unescape`…), ids (`slug`, `dashSlug`, `idOf`), and Mermaid's CSS as look
 *   rules and back (`styleOf`, `cssOf`, `ruleLine`, `carry`).
 *
 * @since 1.0.0
 */
export * from "../internal/formats/mermaid/form.ts"
export * from "../internal/formats/mermaid/scan.ts"
export * from "../internal/formats/mermaid/style.ts"
export * from "../internal/formats/mermaid/text.ts"
