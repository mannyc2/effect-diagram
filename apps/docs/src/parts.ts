/**
 * A type's parts in words, read from the marks in its Schema (`Diagram.catalog`, which `Part.catalog` builds from
 * `Part.collection` and `Part.ref`): the type pages and the plain guide both list parts this way.
 */
import type * as Diagram from "effect-diagram/Diagram"

const roleWords: Readonly<Record<string, string>> = {
  node: "what it draws as boxes or points",
  edge: "the lines between them",
  group: "what holds other parts",
  item: "entries placed on a scale or a track",
  note: "notes beside the drawing"
}

/** One Markdown list line per collection: its key, its role, its id field and the fields that name other parts. */
export const partLines = (diagram: Diagram.Any): ReadonlyArray<string> =>
  diagram.catalog.collections.map((c) => {
    const naming = diagram.catalog.refs.filter((r) => r.from === c.key).map((r) =>
      `its \`${r.at.join(".")}\` names one of \`${r.to.join("` or `")}\`${r.optional ? ", when set" : ""}`
    )
    return `- \`${c.key}\`: ${roleWords[c.role] ?? c.role}, each known by its \`${c.id}\`${
      naming.length === 0 ? "" : `; ${naming.join("; ")}`
    }.`
  })
