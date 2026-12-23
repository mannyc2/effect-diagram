/**
 * The author's layout rules, for a type that places its parts itself: a rule's targets as the names the drawing gives
 * its parts (`targetsOf`, `named`), `Nudge` where moving keeps meaning, and every other rule `unhonored`. The draw
 * says a look rule's (`internal/look/style.ts`).
 */
import * as Part from "@effect-diagram/doc/Part"
import * as Array from "effect/Array"
import * as Option from "effect/Option"

/** A part as a layout rule names it: its collection, its key, its element, and its name in the drawing (`tasks/a`). */
export type Named = readonly [collection: string, key: string, element: unknown, name: string]

const names = (id: string, [c, k, , n]: Named) => id === n || id === k || id === Part.key({ collection: c, id: k })

/**
 * What an id names: the parts it names in the first collection where it names one, by key, `collection/key` or name
 * (a section drawn in runs is each run), else itself, a name the drawing may have of its own (`plot`).
 */
export const named = (id: string, parts: ReadonlyArray<Named>): Array<string> =>
  Option.match(Array.findFirst(parts, (p) => names(id, p)), {
    onNone: () => [id],
    onSome: (first) => Array.flatMap(parts, (p) => (p[0] === first[0] && names(id, p) ? [p[3]] : []))
  })

const isIds = (u: ReadonlyArray<string> | Part.Select): u is ReadonlyArray<string> => Array.isArray(u)

/** A layout rule's targets as names in the drawing, once each: what each id names, or each part a selector picks. */
export const targetsOf = (
  targets: ReadonlyArray<string> | Part.Select,
  parts: ReadonlyArray<Named>,
  type: string
): Array<string> => [
  ...new Set(
    isIds(targets)
      ? Array.flatMap(targets, (id) => named(id, parts))
      : Array.flatMap(parts, ([c, k, e, n]) => (Part.picks(targets, type, c, k, e) ? [n] : []))
  )
]
