import * as Array from "effect/Array"
/** Words a type's `describe` says with, as the catalog's own do: every built-in type says its alt text with `says`. */

/**
 * A count and the word for what it counts, the one for 1 and the other for any other number, both given as ICU plural
 * messages give them, so no plural is made from its singular: `counted(1, "section", "sections")` is "1 section",
 * `counted(0, "category", "categories")` "0 categories".
 */
export const counted = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

/** A count as `counted` takes it: how many, the word for one, the word for any other number. */
export type Count = readonly [n: number, one: string, many: string]

/** What a drawing's description says, in the order `says` says it. */
export interface Says {
  /** The title the drawing shows; absent or empty, the description starts with the kind. */
  readonly title?: string | undefined
  /** What the drawing is, with no article: "flowchart", "Gantt chart", "entity-relationship diagram". */
  readonly kind: string
  /** Its counts, said after "of" as a list: "3 steps, 2 lines and 1 group". None: no "of". */
  readonly counts?: ReadonlyArray<Count> | undefined
  /** What its parts sit in, said after "in": "in 2 sections". */
  readonly within?: Count | undefined
  /** What else the head says, as given after the counts (", from 2024-01-02 to 2024-02-01"). */
  readonly detail?: string | undefined
  /** Its parts by name, after a colon: the first `most` of them, the rest counted ("A; B; C; D and 2 more"). */
  readonly items?: ReadonlyArray<string> | undefined
  /** How many `items` it names, 4 unless given (`Infinity`: all, as a chart says each of its values). */
  readonly most?: number | undefined
  /** Lines said under the head, each on its own line as given ("- A: bits 0-7"). */
  readonly lines?: ReadonlyArray<string> | undefined
}

/** A list said as English says one: "a", "a and b", "a, b and c". */
export const listed = (words: ReadonlyArray<string>): string =>
  words.length < 2 ? Array.join(words, "") : `${Array.join(words.slice(0, -1), ", ")} and ${words.at(-1)}`

/** Parts by the name a reader hears: each one's label, else its id. */
export const namesOf = (
  parts: ReadonlyArray<{ readonly id: string; readonly label?: string | undefined }>
): Array<string> => Array.map(parts, (p) => p.label ?? p.id)

/**
 * A drawing's description, as every built-in type says it: `<title>: a <kind> of <counts> in <within><detail>:
 * <items>.`, then its `lines`. Untitled, it starts "A <kind>". `says({ title: "Plan", kind: "flowchart", counts:
 * [[3, "step", "steps"], [2, "line", "lines"]], items: ["A", "B", "C"] })` is "Plan: a flowchart of 3 steps and 2
 * lines: A; B; C."
 */
export const says = (s: Says): string => {
  const an = /^[aeio]/i.test(s.kind)
  const head = s.title === undefined || s.title === ""
    ? `${an ? "An" : "A"} ${s.kind}`
    : `${s.title}: ${an ? "an" : "a"} ${s.kind}`
  const counts = s.counts === undefined || s.counts.length === 0
    ? ""
    : ` of ${listed(Array.map(s.counts, ([n, one, many]) => counted(n, one, many)))}`
  const within = s.within === undefined ? "" : ` in ${counted(...s.within)}`
  const items = s.items ?? []
  const most = s.most ?? 4
  const more = items.length > most ? ` and ${items.length - most} more` : ""
  const named = items.length === 0 ? "" : `: ${Array.join(items.slice(0, most), "; ")}${more}`
  return Array.join([`${head}${counts}${within}${s.detail ?? ""}${named}.`, ...(s.lines ?? [])], "\n")
}
