/**
 * The text formats the docs read: Mermaid, or a data format of a diagram's first type. Its own module, so a page
 * document (`Page.ts`) can name them without the example metadata's type table, and the character's chunk, which
 * decodes page documents in the browser, carries no type's code.
 */
export const formats = ["mermaid", "yaml", "json", "lines"] as const
export type Format = (typeof formats)[number]
