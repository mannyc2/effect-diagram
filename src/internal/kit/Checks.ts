/**
 * The problems a model check finds, written once across chart and graph types: a number outside its range, a word
 * that isn't one of its choices, two rows with one key, a missing reference with the nearest suggestion, and parent
 * containment / cycle checks.
 */
import { Option } from "effect"
import * as Problem from "../../model/Problem.ts"

/** What a check says of a problem it finds: `Problem.make`'s fields, with its path given as its steps or as text. */
export type Said = Readonly<{
  code: string
  severity?: Problem.Severity | undefined
  path: string | Problem.Path
  what: string
  why: string
  fix: string
  change?: Problem.Edit | undefined
}>

/** The numbers from `minimum` to `maximum`, both included, as `Schema.isBetween` takes them. */
export type Range = Readonly<{ minimum: number; maximum: number }>

/** Any number that is finite: what a value a chart draws must be. */
export const FINITE: Range = { minimum: -Infinity, maximum: Infinity }

/** A finite number of 0 or more: what a size or a share of a whole must be. */
export const NOT_NEGATIVE: Range = { minimum: 0, maximum: Infinity }

/** A check of one row of a list: the problems it finds at the row, given its place and the list it's in. */
export type Row<A> = (row: A, index: number, rows: ReadonlyArray<A>) => ReadonlyArray<Problem.Problem>

const made = (said: Said): Problem.Problem => Problem.make({ ...said, path: typeof said.path === "string" ? said.path : Problem.pathOf(said.path) })

/** Whether a number is finite and in a range, its ends included. */
export const within = (range: Range, value: number): boolean => Number.isFinite(value) && value >= range.minimum && value <= range.maximum

/** A problem where a condition holds, its words written only then. */
export const when = (holds: boolean, said: () => Said): ReadonlyArray<Problem.Problem> => (holds ? [made(said())] : [])

/** A number that isn't finite or is outside a range, its ends included: none where it's left out. */
export const between = (value: number | undefined, range: Range, said: (value: number) => Said): ReadonlyArray<Problem.Problem> =>
  value === undefined || within(range, value) ? [] : [made(said(value))]

/** A word that isn't one of its choices: none where it's left out. */
export const oneOf = <A>(value: A | undefined, choices: ReadonlyArray<A>, said: (value: A) => Said): ReadonlyArray<Problem.Problem> =>
  value === undefined || choices.includes(value) ? [] : [made(said(value))]

/** Each row's problems, a row at a time in the list's order, and at each row in the order of the checks. */
export const rows = <A>(list: ReadonlyArray<A>, ...checks: ReadonlyArray<Row<A>>): ReadonlyArray<Problem.Problem> =>
  list.flatMap((row, index) => checks.flatMap((check) => check(row, index, list)))

/**
 * Two rows with one key: a problem at each row whose key a row before it has, said with the place of the first row
 * that has it. Each list's first place of each key is found once, whichever row is checked first: a map of each key
 * to its place, made from the last row back, so the first place is the one kept.
 */
export const duplicates = <A>(key: (row: A) => string, said: (row: A, index: number, first: number) => Said): Row<A> => {
  const firsts = new WeakMap<ReadonlyArray<A>, ReadonlyMap<string, number>>()
  return (row, index, list) => {
    const places = firsts.get(list) ?? new Map(list.map((each, at): readonly [string, number] => [key(each), at]).reverse())
    firsts.set(list, places)
    const first = places.get(key(row)) ?? index
    return first === index ? [] : [made(said(row, index, first))]
  }
}

/**
 * A part whose id an earlier part already has. `code` is the problem's, such as `duplicate-use-case`, `list` is the
 * model's list, such as `useCases`, and `nouns` is its parts in words, such as `use cases`.
 */
export const duplicateIds = (code: string, list: string, nouns: string, ids: ReadonlyArray<string>): ReadonlyArray<Problem.Problem> =>
  ids.flatMap((id, index) =>
    ids.indexOf(id) === index ? [] : [
      Problem.make({
        code,
        path: `${list}[${index}].id`,
        what: `Two ${nouns} have the id "${id}"`,
        why: `Anything that names "${id}" could mean either one`,
        fix: `Rename this one, such as \`"${id}-2"\``
      })
    ]
  )

/**
 * A reference to an id no part has, with the nearest id as the fix where one is near. `code` is the problem's, such
 * as `missing-state`, and `noun` is what the reference names in words, with its article, such as `an entity` or
 * `a requirement or element`.
 */
export const missing = (code: string, path: string, noun: string, what: string, id: string, ids: ReadonlyArray<string>): Problem.Problem => {
  const near = Problem.closest(id, ids)
  return Problem.make({
    code,
    path,
    what,
    why: `The diagram doesn't have ${noun} with that id to attach it to`,
    fix: Option.match(near, {
      onSome: (value) => `Change it to \`"${value}"\`, or add ${noun} with the id \`"${id}"\``,
      onNone: () => `Use one of ${Problem.quoted(ids)}, or add ${noun} with the id \`"${id}"\``
    }),
    change: Option.getOrUndefined(Option.map(near, (value) => Problem.set(path, value)))
  })
}

/** The ids a parent chain from an id passes through, ending where it would repeat. */
export const chain = (start: string, parentOf: ReadonlyMap<string, string | undefined>): ReadonlyArray<string> => {
  const seen: Array<string> = []
  let at: string | undefined = start
  while (at !== undefined && !seen.includes(at)) {
    seen.push(at)
    at = parentOf.get(at)
  }
  return at === undefined ? seen : [...seen, at]
}

/** Whether `id` is `outer` or sits inside `outer` via `parentOf`. */
export const inside = (id: string, outer: string, parentOf: ReadonlyMap<string, string | undefined>): boolean =>
  chain(id, parentOf).includes(outer)

/** Whether the id is inside itself, by way of its parents. */
export const loops = (id: string, parentOf: ReadonlyMap<string, string | undefined>): boolean => {
  const route = chain(id, parentOf)
  return route.length > 1 && route[route.length - 1] === id && new Set(route).size < route.length
}

/** Whether following `parentOf` from `id` reaches any cycle (including `id` itself or an ancestor cycle). */
export const reachesCycle = (id: string, parentOf: ReadonlyMap<string, string | undefined>): boolean => {
  const route = chain(id, parentOf)
  return new Set(route).size < route.length
}
