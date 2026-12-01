/**
 * A drag performed: a reader's own press on a part and their moves along a straight path to where the part is in the
 * choice of it a label names, each step as `Drag.move` takes it, with the drawing a reader sees at each. What a
 * score's Drag cue plays, and what shows a drag works with no browser.
 *
 * @since 0.1.0
 */
import { Option, Result } from "effect"
import type { Mark, Picture, Point } from "../model/Mark.ts"
import * as Motion from "../picture/Motion.ts"
import * as Choices from "./Choices.ts"
import * as Derive from "./Derive.ts"
import * as Drag from "./Drag.ts"

/**
 * A drag performed: the choice it is to, where the pointer was at each step, from the press to the part's place in the
 * choice, the drawing a reader saw at each, the state its last step drops, and whether that is the choice's.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Performed<S> = Readonly<{
  choice: Choices.Choice<S>
  pointer: ReadonlyArray<Point>
  previews: ReadonlyArray<Picture>
  drop: S
  lands: boolean
}>

/**
 * Why a drag couldn't be performed: the drawing has no such part, or the part has no choice of that label, with the
 * labels it has.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Missed = Readonly<{ part: boolean; labels: ReadonlyArray<string> }>

/**
 * How a drag is performed: how its state is drawn, `Derive.subject`'s drawing where none is given, and in how many
 * moves, 12 where none is given.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Options<S> = Readonly<{ draw?: ((state: S) => Picture) | undefined; steps?: number | undefined }>

/**
 * Where a part is in a choice's drawing: by its id; or, as a part whose id says what it joins, an edge, has another in
 * a choice that joins it elsewhere, at its same place in the model; or, as a part moved to another list is at
 * another place too, and its id may name the list, the one part of its role the choice draws and the diagram doesn't.
 */
const landing = (drawn: Picture, choice: Picture, own: Mark): Mark | undefined => {
  const fresh = choice.marks.filter((mark) => mark.role === own.role && !drawn.marks.some((each) => each.id === mark.id))
  return choice.marks.find((mark) => mark.id === own.id) ?? choice.marks.find((mark) => mark.of.length > 0 && Motion.same(mark.of, own.of)) ?? (fresh.length === 1 ? fresh[0] : undefined)
}

/** Where a reader holds a part: its middle. */
const MIDDLE: Point = { x: 0.5, y: 0.5 }

/**
 * The drag of a part, by its mark's id, to the choice of it whose label is `to`: pressed at the part's middle, and
 * moved in `steps` even moves to where its middle is in the choice's drawing, each move `Drag.move`'s, and the drawing
 * at each its step's preview, the press's first. It fails with the labels the part has where none is `to`, and with
 * none where the drawing has no such part or it can't move.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const perform = <S>(rules: Derive.Rules<S>, state: S, part: string, to: string, options: Options<S> = {}): Result.Result<Performed<S>, Missed> => {
  const subject = Derive.subject(rules, state)
  const draw = options.draw ?? subject.draw
  const drawn = draw(state)
  const own = drawn.marks.find((mark) => mark.id === part)
  const spec = own === undefined ? undefined : Option.getOrUndefined(Derive.spec(rules, state, own))
  if (own === undefined || spec === undefined) return Result.fail({ part: own !== undefined, labels: [] })
  const listed = Choices.choices(rules, state, part, draw)
  const choice = listed.choices.find((each) => each.label === to)
  const landed = choice === undefined ? undefined : landing(drawn, choice.picture, own)
  if (choice === undefined || landed === undefined) return Result.fail({ part: true, labels: listed.choices.map((each) => each.label) })
  const drag = (at: S, held: string): Drag.Spec<S> | undefined => {
    const mark = draw(at).marks.find((each) => each.id === held)
    return mark === undefined ? undefined : Option.getOrUndefined(Derive.spec(rules, at, mark))
  }
  const context: Drag.Context<S> = { draw, part, anchor: MIDDLE, start: state, check: subject.check, drag }
  const from = Drag.grabIn(own, MIDDLE)
  const goal = Drag.grabIn(landed, MIDDLE)
  let held = Drag.press(spec, context)
  let last = Drag.step(held.spec, held.context, held.memory, from)
  const pointer: Array<Point> = [from]
  const previews: Array<Picture> = [last.preview()]
  const steps = Math.max(1, Math.round(options.steps ?? 12))
  for (let at = 1; at <= steps; at++) {
    const share = at / steps
    const point = { x: from.x + (goal.x - from.x) * share, y: from.y + (goal.y - from.y) * share }
    const moved = Drag.move(held, point)
    held = moved.held
    last = moved.step
    pointer.push(point)
    previews.push(last.preview())
  }
  return Result.succeed({ choice, pointer, previews, drop: last.drop, lands: Drag.same(last.drop, choice.state) })
}

/**
 * A drag's performer, for a score's Drag cue: `perform` by these rules, with the drawing the score gives.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const performer = <S>(rules: Derive.Rules<S>, options: Readonly<{ steps?: number | undefined }> = {}) =>
  (state: S, part: string, to: string, draw: (state: S) => Picture): Result.Result<Performed<S>, Missed> => perform(rules, state, part, to, { draw, steps: options.steps })
