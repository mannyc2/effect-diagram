/**
 * Markdown: each fenced block read by the format its info string names, the words after that name passed to it,
 * as in ```yaml pie, where a data format takes `pie` for the type. A block is a diagram only where its text or its
 * info string names its type, so a JSON sample in a README isn't taken for one. Markdown reads no diagram itself:
 * each block goes through `Reading.read`, which holds it to the limits, so the prose around the blocks, which no
 * grammar reads, isn't counted against the length a diagram may have.
 */
import { Effect } from "effect"
import type * as Format from "../draw/Format.ts"
import type { At, Problem } from "../model/Problem.ts"

const FENCE = /^\s*(```|~~~)\s*([\w-]+)(.*)$/

/** A place moved down by `lines`, for a block that starts further into its file. */
const moved = (at: At, lines: number): At => ({ ...at, line: at.line + lines })

const shifted = (problem: Problem, lines: number): Problem =>
  problem.at === undefined ? problem : { ...problem, at: moved(problem.at, lines) }

/**
 * A block's diagram as part of the file: at the file's lines, with what its reader left out there too, by its block's
 * number, with no reader, since its reader would write the block alone.
 */
const placed = (entry: Format.Entry, lines: number, block: number): Format.Entry => {
  const { locate, notes } = entry
  return {
    ...entry,
    line: entry.line + lines,
    key: String(block),
    reader: undefined,
    notes: notes?.map((note) => shifted(note, lines)),
    locate: locate === undefined ? undefined : (path) => {
      const at = locate(path)
      return at === undefined ? undefined : moved(at, lines)
    }
  }
}

/**
 * Markdown, as a format that holds others: the diagrams in a file's fenced blocks, each read by the format its info string names.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const Markdown: Format.Format = {
  name: "markdown",
  extensions: ["md", "markdown"],
  recognizes: (text) => /^\s*(```|~~~)\s*[\w-]+/m.test(text),
  holds: true,
  read: Effect.fnUntraced(function*(text, reading) {
    const lines = text.replace(/\r\n?/g, "\n").split("\n")
    const entries: Array<Format.Entry> = []
    const problems: Array<Problem> = []
    let block = 0
    for (let index = 0; index < lines.length; index++) {
      const match = FENCE.exec(lines[index] ?? "")
      if (match === null) continue
      const [, fence = "```", format = "", info = ""] = match
      const start = index + 1
      let end = start
      while (end < lines.length && (lines[end] ?? "").trim() !== fence) end++
      index = end
      const words = info.split(/\s+/).filter((word) => word !== "")
      const found = yield* reading.read({ text: lines.slice(start, end).join("\n"), format, words })
      // A block no format read as a diagram, such as a sample or a language read nowhere here, isn't numbered.
      if (found.entries.length === 0 && found.problems.length === 0) continue
      block++
      entries.push(...found.entries.map((entry) => placed(entry, start, block)))
      problems.push(...found.problems.map((problem) => shifted(problem, start)))
    }
    return { entries, problems }
  })
}
