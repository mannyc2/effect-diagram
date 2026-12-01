/**
 * A picture read and changed as data, with no DOM: its marks found by id, by role and by the part of the model they
 * draw, the mark a press lands on, the box it takes, pictures blended for a drag's preview, and what's wrong with it.
 *
 * @since 0.1.0
 */
import { Function } from "effect"
import { isPicture } from "../internal/model/IsPicture.ts"
import * as Mark from "../model/Mark.ts"
import type { Box, Picture, Point } from "../model/Mark.ts"
import * as Problem from "../model/Problem.ts"


export { layout as words, type Options as WordsOptions, remembered } from "../text/Label.ts"

export { Picture } from "../model/MarkSchema.ts"
export { isPicture } from "../internal/model/IsPicture.ts"
export { of as sheet, type Cell as SheetCell } from "../internal/picture/Sheet.ts"

/**
 * A picture's title from the words given: those words, or none where they say nothing, so no picture has an empty one.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const title = (words: string | undefined): Readonly<{ title?: string }> => (words === undefined || words.trim() === "" ? {} : { title: words })

/**
 * A picture of nothing, at a size, under the title given, or with none.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const empty = (named?: string, width = 0, height = 0): Picture => ({ ...title(named), width, height, marks: [] })

/**
 * The mark with the id given. Data-first or in a pipe, as each function here that takes a picture and more is.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const find: {
  (id: string): (picture: Picture) => Mark.Mark | undefined
  (picture: Picture, id: string): Mark.Mark | undefined
} = /* @__PURE__ */ Function.dual(2, (picture: Picture, id: string): Mark.Mark | undefined => picture.marks.find((mark) => mark.id === id))

/**
 * Every mark by its id.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const byId = (picture: Picture): ReadonlyMap<string, Mark.Mark> => new Map(picture.marks.map((mark) => [mark.id, mark]))

/**
 * The marks that draw the part of the model given, such as `["nodes", 2]`, and the parts inside it.
 *
 * @stability stable
 * @category getters
 * @since 0.1.0
 */
export const marksOf: {
  (path: Mark.Of): (picture: Picture) => ReadonlyArray<Mark.Mark>
  (picture: Picture, path: Mark.Of): ReadonlyArray<Mark.Mark>
} = /* @__PURE__ */ Function.dual(2, (picture: Picture, path: Mark.Of): ReadonlyArray<Mark.Mark> =>
  picture.marks.filter((mark) => path.every((step, index) => mark.of[index] === step)))

/**
 * The marks with the role given.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const withRole: {
  (role: Mark.Role): (picture: Picture) => ReadonlyArray<Mark.Mark>
  (picture: Picture, role: Mark.Role): ReadonlyArray<Mark.Mark>
} = /* @__PURE__ */ Function.dual(2, (picture: Picture, role: Mark.Role): ReadonlyArray<Mark.Mark> => picture.marks.filter((mark) => mark.role === role))

/**
 * The topmost mark a reader can press at the point, as a lookup over the marks' boxes, or that `accept` takes.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const hit: {
  (point: Point, accept?: (mark: Mark.Mark) => boolean): (picture: Picture) => Mark.Mark | undefined
  (picture: Picture, point: Point, accept?: (mark: Mark.Mark) => boolean): Mark.Mark | undefined
} = /* @__PURE__ */ Function.dual((args) => isPicture(args[0]), (picture: Picture, point: Point, accept: (mark: Mark.Mark) => boolean = (mark) => mark.press === true): Mark.Mark | undefined => {
  for (let index = picture.marks.length - 1; index >= 0; index--) {
    const mark = picture.marks[index]
    if (mark !== undefined && accept(mark) && Mark.contains(Mark.bounds(mark), point)) return mark
  }
  return undefined
})

/**
 * The layers a picture's marks are drawn in, each once, in the order the picture first draws a mark of it: none where
 * no mark is in one, as in a type's own drawing, since a figure reads them from the type's Schema.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const layers = (picture: Picture): ReadonlyArray<string> => [...new Set(picture.marks.flatMap((mark) => (mark.layer === undefined ? [] : [mark.layer])))]

/**
 * A mark as an agent reads it, with no image to look at and no SVG to parse.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Listed = Readonly<{ id: string; role: Mark.Role; box: Box; words?: string; opacity?: number }>

/**
 * The marks in the order they're drawn, as data: each one's id, its role, the box it takes on the page, its
 * words where it has some, and how much of it shows where that's less than all, such as a part a step fades.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const listed = (picture: Picture): ReadonlyArray<Listed> =>
  picture.marks.map((mark) => {
    const words = mark.words?.lines.map((line) => line.runs.map((run) => run.text).join("")).join(" ") ?? ""
    return {
      id: mark.id,
      role: mark.role,
      box: Mark.placed(Mark.bounds(mark)),
      ...(words === "" ? {} : { words }),
      ...(mark.opacity === undefined || mark.opacity === 1 ? {} : { opacity: mark.opacity })
    }
  })

/**
 * The box every mark takes.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const bounds = (picture: Picture): Box => {
  if (picture.marks.length === 0) return { x: 0, y: 0, width: picture.width, height: picture.height }
  let left = Infinity
  let top = Infinity
  let right = -Infinity
  let bottom = -Infinity
  for (const mark of picture.marks) {
    const box = Mark.bounds(mark)
    left = Math.min(left, box.x)
    top = Math.min(top, box.y)
    right = Math.max(right, box.x + box.width)
    bottom = Math.max(bottom, box.y + box.height)
  }
  return { x: left, y: top, width: right - left, height: bottom - top }
}

/**
 * Pictures blended by weight, mark by mark, matched by id: what a drag's preview between two or three states
 * shows. A mark in only some of them fades by the weight of the ones it's in. The weights should sum to 1.
 * The order is the heaviest picture's, with the others' own marks after the mark they followed there.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const blend = (pictures: ReadonlyArray<Picture>, weights: ReadonlyArray<number>): Picture => {
  const heaviestIndex = weights.indexOf(Math.max(...weights))
  const heaviest = pictures[heaviestIndex] ?? pictures[0]
  if (heaviest === undefined) return empty("")
  if (pictures.length === 1) return heaviest
  const maps = pictures.map(byId)
  const order: Array<string> = heaviest.marks.map((mark) => mark.id)
  const seen = new Set(order)
  pictures.forEach((picture, index) => {
    if (index === heaviestIndex) return
    picture.marks.forEach((mark, at) => {
      if (seen.has(mark.id)) return
      const before = picture.marks[at - 1]
      const after = before === undefined ? -1 : order.indexOf(before.id)
      const place = before === undefined ? 0 : after === -1 ? order.length : after + 1
      order.splice(place, 0, mark.id)
      seen.add(mark.id)
    })
  })
  const marks = order.flatMap((id): ReadonlyArray<Mark.Mark> => {
    const present: Array<Mark.Mark> = []
    const presentWeights: Array<number> = []
    maps.forEach((map, index) => {
      const mark = map.get(id)
      if (mark !== undefined) {
        present.push(mark)
        presentWeights.push(weights[index] ?? 0)
      }
    })
    const total = presentWeights.reduce((sum, weight) => sum + weight, 0)
    const [first, ...rest] = present
    if (first === undefined || total <= 0) return []
    const blended = Mark.blend([first, ...rest], presentWeights.map((weight) => weight / total))
    return [total >= 1 - 1e-9 ? blended : Mark.fade(blended, total)]
  })
  let width = 0
  let height = 0
  pictures.forEach((picture, index) => {
    width += picture.width * (weights[index] ?? 0)
    height += picture.height * (weights[index] ?? 0)
  })
  return { ...heaviest, width, height, marks }
}

/**
 * A picture part of the way from `a` to `b`: a tween's frame, or a drag's preview between two states.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const lerp: {
  (b: Picture, t: number): (a: Picture) => Picture
  (a: Picture, b: Picture, t: number): Picture
} = /* @__PURE__ */ Function.dual(3, (a: Picture, b: Picture, t: number): Picture => (t <= 0 ? a : t >= 1 ? b : blend([a, b], [1 - t, t])))

/**
 * Every mark moved by an offset.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const move: {
  (dx: number, dy: number): (picture: Picture) => Picture
  (picture: Picture, dx: number, dy: number): Picture
} = /* @__PURE__ */ Function.dual(3, (picture: Picture, dx: number, dy: number): Picture => ({
  ...picture,
  marks: picture.marks.map((mark) => Mark.move(mark, dx, dy))
}))

/**
 * The least a press target takes across and down, in pixels: Lighthouse's `target-size` audit's least.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const TARGET = 24

/**
 * Whether a box is a press target's least size or more each way, to a hundredth of a pixel.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const fits = (box: Box): boolean => box.width >= TARGET - 0.01 && box.height >= TARGET - 0.01

/** Whether a mark is drawn by its stroke alone: a path with no fill, such as a line. */
const isStroked = (mark: Mark.Mark): boolean => mark.shape.type === "path" && (mark.fill === undefined || mark.fill === "none")

/**
 * The mark a reader presses in place of this one: a line's outline, `TARGET` across, and any other mark itself.
 * A line's own path has no width where a browser measures a press target, so the board draws this outline over
 * a pressable line, and the scene checks hold the outline to the least size.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const target = (mark: Mark.Mark): Mark.Mark =>
  isStroked(mark) && mark.shape.type === "path" ? { ...mark, shape: Mark.outline(mark.shape.segments, TARGET / 2) } : mark

const center = (box: Box): Point => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 })

/** Whether a circle of the target's least size around the point touches the box. */
const touches = (point: Point, box: Box): boolean => {
  const nearestX = Math.max(box.x, Math.min(point.x, box.x + box.width))
  const nearestY = Math.max(box.y, Math.min(point.y, box.y + box.height))
  return Math.hypot(point.x - nearestX, point.y - nearestY) < TARGET / 2
}

const overlap = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

/** A box as it lies on the page, turned or not: its four corners, and the two ways its sides run. */
type Placed = Readonly<{ corners: ReadonlyArray<Point>; ways: ReadonlyArray<Point> }>

/**
 * Where a mark's words lie on the page. Inside the mark they take a box no larger than the mark, set to the
 * side they are aligned to and to the middle from top to bottom. That box is then turned and scaled as the
 * mark is, so a turned label is judged by the room it takes and not by the far larger box that holds it.
 */
const wordsPlace = (mark: Mark.Mark, words: Mark.Words): Placed => {
  const box = Mark.shapeBox(mark.shape)
  const width = Math.min(box.width, words.width)
  const height = Math.min(box.height, words.height)
  const x = words.align === "start" ? box.x : words.align === "end" ? box.x + box.width - width : box.x + (box.width - width) / 2
  const y = box.y + (box.height - height) / 2
  const radians = mark.turn === undefined ? 0 : (mark.turn.angle * Math.PI) / 180
  return {
    corners: [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }].map((corner) => Mark.place(mark, corner)),
    ways: [{ x: Math.cos(radians), y: Math.sin(radians) }, { x: -Math.sin(radians), y: Math.cos(radians) }]
  }
}

/**
 * Whether two boxes cover some of the page together. Two boxes are apart only when their shadows on a line
 * along a side of one of them are apart, so each way a side runs is tried. Boxes that only touch are apart,
 * and a turn's arithmetic can leave a corner a million-millionth of a pixel past where it belongs, so boxes
 * that meet by less than a millionth of a pixel only touch.
 */
const onEachOther = (a: Placed, b: Placed): boolean =>
  [...a.ways, ...b.ways].every((way) => {
    const shadow = (placed: Placed): ReadonlyArray<number> => placed.corners.map((corner) => corner.x * way.x + corner.y * way.y)
    return Math.max(...shadow(b)) - Math.min(...shadow(a)) > 1e-6 && Math.max(...shadow(a)) - Math.min(...shadow(b)) > 1e-6
  })

/** The upright box that holds a placed box: the box itself where nothing turns it. */
const around = (placed: Placed): Box => {
  const xs = placed.corners.map((corner) => corner.x)
  const ys = placed.corners.map((corner) => corner.y)
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
}

const finite = (box: Box): boolean => Number.isFinite(box.x) && Number.isFinite(box.y) && Number.isFinite(box.width) && Number.isFinite(box.height)

/**
 * A problem found on the graph a type draws its model as, at the part of the model the graph's part came from,
 * which `partOf` gives by the graph's list and index. A part in a list of the same name, as a flowchart's node drawn
 * at another place, has the same fields, so the field the problem names and the change it offers are kept, at the
 * part. One in a list of another name has fields of its own, so the problem is at the part, and its change, in the
 * graph's terms, is left out. A problem at a part `partOf` doesn't give stays as it is.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const inModel = (
  problem: Problem.Problem,
  partOf: (list: string, index: number) => Mark.Of | undefined
): Problem.Problem => {
  const found = /^(nodes|edges|groups)\[(\d+)\]/.exec(problem.path)
  const part = found === null ? undefined : partOf(found[1] ?? "", Number(found[2]))
  if (found === null || part === undefined) return problem
  if (part[0] !== found[1]) {
    const { change: _change, ...rest } = problem
    return { ...rest, path: Problem.pathOf(part) }
  }
  const moved = (path: string): string => path.replace(/^(nodes|edges|groups)\[(\d+)\]/, (whole) => (whole === found[0] ? Problem.pathOf(part) : whole))
  const pointer = Problem.remove([found[1] ?? "", Number(found[2])]).path
  const movedPointer = (path: string): string => (path === pointer || path.startsWith(`${pointer}/`) ? `${Problem.remove(part).path}${path.slice(pointer.length)}` : path)
  return { ...problem, path: moved(problem.path), ...(problem.change === undefined ? {} : { change: { ...problem.change, path: movedPointer(problem.change.path) } }) }
}

/** The width of a space between two words, as a share of the size of their text. */
const SPACE = 0.33

/** Points along a path's lines and curves, each no more than 2 pixels from the next. */
const pointsOn = (segments: ReadonlyArray<Mark.Segment>): ReadonlyArray<Point> => {
  const points: Array<Point> = []
  let at: Point = { x: 0, y: 0 }
  for (const segment of segments) {
    if (segment[0] === "Z") continue
    const from = at
    at = segment[0] === "C" ? { x: segment[5], y: segment[6] } : { x: segment[1], y: segment[2] }
    if (segment[0] === "M") continue
    // A straight piece is a curve with its two handles a third and two thirds of the way along it.
    const c1 = segment[0] === "C" ? { x: segment[1], y: segment[2] } : { x: from.x + (at.x - from.x) / 3, y: from.y + (at.y - from.y) / 3 }
    const c2 = segment[0] === "C" ? { x: segment[3], y: segment[4] } : { x: from.x + ((at.x - from.x) * 2) / 3, y: from.y + ((at.y - from.y) * 2) / 3 }
    const pieces = Math.max(1, Math.ceil((Math.hypot(c1.x - from.x, c1.y - from.y) + Math.hypot(c2.x - c1.x, c2.y - c1.y) + Math.hypot(at.x - c2.x, at.y - c2.y)) * 1.5))
    for (let piece = 0; piece <= pieces; piece++) {
      const t = piece / pieces
      const u = 1 - t
      points.push({
        x: u * u * u * from.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * at.x,
        y: u * u * u * from.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * at.y
      })
    }
  }
  return points
}

/**
 * What's wrong with a picture, whatever drew it: two marks with one id, a mark with a coordinate that isn't a
 * number, one outside the drawing, words on other words, the words at a line's end on a line, on a node or run
 * together with another line's, and a press target under the least size with no room around it.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const problems = (picture: Picture): ReadonlyArray<Problem.Problem> => {
  const found: Array<Problem.Problem> = []
  const boxes = picture.marks.map((mark) => Mark.bounds(mark))
  const slack = 0.5
  const seen = new Set<string>()
  const doubled = new Set<string>()
  for (const mark of picture.marks) {
    if (seen.has(mark.id) && !doubled.has(mark.id)) {
      doubled.add(mark.id)
      found.push(Problem.make({
        code: "same-id",
        path: Problem.pathOf(mark.of),
        what: `Two marks have the id "${mark.id}"`,
        why: "An id names one mark across drawings, so a drag, a blend or a page's lookup finds the wrong one, and a mark drawn twice shows its words doubled",
        fix: "Give each mark an id of its own, or draw the thing once"
      }))
    }
    seen.add(mark.id)
  }
  picture.marks.forEach((mark, index) => {
    const box = boxes[index] ?? { x: 0, y: 0, width: 0, height: 0 }
    if (!finite(box)) {
      found.push(Problem.make({
        code: "not-a-number",
        path: Problem.pathOf(mark.of),
        what: `The mark "${mark.id}" has a place or size that isn't a number`,
        why: "It can't be drawn",
        fix: "Look for a division by zero or a missing size where it's placed"
      }))
      return
    }
    if (box.x < -slack || box.y < -slack || box.x + box.width > picture.width + slack || box.y + box.height > picture.height + slack) {
      found.push(Problem.make({
        code: "off-picture",
        severity: "warning",
        path: Problem.pathOf(mark.of),
        what: `The mark "${mark.id}" reaches outside the drawing`,
        why: "Part of it is cut off where the drawing ends",
        fix: "Make the drawing big enough to hold it, or place it inside"
      }))
    }
  })
  const pressable = picture.marks.flatMap((mark, index) =>
    mark.press === true ? [{ mark, box: isStroked(mark) ? Mark.bounds(target(mark)) : boxes[index] ?? { x: 0, y: 0, width: 0, height: 0 } }] : []
  )
  pressable.forEach(({ mark, box }) => {
    if (fits(box)) return
    const middle = center(box)
    const crowded = pressable.some((other) => other.mark !== mark && touches(middle, other.box) && !overlap(other.box, box))
    found.push(Problem.make({
      code: "target-size",
      path: Problem.pathOf(mark.of),
      what: `The press target "${mark.id}" is ${Mark.r(box.width)} by ${Mark.r(box.height)} pixels${crowded ? ", with another target within 12 pixels of its middle" : ""}`,
      why: `A finger needs ${TARGET} by ${TARGET} pixels, or room around a smaller target, to press it and not its neighbour`,
      fix: `Draw it at least ${TARGET} pixels across and down`
    }))
  })
  const worded = picture.marks.flatMap((mark) =>
    mark.words !== undefined && mark.words.lines.some((line) => line.runs.some((run) => run.text.trim() !== "")) ? [{ mark, place: wordsPlace(mark, mark.words) }] : []
  )
  // The words at a line's end, such as a relation's count, have no ground of their own, so what they are drawn on shows through them.
  const isAtEnd = (mark: Mark.Mark): boolean => mark.role === "end-label"
  for (let i = 0; i < worded.length; i++) {
    for (let j = i + 1; j < worded.length; j++) {
      const a = worded[i]
      const b = worded[j]
      if (a === undefined || b === undefined) continue
      const atEnd = isAtEnd(a.mark) || isAtEnd(b.mark)
      // The words of one part belong together, but for the words at a line's end, which keep off its label and its other end's words.
      if (a.mark.of[0] === b.mark.of[0] && a.mark.of[1] === b.mark.of[1] && !atEnd) continue
      if (onEachOther(a.place, b.place)) {
        found.push(Problem.make({
          code: "words-overlap",
          severity: "warning",
          path: Problem.pathOf(b.mark.of),
          what: `The words of "${a.mark.id}" and "${b.mark.id}" are drawn on each other`,
          why: "Neither can be read",
          fix: "Give one of them room of its own"
        }))
        continue
      }
      // The words at a line's end and other words on one line of text, less than a space apart, read as one word.
      const first = around(a.place)
      const second = around(b.place)
      const shared = Math.min(first.y + first.height, second.y + second.height) - Math.max(first.y, second.y)
      const between = Math.max(first.x - (second.x + second.width), second.x - (first.x + first.width))
      const space = (b.mark.words?.size ?? 0) * SPACE
      if (atEnd && shared > Math.min(first.height, second.height) / 2 && between < space) {
        found.push(Problem.make({
          code: "words-run-together",
          severity: "warning",
          path: Problem.pathOf(b.mark.of),
          what: `The words of "${a.mark.id}" and "${b.mark.id}" are ${Mark.r(between)} pixels apart on one line`,
          why: "They read as one word, as 1 and 1 read as 11",
          fix: `Set them a space apart, ${Mark.r(space)} pixels at their size, or one above the other`
        }))
      }
    }
  }
  const ends = worded.filter(({ mark }) => isAtEnd(mark))
  // Most pictures have no words at a line's end, and their lines aren't walked.
  const lines = ends.length === 0 ? [] : picture.marks.flatMap((mark) => (mark.role === "line" && mark.shape.type === "path" ? [{ mark, points: pointsOn(mark.shape.segments) }] : []))
  ends.forEach((end) => {
    const box = around(end.place)
    lines.filter(({ points }) => points.some((point) => point.x > box.x && point.x < box.x + box.width && point.y > box.y && point.y < box.y + box.height)).forEach((line) =>
      found.push(Problem.make({
        code: "words-on-line",
        severity: "warning",
        path: Problem.pathOf(end.mark.of),
        what: `The words of "${end.mark.id}" are drawn on the line "${line.mark.id}"`,
        why: "The line runs through them, so they are hard to read and look like that line's own",
        fix: "Place them beside their own line, clear of every other"
      }))
    )
    picture.marks.forEach((mark, index) => {
      const node = boxes[index]
      if (mark.role !== "node" || node === undefined || !overlap(box, node)) return
      found.push(Problem.make({
        code: "words-on-node",
        severity: "warning",
        path: Problem.pathOf(end.mark.of),
        what: `The words of "${end.mark.id}" are drawn on "${mark.id}"`,
        why: "They are hard to read there, and look like words of the box they are on",
        fix: "Place them outside it, beside their own line"
      }))
    })
  })
  return found
}

/**
 * The marks the test keeps, at the picture's size.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const filter: {
  (keep: (mark: Mark.Mark) => boolean): (picture: Picture) => Picture
  (picture: Picture, keep: (mark: Mark.Mark) => boolean): Picture
} = /* @__PURE__ */ Function.dual(2, (picture: Picture, keep: (mark: Mark.Mark) => boolean): Picture => ({
  ...picture,
  marks: picture.marks.filter(keep)
}))
