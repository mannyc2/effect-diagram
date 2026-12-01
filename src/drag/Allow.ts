/**
 * A drag as a kind a board allows (`Board.Allow`), for any type and any spec. A press on a part a drag moves takes
 * it, and each move of the pointer is one step of the drag. A release drops the state the step reached: the board
 * asks the page to keep it (`Dropped`) and plays the change. A press let go within the slop is a press, not a drag,
 * and the board takes it as one, so a page that pins pins the part. Escape, or a pointer the browser takes away,
 * puts the part back. The keys drag too:
 *
 * - Space, or Enter where no kind the page names first takes it, picks a part up.
 * - The arrows walk it to the drag's next target that way, or 8 pixels where it has none (40 with Shift).
 * - Space or Enter drops it.
 *
 * What moves when a drop lands, or when a drag changes branch, is Motion's plan, which the board plays.
 *
 * The board keeps a drag as plain data (`Board.Held`): the part, the points and what the drag remembers. So a
 * board's Model holds nothing of the page's type and no function. The drag's own values are found again from the
 * board's state: the spec a press on the part starts, started again at each chain, and its last step made again
 * for the state a release drops. The kind keeps them by the plain data too, so a drag that chains at every move
 * isn't made again from its press each time. A page names a drag once, outside its view, so its spec for each
 * state is made once and what it keeps lasts.
 *
 *   const DRAG = Drag.allow({ drag: (state, part) => ..., check: (state) => ... })
 *   Board.view({ ..., type, state, allow: [Board.pin, DRAG] })
 */
import { Match, Option } from "effect"
import * as Board from "../draw/Board.ts"
import type { Mark, Picture, Point } from "../model/Mark.ts"
import * as Motion from "../picture/Motion.ts"
import * as PictureOps from "../picture/Picture.ts"
import * as Drag from "./Drag.ts"

/**
 * What a board drags: the page's spec for a press on each part of a state, or none where the part doesn't drag,
 * the parts a pointer takes hold of in a drawing (the marks the drawing marks pressable, without it), and the
 * drag's check and cheaper place, as `Drag.Context` takes them. Without a place of its own, a drag probes each state
 * by the board's placement of it (`Board.placer`), where the type places.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Subject<S> = Readonly<{
  drag: (state: S, part: string) => Drag.Spec<S> | undefined
  parts?: ((state: S, picture: Picture) => ReadonlyArray<string>) | undefined
  check?: ((state: S) => boolean) | undefined
  place?: ((state: S, part: string) => Mark | undefined) | undefined
}>

/**
 * How far, on the plane, a pointer goes from its press before the press is a drag and not a click.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const SLOP = 3

const isPast = (pointer: Point, from: Point): boolean => Math.hypot(pointer.x - from.x, pointer.y - from.y) > SLOP

/** Where a part the keys pick up is held: its middle. */
const MIDDLE: Point = { x: 0.5, y: 0.5 }

const DIRECTIONS: Readonly<Record<string, Drag.Direction>> = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" }

/**
 * A drag a page allows, with what it keeps between events: each drag's own values by the plain data the board
 * keeps of it, so a drag that chains at every move isn't made again from its press at each one.
 */
type Own<S> = Readonly<{ subject: Subject<S>; drags: WeakMap<Board.Held, Drag.Held<S>> }>

/** A probe kept for a placer: a method, so one kept for any state serves the type's own. */
type Probe<S> = { place(state: S, part: string): Mark | undefined }

// NOTE: each placer's probe, kept by the placer, so the drag's caches, which know a probe by its function, find a
// state placed at a preparation or a press again at the next. No caller can tell.
const probes = new WeakMap<object, Probe<never>>()

/** Where the board's placement of a state puts a part, found in it; none where the type doesn't place. */
const probeOf = <S>(placer: ((state: S) => Picture) | undefined): Drag.Context<S>["place"] => {
  if (placer === undefined) return undefined
  const known: Probe<S> | undefined = probes.get(placer)
  if (known !== undefined) return known.place
  const made: Probe<S> = { place: (state, part) => PictureOps.find(placer(state), part) }
  probes.set(placer, made)
  return made.place
}

/** What a step of the drag knows of the board: its drawing, and its placement where the subject gives no place of its own. */
const contextOf = <S>(subject: Subject<S>, model: Board.Model, board: Board.Of<S>, part: string, anchor: Point): Drag.Context<S> => ({
  draw: Board.drawer(model, board),
  part,
  anchor,
  start: board.state,
  check: subject.check,
  place: subject.place ?? probeOf(Board.placer(model, board)),
  drag: subject.drag
})

/**
 * The drag held, as the kind kept it, or else found again from the board's state: the spec a press on the part
 * starts, with what the press found, started again at each chain from what it remembered just before, and
 * remembering what it does now. Undefined where the state has no drag for the part any more.
 */
const holding = <S>(own: Own<S>, model: Board.Model, board: Board.Of<S>, held: Board.Held): Drag.Held<S> | undefined => {
  const kept = own.drags.get(held)
  if (kept !== undefined) return kept
  const spec = Drag.specFor(own.subject.drag, board.state, held.grabbed)
  if (spec === undefined) return undefined
  let drag: Drag.Held<S> = { spec, context: contextOf(own.subject, model, board, held.grabbed, held.anchor), memory: held.began }
  for (const chain of held.chains) drag = Drag.move({ ...drag, memory: chain.before }, chain.at).held
  return { ...drag, memory: held.memory }
}

/** The board holding a drag, the drag's own values kept for it. */
const keep = <S>(own: Own<S>, held: Board.Held, drag: Drag.Held<S>): Board.Held => {
  own.drags.set(held, drag)
  return held
}

type Moved<S> = Readonly<{ held: Drag.Held<S>; step: Drag.Step<S>; chained: boolean; before: Drag.Memory }>

/** A drag's plain data after a move made at `at`, which the keys hold at `pointer`. */
const heldAfter = <S>(held: Board.Held, moved: Moved<S>, at: Point, pointer: Point): Board.Held => ({
  ...held,
  part: moved.held.context.part,
  at,
  pointer,
  chains: moved.chained ? [...held.chains, { at, before: held.memory }] : held.chains,
  before: moved.before,
  memory: moved.held.memory,
  path: moved.step.path,
  shown: moved.step.preview(),
  dropTransition: moved.step.dropTransition
})

const refocus = <S>([model, requests]: Board.Next<S>, id: string): Board.Next<S> => [model, [...requests, { _tag: "Focus", id }]]

/** A part taken by the pointer at a point, or by the keys at its middle; undefined where the page has no drag for it. */
const pick = <S>(own: Own<S>, model: Board.Model, board: Board.Of<S>, part: string, pointer: Point | undefined, by: Board.By): Board.Next<S> | undefined => {
  const spec = Drag.specFor(own.subject.drag, board.state, part)
  if (spec === undefined) return undefined
  const draw = Board.drawer(model, board)
  const picture = draw(board.state)
  const mark = PictureOps.find(picture, part)
  if (mark === undefined) return undefined
  const anchor = pointer === undefined ? MIDDLE : Drag.anchorOf(mark, pointer)
  const at = pointer ?? Drag.grabIn(mark, anchor)
  const pressed = Drag.press(spec, contextOf(own.subject, model, board, part, anchor))
  const moved = Drag.move(pressed, at)
  const begun: Board.Held = {
    part,
    grabbed: part,
    anchor,
    at,
    pointer: at,
    by,
    pressedAt: at,
    isMoved: by === "keyboard",
    began: pressed.memory,
    chains: [],
    before: pressed.memory,
    memory: pressed.memory,
    path: "",
    shown: picture
  }
  const held = keep(own, heldAfter(begun, moved, at, at), moved.held)
  // A pointer's press may yet be a click: it says the part is held once it moves past the slop.
  const taken = { ...Board.still(model), held: Option.some(held), hover: Option.none(), cursor: Option.some(part), said: by === "keyboard" ? `${Board.spoken(picture, part)}, held.` : model.said }
  return by === "keyboard" ? refocus([taken, []], part) : [taken, []]
}

/** One step of the drag to a point: the part follows it, a change of branch blends in, and past the slop it's held. */
const moveTo = <S>(own: Own<S>, model: Board.Model, board: Board.Of<S>, held: Board.Held, pointer: Point): Board.Next<S> => {
  const drag = holding(own, model, board, held)
  if (drag === undefined) return letGo(own, model, board, held, true)
  const moved = Drag.move(drag, pointer)
  const isMoved = held.isMoved || isPast(pointer, held.pressedAt)
  // The keys have no pointer of their own. The next arrow starts from where this one left the grabbed point, so a
  // part an arrow ran into its limit moves back at the first arrow the other way.
  const next = keep(own, { ...heldAfter(held, moved, pointer, held.by === "keyboard" ? (moved.step.grab ?? pointer) : pointer), isMoved }, moved.held)
  const withHeld = { ...model, held: Option.some(next), said: isMoved && !held.isMoved ? `${Board.spoken(held.shown, held.part)}, held.` : model.said }
  const transition = moved.step.branchTransition
  const to = Board.lighted(model, board, next.shown)
  if ((moved.chained || next.path !== held.path) && transition !== false) {
    // The motion starts from what is on screen, a blend if one was playing, so a quick change of mind doesn't jump.
    return Board.played(withHeld, Motion.plan(Board.shown(model, board), to, transition ?? Drag.TRANSITION))
  }
  const playing = Option.getOrUndefined(model.play.playing)
  if (playing === undefined) return [withHeld, []]
  // The same branch, still blending in (a part held plays no other motion): the blend goes on to the newest preview.
  const plan = Motion.plan(playing.plan.from, to, playing.plan.transition)
  return [{ ...withHeld, play: { ...withHeld.play, playing: Option.some({ ...playing, plan }) } }, []]
}

/** The drag let go: the state its last step reached dropped, or the part put back, and the change played from the picture on screen. */
const letGo = <S>(own: Own<S>, model: Board.Model, board: Board.Of<S>, held: Board.Held, isCancel: boolean): Board.Next<S> => {
  const drag = isCancel ? undefined : holding(own, model, board, held)
  const drop = drag === undefined ? board.state : Drag.step(drag.spec, drag.context, held.before, held.at).drop
  const isChanged = !Drag.same(drop, board.state)
  const from = Board.shown(model, board)
  const loose = { ...Board.still(model), held: Option.none() }
  const to = Board.lit(loose, { ...board, state: drop })
  const done = { ...loose, said: `${Board.spoken(to, held.part)}, ${isChanged ? "dropped" : "put back"}.` }
  const dropped: ReadonlyArray<Board.Request<S>> = isChanged ? [{ _tag: "Dropped", state: drop }] : []
  const transition = held.dropTransition === false ? undefined : (held.dropTransition ?? Drag.TRANSITION)
  if (transition === undefined) return [done, dropped]
  const [playing, frames] = Board.played(done, Motion.plan(from, to, transition), { focus: held.by === "keyboard" ? held.part : undefined })
  return [playing, [...dropped, ...frames]]
}

/**
 * A pointer let go within the slop: no drag, so nothing moved or said, and the press on the part offered to the
 * kinds the page allows, as the board offers a press, so the pin takes it where the page allows one. A press is an
 * event the board itself follows none of, so the kinds are all it goes to.
 */
const clicked = <S>(model: Board.Model, board: Board.Of<S>, held: Board.Held): Board.Next<S> => {
  const loose: Board.Model = { ...Board.still(model), held: Option.none() }
  for (const kind of board.allow ?? []) {
    const answer = kind.update(loose, { _tag: "Pressed", id: held.part }, board)
    if (answer !== undefined) return answer
  }
  return [loose, []]
}

/** A key while a part is held: Escape puts it back; the keys' own drag drops with Space or Enter and walks with the arrows. */
const keyed = <S>(own: Own<S>, model: Board.Model, board: Board.Of<S>, held: Board.Held, key: string, isShift: boolean): Board.Next<S> => {
  if (key === "Escape") return held.by === "keyboard" ? refocus(letGo(own, model, board, held, true), held.part) : letGo(own, model, board, held, true)
  // A pointer's drag leaves the keys alone.
  if (held.by !== "keyboard") return [model, []]
  if (key === " " || key === "Enter") return refocus(letGo(own, model, board, held, false), held.part)
  const direction = DIRECTIONS[key]
  if (direction === undefined) return [model, []]
  return refocus(moveTo(own, model, board, held, Drag.nudge(held.memory, held.pointer, direction, isShift)), held.part)
}

/** A part the pointer comes over, or the keys focus, has its press's work done before the press, where the page drags it. */
const prepared = <S>(subject: Subject<S>, model: Board.Model, board: Board.Of<S>, part: string): Board.Next<S> | undefined =>
  Option.isSome(model.held) || Drag.specFor(subject.drag, board.state, part) === undefined ? undefined : [model, [{ _tag: "Prepare", part }]]

/**
 * The drag a page allows: a kind of `Board.Allow` made from the page's spec for each part.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const allow = <S>(subject: Subject<S>): Board.Allow<S> => {
  // NOTE: the parts a pointer takes hold of, found once for each drawing, and each drag's own values by the board's
  // plain data of it, which `holding` would find again the same. No caller can tell.
  const grabs = new WeakMap<Picture, ReadonlySet<string>>()
  const own: Own<S> = { subject, drags: new WeakMap() }
  return {
    name: "drag",
    holds: (model) => Option.isSome(model.held),
    shown: (model) => Option.getOrUndefined(model.held)?.shown,
    grabbable: (picture, board) => {
      const known = grabs.get(picture)
      if (known !== undefined) return known
      const found = new Set(subject.parts?.(board.state, picture) ?? picture.marks.filter((mark) => mark.press === true).map((mark) => mark.id))
      grabs.set(picture, found)
      return found
    },
    prepare: (model, board, part) => {
      const spec = Drag.specFor(subject.drag, board.state, part)
      return spec === undefined ? undefined : Drag.prepare(spec, contextOf(subject, model, board, part, MIDDLE))
    },
    update: (model, event, board) => {
      const held = Option.getOrUndefined(model.held)
      return Match.value(event).pipe(
        Match.tags({
          Grabbed: ({ id, at }): Board.Next<S> | undefined => (held === undefined ? pick(own, model, board, id, at, "pointer") : undefined),
          Moved: ({ at }): Board.Next<S> | undefined => {
            if (held === undefined || held.by !== "pointer") return undefined
            // A hand's tremor inside the slop moves nothing, so a click never shows a drag.
            return !held.isMoved && !isPast(at, held.pressedAt) ? [model, []] : moveTo(own, model, board, held, at)
          },
          Released: ({ at }) => {
            if (held === undefined || held.by !== "pointer") return undefined
            if (!held.isMoved && !isPast(at, held.pressedAt)) return clicked(model, board, held)
            if (at.x === held.at.x && at.y === held.at.y) return letGo(own, model, board, held, false)
            // The last step, at the release, and the drop it reaches: a change of branch the step began plays no
            // frame of its own, since the drop's motion starts from the picture it begins with.
            const stepped = moveTo(own, model, board, held, at)
            const last = Option.getOrUndefined(stepped[0].held)
            return last === undefined ? stepped : letGo(own, stepped[0], board, last, false)
          },
          Cancelled: () => (held === undefined ? undefined : letGo(own, model, board, held, true)),
          Key: ({ id, key, shift }) => {
            if (held !== undefined) return keyed(own, model, board, held, key, shift)
            return Option.isSome(id) && (key === " " || key === "Enter") ? pick(own, model, board, id.value, undefined, "keyboard") : undefined
          },
          Hovered: ({ id }) => (Option.isNone(id) ? undefined : prepared(subject, model, board, id.value)),
          Focused: ({ id }) => prepared(subject, model, board, id)
        }),
        Match.orElse(() => undefined)
      )
    }
  }
}
