/**
 * Small parts the outline and lane family's drawings share: a name as a piece of a mark's id, a mark moved to its
 * place in the picture, and a plain label as Mermaid's journey and timeline read it. Their words are placed as marks
 * through `Text`, as every type's are.
 */
import * as Entities from "../text/Entities.ts"
import type { Mark, Segment } from "../../model/Mark.ts"
import { r } from "../../model/Mark.ts"

/** A name as one piece of a mark's id: a `%`, `:` or `#` in it written `%25`, `%3A` or `%23`, so it reads as no more than one piece, and with no count. */
export const escaped = (name: string): string => name.replace(/[%:#]/g, (sign) => (sign === "%" ? "%25" : sign === ":" ? "%3A" : "%23"))

/**
 * Each id as it is the first time, and the second and later of one id with `#2`, `#3` and on, in the order given, so
 * two parts that say the same still have ids of their own.
 */
export const numbered = (ids: ReadonlyArray<string>): ReadonlyArray<string> => {
  const seen = new Map<string, number>()
  return ids.map((id) => {
    const count = (seen.get(id) ?? 0) + 1
    seen.set(id, count)
    return count === 1 ? id : `${id}#${count}`
  })
}

/** Each part's id from its name, in the order the model lists the parts: each name escaped, then numbered. */
export const named = (names: ReadonlyArray<string>): ReadonlyArray<string> => numbered(names.map(escaped))

/**
 * The mark moved by an offset, each number rounded as the family's pictures are: for a drawing laid out around
 * a point of its own and then set in its picture, under the title and inside the padding.
 */
export const moved = (mark: Mark, dx: number, dy: number): Mark => {
  const shape = mark.shape
  const at: Mark["shape"] =
    shape.type === "box" || shape.type === "text"
      ? { ...shape, x: r(shape.x + dx), y: r(shape.y + dy) }
      : shape.type === "ellipse"
        ? { ...shape, cx: r(shape.cx + dx), cy: r(shape.cy + dy) }
        : {
            type: "path",
            segments: shape.segments.map((segment): Segment => {
              if (segment[0] === "Z") return segment
              if (segment[0] === "C") return ["C", r(segment[1] + dx), r(segment[2] + dy), r(segment[3] + dx), r(segment[4] + dy), r(segment[5] + dx), r(segment[6] + dy)]
              return [segment[0], r(segment[1] + dx), r(segment[2] + dy)]
            })
          }
  return { ...mark, shape: at, ...(mark.turn === undefined ? {} : { turn: { ...mark.turn, x: r(mark.turn.x + dx), y: r(mark.turn.y + dy) } }) }
}

/**
 * A label as plain text in which only `<br>` is markup, as Mermaid's journey and timeline read it: a star or a
 * backtick is a star or a backtick, and `Label.layout` takes the runs as they are.
 */
export const plain = (text: string): ReadonlyArray<{ text: string }> =>
  text.split(/<br\s*\/?>|\n|\\n/i).flatMap((piece, index) => (index === 0 ? [{ text: piece }] : [{ text: "\n" }, { text: piece }]))

/** A plain label as words say it: each break a new line and each character code read, as `Label.layout` draws `plain`'s runs. */
export const said = (text: string): string => plain(text).map((run) => Entities.decode(run.text)).join("")
