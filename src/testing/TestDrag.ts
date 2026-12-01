/**
 * What a press costs, counted rather than timed, so the count is the same on every machine: how many drawings the
 * drag made to find where the part can go, how many states it placed without paint to probe with, where the type
 * places, and how many placements it can drop. A bench keeps the milliseconds.
 *
 * @since 0.1.0
 */
import { Option } from "effect"
import { of, spec } from "../drag/Derive.ts"
import { move, press as pressed, type Spec, targets, tree } from "../drag/Drag.ts"
import type { Module } from "../draw/Type.ts"
import { middle, type Picture, type Point } from "../model/Mark.ts"
import { errors } from "../model/Problem.ts"
import { find } from "../picture/Picture.ts"

/**
 * What one press cost: the drawings the type made in it, each state the drag tried drawn once, the states it placed
 * without paint (`Type.place`), each once, and the placements the drag found for the part.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Press = Readonly<{ draws: number; placed: number; placements: number }>

/**
 * What a drag session (press plus optional pointer moves and previews) cost, counted deterministically: total fixed
 * and drop-target candidates in the spec, unique drawings made, unique placements made without paint, model checks
 * evaluated, drop placements found, move steps run, and previews painted.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Session = Readonly<{
  candidates: number
  draws: number
  placed: number
  checks: number
  placements: number
  steps: number
  previews: number
}>

const countCandidates = (node: ReturnType<typeof tree>): number => {
  const self = node.tag === "Fixed" || node.tag === "DropTarget" ? 1 : 0
  let total = self
  for (const child of node.children) total += countCandidates(child)
  return total
}

/**
 * One press of a part of the model, by the drag its type's module gives, with no preparation, as a page presses a
 * part it hasn't prepared: the model's own drawing is on screen before it, so it isn't counted. The drag probes each
 * state by the type's placement where it places, as a board's drag does. None where the model
 * has no such part or the part doesn't drag.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const press = <Model>(module: Module<Model>, model: Model, part: string): Option.Option<Press> => {
  const rules = of(module)
  let draws = 0
  const drawings = new Map<Model, Picture>()
  const draw = (state: Model): Picture => {
    const known = drawings.get(state)
    if (known !== undefined) return known
    draws += 1
    const picture = module.type.draw(state)
    drawings.set(state, picture)
    return picture
  }
  let placed = 0
  const placements = new Map<Model, Picture>()
  const place = module.type.place
  const probe = place === undefined ? undefined : (state: Model, id: string) => {
    const known = placements.get(state)
    if (known !== undefined) return find(known, id)
    placed += 1
    const picture = place(state)
    placements.set(state, picture)
    return find(picture, id)
  }
  const drag = (state: Model, id: string): Spec<Model> | undefined => {
    const mark = find(draw(state), id)
    return mark === undefined ? undefined : Option.getOrUndefined(spec(rules, state, mark))
  }
  const held = drag(model, part)
  if (held === undefined) return Option.none()
  draws = 0
  const memory = pressed(held, { draw, part, anchor: { x: 0.5, y: 0.5 }, start: model, drag, place: probe }).memory
  return Option.some({ draws, placed, placements: targets(memory).length })
}

/**
 * One press plus pointer moves across a part of the model, counting every draw, placement, model check, candidate,
 * and preview deterministically across the session. When `points` is omitted, walks four points from the part's
 * middle toward the far corner of the initial picture. None where the model lacks the part or the part doesn't drag.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const session = <Model>(
  module: Module<Model>,
  model: Model,
  part: string,
  points?: ReadonlyArray<Point> | undefined
): Option.Option<Session> => {
  const rules = of(module)
  let draws = 0
  const drawings = new Map<Model, Picture>()
  const draw = (state: Model): Picture => {
    const known = drawings.get(state)
    if (known !== undefined) return known
    draws += 1
    const picture = module.type.draw(state)
    drawings.set(state, picture)
    return picture
  }
  let placed = 0
  const placements = new Map<Model, Picture>()
  const place = module.type.place
  const probe = place === undefined ? undefined : (state: Model, id: string) => {
    const known = placements.get(state)
    if (known !== undefined) return find(known, id)
    placed += 1
    const picture = place(state)
    placements.set(state, picture)
    return find(picture, id)
  }
  let checks = 0
  const checked = new Map<Model, boolean>()
  const check = (state: Model): boolean => {
    const known = checked.get(state)
    if (known !== undefined) return known
    checks += 1
    const ok = errors(module.type.check(state)).length === 0
    checked.set(state, ok)
    return ok
  }
  const drag = (state: Model, id: string): Spec<Model> | undefined => {
    const mark = find(draw(state), id)
    return mark === undefined ? undefined : Option.getOrUndefined(spec(rules, state, mark))
  }
  const initial = draw(model)
  const mark = find(initial, part)
  if (mark === undefined) return Option.none()
  const built = Option.getOrUndefined(spec(rules, model, mark))
  if (built === undefined) return Option.none()
  draws = 0
  const context = { draw, part, anchor: { x: 0.5, y: 0.5 }, start: model, check, drag, place: probe }
  const candidates = countCandidates(tree(built, context))
  let held = pressed(built, context)
  const foundPlacements = targets(held.memory).length
  const origin = middle(mark)
  const route = points ?? [0.25, 0.5, 0.75, 1].map((t) => ({ x: origin.x + (initial.width - origin.x) * t, y: origin.y + (initial.height - origin.y) * t }))
  let previews = 0
  for (const pointer of route) {
    const next = move(held, pointer)
    next.step.preview()
    previews += 1
    held = next.held
  }
  return Option.some({ candidates, draws, placed, checks, placements: foundPlacements, steps: route.length, previews })
}
