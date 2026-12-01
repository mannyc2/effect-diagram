/**
 * A score told cue by cue, for review: which parts each change brought, took, moved and changed, with their boxes
 * and words, so a video can check its pacing (a label up long enough to read, nothing under its caption band) with
 * its own rules; and the same in words, as a strip of stills and as a gantt chart, so an agent reviews a score
 * without watching it. Beside them, sheets of one model in a list of looks and of a list of states, so a reviewer
 * sees every one of them in one still.
 *
 * @since 0.1.0
 */
import * as Figure from "../../draw/Figure.ts"
import * as Type from "../../draw/Type.ts"
import * as Sheet from "../../internal/picture/Sheet.ts"
import type * as Look from "../../model/Look.ts"
import * as Mark from "../../model/Mark.ts"
import type { Box, Picture } from "../../model/Mark.ts"
import * as PictureOps from "../../picture/Picture.ts"
import * as Diff from "../../scene/Diff.ts"
import type * as Gantt from "../../types/Gantt.ts"
import type * as Cue from "../Cue.ts"
import * as Score from "../Score.ts"

/**
 * A part as a frame shows it: its mark's id, the box it and its own marks take in the picture, and their words where
 * they have some.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Seen = Readonly<{ id: string; box: Box; words?: string | undefined }>

/**
 * What one change of a score did: its cue's place in the score, its kind and name, its span in milliseconds, the
 * parts that came, went, moved and changed in place from the moment before it to the moment after, each lit as a
 * frame at rest shows it, and the view at its end. A part came, moved or changed as the moment after draws it, and
 * went as the moment before drew it.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Fact = Readonly<{
  cue: number
  id?: string | undefined
  kind: Cue.Kind
  start: number
  end: number
  came: ReadonlyArray<Seen>
  went: ReadonlyArray<Seen>
  moved: ReadonlyArray<Seen>
  changed: ReadonlyArray<Seen>
  view: Box
}>

/** Each part named, as the picture draws it and its own marks: `node:a` with `node:a:label`. */
const seenIn = (picture: Picture, ids: ReadonlyArray<string>): ReadonlyArray<Seen> => {
  const listed = PictureOps.listed(picture)
  return ids.map((id) => {
    const own = listed.filter((each) => each.id === id || each.id.startsWith(`${id}:`))
    const [left, top] = [Math.min(...own.map((each) => each.box.x)), Math.min(...own.map((each) => each.box.y))]
    const box = own.length === 0 ? { x: 0, y: 0, width: 0, height: 0 } : {
      x: left,
      y: top,
      width: Math.max(...own.map((each) => each.box.x + each.box.width)) - left,
      height: Math.max(...own.map((each) => each.box.y + each.box.height)) - top
    }
    const words = own.flatMap((each) => (each.words === undefined ? [] : [each.words])).join(" ")
    return { id, box, ...(words === "" ? {} : { words }) }
  })
}

/**
 * A change's drawings before and after, lit, and its views at its start and its end. A frame on a change's first
 * moment already holds what it brings, unseen, so the moments, not the frames, say what it did.
 */
const endsOf = (timeline: Score.Timeline, change: Score.Change) => ({
  from: Score.lit(timeline, change.before),
  to: Score.lit(timeline, change.after),
  views: [Score.frame(timeline, change.start).view, Score.frame(timeline, change.end).view] as const
})

/**
 * What each change of a score did, in the order the score plays them.
 *
 * @stability unstable
 * @category destructors
 * @since 0.1.0
 */
export const facts = (timeline: Score.Timeline): ReadonlyArray<Fact> =>
  timeline.changes.map((change) => {
    const { from, to, views } = endsOf(timeline, change)
    const did = Diff.changes(Diff.plan(from, to))
    return {
      cue: change.index,
      ...(change.cue.id === undefined ? {} : { id: change.cue.id }),
      kind: change.cue._tag,
      start: change.start,
      end: change.end,
      came: seenIn(to, did.came),
      went: seenIn(from, did.went),
      moved: seenIn(to, did.moved.map((moved) => moved.id)),
      changed: seenIn(to, did.changed),
      view: views[1]
    }
  })

/** A time in seconds, to a hundredth. */
const seconds = (ms: number): string => (ms / 1000).toFixed(2)

const isSameBox = (a: Box, b: Box): boolean => [a.x - b.x, a.y - b.y, a.width - b.width, a.height - b.height].every((by) => Math.abs(by) < 0.5)

/**
 * Each change of a score in a line of words: its span in seconds, its cue, and what it did as a diff's words say it,
 * with where the view goes where it moves: `0.00 to 0.60 s, Edit usps: Came: node:usps.`
 *
 * @stability unstable
 * @category destructors
 * @since 0.1.0
 */
export const said = (timeline: Score.Timeline): ReadonlyArray<string> =>
  timeline.changes.map((change) => {
    const { from, to, views: [first, last] } = endsOf(timeline, change)
    const name = nameOf(change)
    const view = isSameBox(first, last) ? "" : ` The view moves to ${Math.round(last.width)} by ${Math.round(last.height)} at ${Math.round(last.x)}, ${Math.round(last.y)}.`
    return `${seconds(change.start)} to ${seconds(change.end)} s, ${name}: ${Diff.words(Diff.plan(from, to)).replaceAll("\n", " ")}${view}`
  })

/** A cue as a reader names it: its kind and its name where it has one. */
const nameOf = (change: Score.Change): string => (change.cue.id === undefined ? change.cue._tag : `${change.cue._tag} ${change.cue.id}`)

/** Whether a box is inside another, to a pixel. */
const isInside = (box: Box, view: Box): boolean =>
  box.x >= view.x - 1 && box.y >= view.y - 1 && box.x + box.width <= view.x + view.width + 1 && box.y + box.height <= view.y + view.height + 1

/**
 * A frame as its view sees it: the marks wholly inside the view, moved so the view's corner is the picture's, at the
 * view's size. A mark the view's edge cuts is left out, since a sheet's still can't clip it, and drawn whole it would
 * lie over the still beside it.
 */
const inView = (frame: Score.Frame): Picture => {
  const { view } = frame
  const inside = frame.picture.marks.filter((mark) => isInside(Mark.bounds(mark), view))
  return { ...PictureOps.move({ ...frame.picture, marks: inside }, -view.x, -view.y), width: view.width, height: view.height }
}

/**
 * A score as a strip of stills: each change's first frame and its last, two to a row, each as its view sees it (a
 * part its edge cuts left out), under its cue and its time; the first frame alone where the score has no change. One
 * picture, a sheet, whose marks are numbered by their still, `2/node:usps`.
 *
 * @stability unstable
 * @category destructors
 * @since 0.1.0
 */
export const strip = (timeline: Score.Timeline): Picture => {
  const still = (ms: number, label: string): Sheet.Cell => ({ label, picture: inView(Score.frame(timeline, ms)) })
  const [first, ...rest] = timeline.changes.flatMap((change) => [still(change.start, `${nameOf(change)}, ${seconds(change.start)} s`), still(change.end, `${nameOf(change)}, ${seconds(change.end)} s`)])
  return Sheet.of(first === undefined ? [still(0, `${seconds(0)} s`)] : [first, ...rest], 2)
}

/** The channels as the gantt's sections, in the order a score's changes are drawn. */
const CHANNELS: ReadonlyArray<Cue.Channel> = ["model", "light", "camera", "contact"]

/**
 * A score as a gantt chart's model, for effect-diagram's own gantt to draw: a section a channel that has changes,
 * and a task a change, named by its cue and by its place in the score, `cue1`, on dates in milliseconds from the
 * score's start (`dateFormat x`), a change that takes no time a milestone.
 *
 * @stability unstable
 * @category destructors
 * @since 0.1.0
 */
export const gantt = (timeline: Score.Timeline): Gantt.Model => ({
  dateFormat: "x",
  axisFormat: timeline.duration < 60_000 ? "%S.%L" : "%M:%S",
  sections: CHANNELS.flatMap((channel) => {
    const tasks = timeline.changes.filter((change) => change.channel === channel).map((change) => ({
      name: nameOf(change),
      id: `cue${change.index}`,
      start: { type: "date" as const, text: String(Math.round(change.start)) },
      end: { type: "duration" as const, value: Math.round(change.end - change.start), unit: "ms" as const },
      ...(change.end - change.start < Score.TIE ? { milestone: true } : {})
    }))
    return tasks.length === 0 ? [] : [{ name: channel, tasks }]
  })
})

/**
 * How a sheet of looks or of states is laid out: its columns, as near a square as the cells go where none is given.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Laid = Readonly<{ columns?: number | undefined }>

/** The cells as a sheet in the columns given, else as near a square as they go; an empty picture where there are none. */
const sheetOf = (cells: ReadonlyArray<Sheet.Cell>, options: Laid): Picture => {
  const [first, ...rest] = cells
  if (first === undefined) return { title: "", width: 0, height: 0, marks: [] }
  return Sheet.of([first, ...rest], Math.max(1, Math.round(options.columns ?? Math.ceil(Math.sqrt(cells.length)))))
}

/**
 * A sheet of one model in each of a list of looks, each under its name and drawn as a figure of the type with that
 * look over its own draws it (`Figure.draw`), so a change to a look is reviewed in every one of them in one still. In
 * rows as near a square as they go, or of the columns given; an empty picture where no look is given. Its marks are
 * numbered by their cell, `2/node:usps`.
 *
 * @stability unstable
 * @category destructors
 * @since 0.1.0
 */
export const looks = <Model>(module: Type.Module<Model>, model: Model, named: Readonly<Record<string, Look.Look>>, options: Laid = {}): Picture =>
  sheetOf(Object.entries(named).map(([label, look]) => ({ label, picture: Figure.draw(Figure.make(module, look), model) })), options)

/**
 * A sheet of a type's states, each a model under its name, drawn as its type draws it, so a reviewer sees each of a
 * board's named states, or each pose of a score put on, in one still. In rows as near a square as they go, or of the
 * columns given; an empty picture where no state is given. Its marks are numbered by their cell.
 *
 * @stability unstable
 * @category destructors
 * @since 0.1.0
 */
export const states = <Model>(module: Type.Module<Model>, named: Readonly<Record<string, Model>>, options: Laid = {}): Picture =>
  sheetOf(Object.entries(named).map(([label, model]) => ({ label, picture: Type.still(module.type, model) })), options)
