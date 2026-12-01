/**
 * Shared Mermaid writer helpers for accessibility lines, front-matter config blocks and quoted strings.
 * Kept out of `Source.ts` so the lazy entry's first chunk doesn't pay for writer helpers.
 */

/** A double-quoted string with backslashes, quotes and whitespace escapes encoded as Mermaid reads them. */
export const quoteEscaped = (value: string): string =>
  `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t")}"`

/** The `accTitle` and `accDescr` lines of a model, indented by `indent`. */
export const accLines = (
  model: Readonly<{ accTitle?: string | undefined; accDescr?: string | undefined }>,
  indent = "  "
): ReadonlyArray<string> => {
  const out: Array<string> = []
  if (model.accTitle !== undefined) out.push(`${indent}accTitle: ${model.accTitle}`)
  if (model.accDescr !== undefined) {
    if (model.accDescr.includes("\n")) {
      out.push(`${indent}accDescr {`, ...model.accDescr.split("\n").map((line) => `${indent}  ${line}`), `${indent}}`)
    } else {
      out.push(`${indent}accDescr: ${model.accDescr}`)
    }
  }
  return out
}

/** A YAML `config:` section for front matter, or empty when every value is undefined. */
export const configBlock = (
  section: string,
  entries: Readonly<Record<string, string | number | boolean | undefined>>
): ReadonlyArray<string> => {
  const lines: Array<string> = []
  for (const [key, value] of Object.entries(entries)) {
    if (value !== undefined) lines.push(`    ${key}: ${value}`)
  }
  return lines.length === 0 ? [] : ["config:", `  ${section}:`, ...lines]
}
