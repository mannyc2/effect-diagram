/**
 * Shared test helpers: reading Mermaid's documented examples from `test/corpus`,
 * deterministic syntax mutations, round-trip encoding helpers, and word-overlap checks.
 *
 * The corpus in test/corpus is derived from Mermaid's documented examples (MIT; LICENSE-pele).
 */
import { Result } from "effect"
import { readFileSync } from "node:fs"
import { type Form, type Format, Mark } from "effect-diagram"
import { TestStates } from "effect-diagram/testing"
import { Flowchart } from "effect-diagram/types"

const here = new URL("./corpus/", import.meta.url)

/**
 * The text a reader writes for a model, for a test to read back. Where the writer gives none, the test fails
 * with its reasons, rather than read back an empty text.
 */
export const encoded = <Model>(reader: Format.Reader<Model> | undefined, model: Model): string => {
  if (reader?.encode === undefined) throw new Error(`The ${reader?.format ?? "missing"} reader has no writer`)
  return Result.getOrThrow(reader.encode(model))
}

/**
 * What a writer said where it gave no text: each problem's code, path and words. A text it gave, or anything
 * that isn't a Result, as an older writer's bare string, is given back as it is, so a test's diff shows it.
 */
export const refused = (written: unknown): unknown =>
  Result.isResult(written) && Result.isFailure(written) && typeof written.failure === "object" && written.failure !== null && "problems" in written.failure && Array.isArray(written.failure.problems)
    ? written.failure.problems.map((problem: Readonly<{ code: string; path: string; what: string }>) => [problem.code, problem.path, problem.what])
    : written

/**
 * The forms the flowchart's ladder had, before the forms by room took its place: the flowchart's own, the rail left
 * out, and down with narrow boxes where the rail was, as it fits any room with no height, since the ladder's last rung
 * was what it drew where no rung fit.
 */
export const ladder = (model: Flowchart.Model): ReadonlyArray<Form.Own> => [
  ...Flowchart.forms(model).filter((form) => form.reader !== true),
  { name: "narrow", set: {}, fits: (_, room) => room.height === undefined }
]

/** Mermaid's documented examples of one type: `corpus("pie")`. */
export const corpus = (name: string): ReadonlyArray<string> => {
  const file = new URL(`${name}-docs.json`, here)
  const parsed: unknown = JSON.parse(readFileSync(file, "utf8"))
  return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : []
}

const SYNTAX = ["-", ">", "|", ":", ";", "[", "]", "(", ")", "{", "}", "\"", " ", "\n", "%", "#", ",", ".", "=", "x", "o", "*", "+", "end"]

/**
 * The text changed in small ways, the same ways for the same seed: a line dropped, doubled or swapped with the
 * next, a character dropped, or a piece of syntax put in. Each is what an author's slip makes.
 */
export const mutations = (text: string, seed: number, count: number): ReadonlyArray<string> => {
  const next = TestStates.random(seed)
  const out: Array<string> = []
  for (let index = 0; index < count; index++) {
    const lines = text.split("\n")
    const line = Math.floor(next() * lines.length)
    const kind = Math.floor(next() * 6)
    if (kind === 0 && lines.length > 2 && line > 0) lines.splice(line, 1)
    else if (kind === 1) lines.splice(line, 0, lines[line] ?? "")
    else if (kind === 2 && line + 1 < lines.length) {
      const a = lines[line] ?? ""
      lines[line] = lines[line + 1] ?? ""
      lines[line + 1] = a
    } else {
      const target = lines[line] ?? ""
      const at = Math.floor(next() * (target.length + 1))
      if (kind === 3 && target.length > 0) lines[line] = target.slice(0, at) + target.slice(at + 1)
      else lines[line] = target.slice(0, at) + (SYNTAX[Math.floor(next() * SYNTAX.length)] ?? "") + target.slice(at)
    }
    out.push(lines.join("\n"))
  }
  return out
}

/** The ids of marks whose words are drawn on other words: any two, whatever part of the model they are of. */
export const wordsOnWords = (picture: Mark.Picture): ReadonlyArray<string> => {
  const worded = picture.marks.flatMap((mark) => {
    const words = mark.words
    if (words === undefined || !words.lines.some((line) => line.runs.some((run) => run.text.trim() !== ""))) return []
    const box = Mark.bounds(mark)
    const width = Math.min(box.width, words.width)
    const height = Math.min(box.height, words.height)
    const x = words.align === "start" ? box.x : words.align === "end" ? box.x + box.width - width : box.x + (box.width - width) / 2
    return [{ id: mark.id, x, y: box.y + (box.height - height) / 2, width, height }]
  })
  const found: Array<string> = []
  worded.forEach((a, i) => {
    worded.slice(i + 1).forEach((b) => {
      if (a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5 && a.y < b.y + b.height - 0.5 && b.y < a.y + a.height - 0.5) found.push(`${a.id} / ${b.id}`)
    })
  })
  return found
}
