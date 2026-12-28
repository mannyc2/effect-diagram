/** A narration's words and the cues on them: which use of a word is meant, and what to tell where that isn't clear. */
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Schema from "effect/Schema"
import * as String from "effect/String"

/** The line of a narration that a word is in, by the name its author gives it. */
export const Line = /*#__PURE__*/ Schema.optional(Schema.String)

/** Which of a word's uses is meant, 1 the first, whatever their case: of those in the line, where one is named, else of all. */
export const Nth = /*#__PURE__*/ Schema.optional(
  /*#__PURE__*/ Schema.Int.check(/*#__PURE__*/ Schema.isGreaterThanOrEqualTo(1))
)

/** A cue: a word of a narration, or which of its uses is meant. */
export const Cue = /*#__PURE__*/ Schema.Union([
  Schema.String,
  /*#__PURE__*/ Schema.Struct({ line: Line, word: Schema.String, nth: Nth })
])
export type Cue = typeof Cue.Type

/** A narration: its words in the order they are said, each on its time in ms, with its line where it has one. */
export type Narration = ReadonlyArray<
  { readonly line?: string | undefined; readonly word: string; readonly time: number }
>

/** A cue as a use of its word. */
export const useOf = (cue: Cue): Exclude<Cue, string> => (Predicate.isString(cue) ? { word: cue } : cue)

/** What a cue finds: when its word is said, if it is, and what is wrong with it. */
export interface Found {
  readonly time?: number | undefined
  readonly wrong?: { readonly message: string; readonly expected?: ReadonlyArray<string> | undefined } | undefined
}

/**
 * When a narration says a cue's word, whatever its case. One it doesn't say, or says fewer times than the use asked for,
 * has no time. One said more than once, where the cue doesn't say which use it means, is on the first, and each use is
 * told. With `letters`, a word with no use named means its uses in those very letters, where there are any.
 */
export const find = (narration: Narration, cue: Cue, letters = false): Found => {
  const { line, nth, word } = useOf(cue)
  const where = line === undefined ? "" : ` in line ${line}`
  const uses = Array.filter(
    narration,
    (w) => String.toLowerCase(w.word) === String.toLowerCase(word) && (line === undefined || w.line === line)
  )
  const written = Array.filter(uses, (w) => w.word === word)
  const said = letters && nth === undefined && written.length > 0 ? written : uses
  if (said.length === 0) return { wrong: { message: `the narration never says ${word}${where}` } }
  const times = said.length === 1 ? "once" : `${said.length} times`
  const found = Option.getOrUndefined(Array.get(said, (nth ?? 1) - 1))
  if (found === undefined) return { wrong: { message: `the narration says ${word}${where} ${times}, not ${nth}` } }
  if (nth !== undefined || said.length === 1) return { time: found.time }
  const expected = Array.map(said, (w) => {
    // Without a line, `nth` counts every use, those in lines too.
    const counts = (other: Narration[number]) => w.line === undefined || other.line === w.line
    const before = Array.filter(Array.takeWhile(uses, (other) => other !== w), counts)
    return `${w.line === undefined ? "" : `line ${w.line}, `}nth ${before.length + 1}, at ${w.time} ms`
  })
  return {
    time: found.time,
    wrong: {
      message: `the narration says ${word}${where} ${times}, and the first is taken: say which by its line or nth`,
      expected
    }
  }
}
