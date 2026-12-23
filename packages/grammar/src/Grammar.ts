/**
 * Line forms: one description of a type's lines, which reads a text into a model and writes a model as a text.
 *
 * A `Piece` is a bit of a line: a regex source, what its groups put into a part, and the text a part gives back. `line`
 * joins pieces and the text between them. A `Statement` says what a line is for: a new part (`add`), a part by its id
 * (`part`), a group that holds the parts its lines name (`group`), one more line of a part (`on`), or fields of the
 * model (`own`). What a reference names and which field holds a part's group are the diagram's catalog's to say.
 *
 * @since 4.0.0
 */
export * from "./internal/formats/engine.ts"
export * from "./internal/formats/pieces.ts"
export * from "./internal/formats/statements.ts"
