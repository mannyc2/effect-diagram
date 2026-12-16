/**
 * A diagram as a drag's target (contract C2, core's side): the one bridge from a type's catalog to the drag. A press on
 * a part drags the catalog's generated drags, the type's own over them (`Options.drag`), and a page's over the type's
 * (`DragTargetOptions.drag`); a choice applies as its patch, checked by the type's Schema, and draws as `drawTotal`
 * draws it from the scene the drag started on. Two choices in turn are one (`chain`), a line is grabbed by its ends
 * (by its body past both ends' zones, where it has one: `hasBody`), and the held part goes by the key the drawing
 * gives it once the choice's whole patch lands on the state it applies to (`heldAfter`): a line keyed by its ends
 * takes its new ends, a repeat's `#n` counted there. A type that moves by a manner has a join for its `between`s
 * (`Generated.join`) and plays a change of state as its own move (`move`).
 */
import * as Part from "@effect-diagram/doc/Part"
import * as Patch from "@effect-diagram/doc/Patch"
import * as Drag from "@effect-diagram/drag/Drag"
import type * as Layout from "@effect-diagram/layout/Layout"
import * as Mix from "@effect-diagram/motion/Mix"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { dual } from "effect/Function"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"
import { mannerOf, moveOf } from "../run/actor.ts"
import { type Diagram, type DrawOptions, TypeId } from "../run/diagramTypes.ts"
import { totalWith } from "../run/draw.ts"
import type { Choice, DragTarget, Generated, Join, Override } from "./catalogTypes.ts"
import * as Catalog from "./generate.ts"
import { pastReach } from "./values.ts"

/** How `dragTarget` draws (`look`, `width`, ...) and whose drags it runs: a page's own, over the type's. */
export interface DragTargetOptions<M> extends DrawOptions {
  /** The page's drags over the type's own. */
  readonly drag?: Override<M> | undefined
}

const isDiagram = (u: unknown): u is Diagram<unknown, unknown> =>
  Predicate.hasProperty(u, TypeId) && u[TypeId] === TypeId

const first = (args: IArguments | ReadonlyArray<unknown>) => isDiagram(args[0])

/** Weighted states, heaviest first; equal weights keep their order. */
const HEAVIEST_FIRST: Order.Order<readonly [unknown, number]> = /*#__PURE__*/ Order.mapInput(
  /*#__PURE__*/ Order.flip(Order.Number),
  ([, w]) => w
)

/**
 * A type's join for a drag's `between` (DESIGN-3 §10), where it moves by a manner, as a character does: the weighted
 * models mixed by its Schema's own mix (`Mix.fromSchema`), heaviest first and each next in by its share of the weight
 * so far, so a number comes out the weighted mean and a field that steps the heaviest's; the choice is the patch to
 * them, keyed and worded by the weights. A type with no manner has none: its drags mix marks, as its moves on a clock
 * blend drawings.
 */
export const joinOf = <M, E>(self: Diagram<M, E>): Join<M> | undefined => {
  if (mannerOf<M>(self) === undefined) return undefined
  const mixer = Mix.fromSchema(self.schema)
  const diff = Patch.diff(self)
  return (from, weighted) => {
    const [heaviest, ...rest] = Array.sort(weighted, HEAVIEST_FIRST)
    const [mixed] = heaviest === undefined ? [from] : Array.reduce(
      rest,
      heaviest,
      ([at, total], [model, w]) =>
        total + w > 0 ? [mixer.mix(at, model, w / (total + w)), total + w] as const : [at, total] as const
    )
    const shares = Array.map(weighted, ([, w]) => Number.round(w, 4))
    return {
      key: `join:${Array.join(Array.map(shares, (w) => `${w}`), "+")}`,
      gesture: "custom",
      label: `Blend ${Array.join(Array.map(shares, (w) => `${Number.round(w * 100, 0)}%`), ", ")}`,
      patch: diff(from, mixed),
      layout: []
    }
  }
}

/**
 * Two choices in turn as one, from the start: both patches, the later applied where the earlier left the model; keyed
 * as the drag keys a chain (`a>b`), in the later's words, with the rules it writes.
 */
export const chain = (before: Choice, after: Choice): Choice => ({
  ...after,
  key: `${before.key}>${after.key}`,
  patch: [...before.patch, ...after.patch]
})

/**
 * The spec a press at `at` on the part keyed `key` drags: the part grabbed there (a line by the end whose zone the
 * press is in, else by its body where it has one, else by its nearer end; a part that has no ends in the model by its
 * body), the catalog's drags generated for that grab and judged under the layout layer the target draws with
 * (`layer`), the type's own over them, and the page's over the type's, both told the press. A key that names no part
 * reaches nothing.
 */
const specAtWith = <M, E>(
  self: Diagram<M, E>,
  page: Override<M> | undefined,
  join: Join<M> | undefined,
  layer: Layout.Settings | undefined
) =>
(
  model: M,
  scene: Scene.Scene,
  key: string,
  at: Scene.Point
): Drag.Spec<M, Choice> =>
  Option.match(Part.fromKey(key), {
    onNone: () => Drag.closest<M, Choice>([]),
    onSome: (part) => {
      const press: Drag.Press = {
        at,
        grab: Drag.grabOf(
          scene,
          key,
          at,
          Catalog.endsIn(self.catalog, part, model),
          Catalog.bodyIn(self.catalog, part, model)
        )
      }
      const generated = Catalog.generate(
        self.catalog,
        self.engines,
        self.forms,
        join,
        model,
        scene,
        part,
        press.grab,
        layer,
        self.placeless
      )
      const own = Option.match(self.drag, {
        onNone: () => generated.all,
        onSome: (drag) => drag(generated, model, part, press)
      })
      return page === undefined ? own : page({ ...generated, all: own }, model, part, press)
    }
  })

const dragTargetWith = <M, E>(self: Diagram<M, E>, options?: DragTargetOptions<M>): DragTarget<M> => {
  const { drag, ...draw } = options ?? {}
  const apply = Patch.apply(self)
  return {
    apply: (model, choice) =>
      pastReach(self.catalog, model, choice) ? Option.none() : Result.getSuccess(apply(model, choice.patch)),
    render: (model, from) =>
      Effect.map(totalWith(self, model, { width: from.fit.given, previous: from, ...draw }), (d) => d.scene),
    specAt: specAtWith(self, drag, joinOf(self), draw.layout),
    keyOf: (choice) => choice.key,
    labelOf: (choice) => choice.label,
    chain,
    hasEnds: (part, state) => Option.exists(Part.fromKey(part), (ref) => Catalog.endsIn(self.catalog, ref, state)),
    hasBody: (part, state) => Option.exists(Part.fromKey(part), (ref) => Catalog.bodyIn(self.catalog, ref, state)),
    heldAfter: (part, choice, _grab, state) => Catalog.heldAfter(self.catalog, part, choice, state),
    move: moveOf(self, draw)
  }
}

/**
 * The one bridge from a type's catalog to a drag: a `Drag.Target` over the type's models whose actions are its
 * choices. `apply` is `Patch.apply` of a choice's patch (a state the Schema refuses is never shown), but of a generated
 * value set past 100 times what its collection's come to, which it refuses too (`pastReach`); a state draws as
 * `drawTotal` draws it, at the width of the scene the drag started on and from it, so a render never fails; `keyOf` and
 * `labelOf` are a choice's own; `chain` concatenates two patches. A press drags the catalog's generated drags with the
 * type's own over them and `options.drag`'s (a page's) over the type's. A type that moves by a manner plays a change of
 * state as that manner's move (`move`, DESIGN-3 §17); one with none has no `move`, and a board cross-fades its
 * drawings. `options`' look and width go over the scene's.
 */
export const dragTarget: {
  <M>(options?: DragTargetOptions<M>): <E>(self: Diagram<M, E>) => DragTarget<M>
  <M, E>(self: Diagram<M, E>, options?: DragTargetOptions<M>): DragTarget<M>
} = /*#__PURE__*/ dual(first, dragTargetWith)

const generateWith = <M, E>(
  self: Diagram<M, E>,
  model: M,
  scene: Scene.Scene,
  part: Part.Ref,
  press?: Drag.Press
): Generated<M> =>
  Catalog.generate(
    self.catalog,
    self.engines,
    self.forms,
    joinOf(self),
    model,
    scene,
    part,
    press?.grab ?? Catalog.CENTER,
    undefined,
    self.placeless
  )

/**
 * A part's generated drags on the scene on screen, for a press (at its middle unless given): `stay`, one spec per
 * gesture the part has (into a parent, a place in order, a move the engine meets in place, a value, a line's end), and
 * `all`, the default: the closest of them, floating, back to `stay` (or on to a free move or a value) far from every
 * one. On a layered drawing a move offers only the places the layout meets in place: another place in the part's
 * rank, or a later rank before its next line's end. Plain; one pass over the scene and the model.
 */
export const generate: {
  <M>(
    model: M,
    scene: Scene.Scene,
    part: Part.Ref,
    press?: Drag.Press
  ): <E>(self: Diagram<M, E>) => Generated<M>
  <M, E>(self: Diagram<M, E>, model: M, scene: Scene.Scene, part: Part.Ref, press?: Drag.Press): Generated<M>
} = /*#__PURE__*/ dual(first, generateWith)

const movesWith = <M, E>(
  self: Diagram<M, E>,
  model: M,
  scene: Scene.Scene,
  part: Part.Ref,
  options?: { readonly drag?: Override<M> | undefined }
): ReadonlyArray<Choice> => {
  const target = dragTargetWith(self, { drag: options?.drag })
  const key = Part.key(part)
  // A line with a body is grabbed by it too, pressed at its middle (D7); `Drag.actionsOf` presses a line at its ends.
  const middle = Catalog.bodyIn(self.catalog, part, model) ? Drag.grabPoint(scene, key, Catalog.CENTER) : undefined
  const body = middle === undefined ? [] : Drag.reach(target.specAt(model, scene, key, middle), target)
  return Array.filter(
    Array.dedupeWith([...Drag.actionsOf(target, model, scene, key), ...body], (a, b) => a.key === b.key),
    // `stay` stays out even where an `onDrop` adds to its patch (a page saving the pose a drop lands).
    (choice) => choice.key !== Catalog.STAY.key && choice.patch.length > 0 && Option.isSome(target.apply(model, choice))
  )
}

/**
 * Every choice a part's drags reach wherever a board grabs it that edits something (not `stay`) and that the model
 * takes (`Patch.apply` accepts its patch: a drag never shows a state its target refuses, so neither do the keys): a
 * line at each end, then at its middle where it has a body a press moves (a sequence's message, D7), any other part
 * at its middle; each key once, in the keyboard's order, a value nudged a step each way. What an agent and the
 * keyboard are offered. Plain.
 */
export const moves: {
  <M>(
    model: M,
    scene: Scene.Scene,
    part: Part.Ref,
    options?: { readonly drag?: Override<M> | undefined }
  ): <E>(self: Diagram<M, E>) => ReadonlyArray<Choice>
  <M, E>(
    self: Diagram<M, E>,
    model: M,
    scene: Scene.Scene,
    part: Part.Ref,
    options?: { readonly drag?: Override<M> | undefined }
  ): ReadonlyArray<Choice>
} = /*#__PURE__*/ dual(first, movesWith)
