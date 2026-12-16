/**
 * A scene's ids as paths, each joint with one writer, so marks and groups are named alike wherever they are drawn:
 *
 * - `.` joins a node's number under its parent's id (`v.0`, `card:a.1`: `child`), and the mark a node or mark draws
 *   beside its own (`e1.label`, `e1.head0`: `sub`);
 * - `/` scopes an id a scene brings under the node or placement it is drawn in (`x/m`: `under`, read by `within`);
 * - `#` tells a later drawing of an id held already from the first (`card:a#2`: `nth`; the first free one `again`, `apart`).
 *
 * An id may hold any of the three itself (a part key, `nodes/a`, holds a `/`); these only join, they never split.
 */
import * as String from "effect/String"

/** A node's id by its number under its parent's: `v.0` under `v`. */
export const child = (parent: string, index: number): string => `${parent}.${index}`

/** The id of a mark something draws beside its own, by its role: `e1.label`, `e1.gap`, `e1.head0`. */
export const sub = (id: string, role: string): string => `${id}.${role}`

/** An id a scene brings, scoped under the stem it is drawn with: `x/m`. */
export const under = (stem: string, id: string): string => `${stem}/${id}`

/** Whether an id is one scoped under the stem (`under`). */
export const isUnder = (stem: string, id: string): boolean => String.startsWith(id, `${stem}/`)

/** Whether an id is the stem or one scoped under it. */
export const within = (stem: string, id: string): boolean => id === stem || isUnder(stem, id)

/** The `n`th drawing of an id: `card:a#2`. */
export const nth = (id: string, n: number): string => `${id}#${n}`

/** The first `nth` drawing of an id, from 2, that `taken` does not hold. */
export const again = (id: string, taken: (id: string) => boolean): string => {
  let n = 2
  while (taken(nth(id, n))) n++
  return nth(id, n)
}

/** An id, or while `taken` holds it, its first `nth` drawing that `taken` does not hold (`again`). */
export const apart = (taken: ReadonlySet<string>, id: string): string =>
  taken.has(id) ? again(id, (x) => taken.has(x)) : id
