/**
 * A type's parts in words, read from the marks in its Schema (`Diagram.catalog`, which `Part.catalog` builds from
 * `Part.collection` and `Part.ref`): the type pages and the plain guide both list parts this way.
 */
import type * as Diagram from "effect-diagram/Diagram"
import * as Array from "effect/Array"

const roleWords: Readonly<Record<string, string>> = {
  node: "what it draws as boxes or points",
  edge: "the lines between them",
  group: "what holds other parts",
  item: "entries placed on a scale or a track",
  note: "notes beside the drawing"
}

/** One Markdown list line per collection: its key, its role, its id field and the fields that name other parts. */
export const partLines = (diagram: Diagram.Any): ReadonlyArray<string> =>
  Array.map(diagram.catalog.collections, (c) => {
    const naming = Array.map(Array.filter(diagram.catalog.refs, (r) => r.from === c.key), (r) => {
      const when = r.optional ? ", when set" : ""
      return `its \`${Array.join(r.at, ".")}\` names one of \`${Array.join(r.to, "` or `")}\`${when}`
    })
    return `- \`${c.key}\`: ${roleWords[c.role] ?? c.role}, each known by its \`${c.id}\`${
      naming.length === 0 ? "" : `; ${Array.join(naming, "; ")}`
    }.`
  })
