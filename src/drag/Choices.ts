/**
 * The states a part of a diagram of any type can take, each drawn, for an agent to pick from in place of rewriting
 * the source and checking what came back: the CLI's and the MCP server's `choices`. A part is a mark that can move,
 * by its id, as `Drag.parts` lists them. Its states are what one drag of it can leave, as `Drag.of` gives them, the
 * type's own moves first and then its Schema's, each that the type's check accepts. Each is drawn, and says in
 * words what it moves from the diagram's own drawing. A state that looks as the diagram does, or as a choice before
 * it, is no choice, and is left out, such as a flow's node written elsewhere in the list that the flow draws where
 * it was. A number the drag slides, as a quadrant point's x, takes more states than a list holds, so it is named
 * with its range in place of drawn.
 */
import { Function } from "effect"
import type { Picture } from "../model/Mark.ts"
import { errors } from "../model/Problem.ts"
import * as Motion from "../picture/Motion.ts"
import * as Sheet from "../internal/picture/Sheet.ts"
import * as Diff from "../scene/Diff.ts"
import type { Rules, Slide } from "./Derive.ts"

/**
 * A state the part can take: what it is in words, the state, its drawing, and what that moves.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Choice<S> = Readonly<{ label: string; state: S; picture: Picture; changes: string }>

/**
 * The most choices a part gives, more than a sheet shows at a glance, and the most states drawn to find them.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const MOST = { choices: 24, tries: 96 } as const

const STILL: Motion.Transition = { duration: 0, easing: "linear" }

/**
 * A picture as it looks: each mark as a reader sees it, with no `of` and no `joins`, the places in the model it's
 * drawn from, which a part written elsewhere in its list changes and the reader can't see.
 */
const seen = (picture: Picture): Picture => ({ ...picture, marks: picture.marks.map(Diff.seen) })

/** What a picture looks like as text, its marks by id, so two drawn in another order are the same. */
const lookOf = (picture: Picture): string => JSON.stringify([picture.width, picture.height, ...[...picture.marks].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))])

/**
 * The state's own drawing, and the states the part a mark draws can take, by the mark's id. Each is drawn as `draw`
 * draws it, and one that draws as the state does or as a choice before it is left out. At most MOST.choices are
 * given, from the first MOST.tries drawn, and `left` counts the states the part can take that weren't drawn.
 * `slides` are the numbers the drag slides, each with its range. A part the drawing doesn't have, or one with
 * nowhere else to go, gives none.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const choices = <S>(rules: Rules<S>, state: S, part: string, draw: (state: S) => Picture): Readonly<{ picture: Picture; choices: ReadonlyArray<Choice<S>>; slides: ReadonlyArray<Slide>; left: number }> => {
  const own = draw(state)
  const mark = own.marks.find((each) => each.id === part)
  const moves = mark === undefined || mark.of.length === 0 ? undefined : rules.moves(state, mark.of)
  const taken = (moves?.states ?? []).filter((moved) => errors(rules.type.check(moved.state)).length === 0)
  const looks = new Set([lookOf(seen(own))])
  const made: Array<Choice<S>> = []
  let drawn = 0
  for (const moved of taken) {
    if (made.length >= MOST.choices || drawn >= MOST.tries) break
    drawn++
    const picture = draw(moved.state)
    const looked = seen(picture)
    const key = lookOf(looked)
    if (looks.has(key)) continue
    looks.add(key)
    made.push({ label: moved.label, state: moved.state, picture, changes: Diff.words(Motion.plan(seen(own), looked, STILL)) })
  }
  return { picture: own, choices: made, slides: moves?.slides ?? [], left: taken.length - drawn }
}

/**
 * The diagram as it is, and each choice numbered from 1, as one picture to look at once, three to a row.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const sheet: {
  <S>(made: ReadonlyArray<Choice<S>>): (own: Picture) => Picture
  <S>(own: Picture, made: ReadonlyArray<Choice<S>>): Picture
} = /* @__PURE__ */ Function.dual(2, <S>(own: Picture, made: ReadonlyArray<Choice<S>>): Picture =>
  Sheet.of([{ label: "As it is", picture: own }, ...made.map((choice, index) => ({ label: `${index + 1}. ${choice.label}`, picture: choice.picture }))], 3))
