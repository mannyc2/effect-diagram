// Shared anchor resolution, word lookup, JSON normalization, and problem helpers for Score and Scene.
import { Option } from "effect"
import * as Problem from "../../model/Problem.ts"
import type * as Cue from "../../score/Cue.ts"

export { json } from "../../model/Problem.ts"

/** A problem at a path in a score or scene. */
export const problem = (
  code: string,
  path: string,
  what: string,
  why: string,
  fix: string,
  change?: Problem.Edit,
  severity: Problem.Severity = "error"
): Problem.Problem => Problem.make({ code, severity, path, what, why, fix, ...(change === undefined ? {} : { change }) })

/** A word as said, with no case and no marks, so "Postage," is "postage". */
export const plain = (word: string): string => word.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "")

/**
 * The start of the `nth` time a line says a word: as it is, else as a word that starts with it. A mark with no
 * letters, such as the `^` and `$` a voice's words put at a line's start and end, is found as written.
 */
export const wordAt = (said: ReadonlyArray<readonly [string, number, number]>, word: string, nth: number): number | undefined => {
  const wanted = plain(word)
  if (wanted === "") return said.filter(([each]) => each === word)[nth - 1]?.[1]
  const exact = said.filter(([each]) => plain(each) === wanted)
  const found = exact.length >= nth ? exact : said.filter(([each]) => plain(each).startsWith(wanted))
  return found[nth - 1]?.[1]
}

export type AnchorResolverOptions = Readonly<{
  prefix: "cue" | "scene"
  container: string
  words: Cue.Words
  cueNames: () => ReadonlyArray<string>
  afterEnd: (name: string, path: string) => number | undefined | "missing"
  who: (path: string) => string
  problems: Array<Problem.Problem>
}>

/** Resolve an anchor to milliseconds, appending structured problems with closest-match fixes when unresolved. */
export const resolveAnchor = (anchor: Cue.Anchor, path: string, options: AnchorResolverOptions): number | undefined => {
  const delay = anchor.delay ?? 0
  if ("ms" in anchor) return anchor.ms + delay
  if ("max" in anchor) {
    const each = anchor.max.map((one, at) => resolveAnchor(one, `${path}/max/${at}`, options))
    return each.some((one) => one === undefined) ? undefined : Math.max(0, ...each.map((one) => one ?? 0)) + delay
  }
  const subject = options.who(path)
  if ("after" in anchor) {
    const end = options.afterEnd(anchor.after, `${path}/after`)
    if (end === "missing") {
      const names = options.cueNames()
      const near = Option.getOrUndefined(Problem.closest(anchor.after, names))
      options.problems.push(
        problem(
          `${options.prefix}-no-cue`,
          `${path}/after`,
          `${subject} comes after "${anchor.after}", which no cue is named.`,
          "An anchor's after names a cue by its id.",
          `Name a cue ${options.container} has: ${Problem.quoted(names)}.`,
          near === undefined ? undefined : { op: "replace", path: `${path}/after`, value: near }
        )
      )
      return undefined
    }
    return end === undefined ? undefined : end + delay
  }
  const lines = Object.keys(options.words)
  const said = options.words[anchor.line]
  if (said === undefined) {
    const near = Option.getOrUndefined(Problem.closest(anchor.line, lines))
    options.problems.push(
      problem(
        `${options.prefix}-no-line`,
        `${path}/line`,
        `${subject} is on the line "${anchor.line}", which the words don't have.`,
        "A cue on a line comes when the line is said.",
        `Name a line of the words: ${Problem.quoted(lines)}.`,
        near === undefined ? undefined : { op: "replace", path: `${path}/line`, value: near }
      )
    )
    return undefined
  }
  if (anchor.word === undefined) return (said[0]?.[1] ?? 0) + delay
  const nth = anchor.nth ?? 1
  const start = wordAt(said, anchor.word, nth)
  if (start === undefined) {
    const heard = said.map(([each]) => each)
    const near = Option.getOrUndefined(Problem.closest(anchor.word, heard))
    options.problems.push(
      problem(
        `${options.prefix}-no-word`,
        `${path}/word`,
        `${subject} is on "${anchor.word}"${nth > 1 ? ` the ${nth}th time` : ""}, which line ${anchor.line} doesn't say.`,
        "A cue on a word comes when the word is said.",
        `Name a word the line says: ${Problem.quoted(heard)}.`,
        near === undefined ? undefined : { op: "replace", path: `${path}/word`, value: near }
      )
    )
    return undefined
  }
  return start + delay
}
