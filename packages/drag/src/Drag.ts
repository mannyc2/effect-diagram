/**
 * One drag algebra (U-drag-algebra, after Dragology: Horowitz, Blinn and Heer, UIST 2026). A spec says which states
 * a drag can reach and how the pointer is matched to them:
 *
 * - primitives: `fixed` (one state), `vary` (a continuous family the pointer solves for), `dropTarget` (one state
 *   while the pointer is inside a mark);
 * - combinators, over how zones and distance are derived: `closest`, `between`, `whenFar`, `switchToStateAndFollow`;
 * - modifiers: `withFloating`, `withSnapRadius`, `onDrop`, `during`, `withChaining`, `withDropTransition`,
 *   `withBranchTransition`.
 *
 * Distance is read from rendered states, as in the paper: a state's target is where the grabbed point sits when that
 * state is drawn. Reflow (a list that grows when an item joins it) and nested zones (lists in lists, groups in
 * groups) come out right by construction, with no zone geometry written per type.
 *
 * The catalog's drags are specs in this algebra (`generate`): into a parent, a place in an ordered collection, a move
 * that writes a layout rule the engine that drew the scene honours (`Order` and `Rank` in a layered engine, only
 * where it keeps the part in place (U-recommended); `Pin` in a free one; `Order` in reading order in a sequence
 * engine such as the rail), a value along a scale, a line's end. A type (`Draggable.drag`), a page
 * (`Board.Options.drag`) or an agent composes and overrides them; free drawings and widgets write theirs from the
 * same primitives.
 *
 * The engine (`start`) renders the states optimistically:
 *
 * - The first frames draw nothing. Every generated state carries a guess of its target, read in one plain pass over
 *   the scene on screen (s1's zones), so the first feedback costs what s1's probe did.
 * - Behind the pointer a fiber draws the states, nearest the pointer first, in the kernel's slices so no frame waits.
 *   Each state's target is kept for the drag, and its scene in a cache of the nearest. A render the pointer has left
 *   behind is interrupted; ending the drag interrupts all.
 * - The pointer pays for every change. A target read from a render glides from its guess at most as far as the
 *   pointer travels, and a newly drawn state's weight in a blend fades in the same way. Nothing the drag shows moves
 *   while the pointer is still: no render landing makes the preview jump. Once every render has landed and glided in,
 *   the drag is the settled spec, whichever render finished first.
 *
 * Why Dragology's start is quadratic: it renders every state in full when the drag starts, before the first frame
 * (a `fixed` renders its state to find the grabbed element; `between` renders all of its states and triangulates;
 * `dropTarget` renders its state for the target's bounds). That is k renders of a drawing of n marks, and k grows
 * with n (n places in a list, n parts a line's end can reach): O(n²), over 1,500 ms at 512 states. Here the start
 * reads k guesses in one O(n + k) pass, and the k renders run after the first frame, nearest first, off the pointer's
 * path.
 *
 * Effect where it adds value (U-effect-value): the engine's fiber, its interruption, the frame's SubscriptionRef and
 * Stream. The specs, the matching, the glide, the blend and the `vary` solve are plain (L-plain). The feel laws are
 * checked with no browser by `DragTesting.feel` (`effect-diagram/DragTesting`), which `dragFeel` in
 * `effect-diagram/testing` runs on a type's models.
 *
 * A board drives it through this module alone: each part's main mark (`mainMarks`), the spec a press drags and
 * whether it reaches a state (`specAt`, `reach`), the session started on that spec (`start`) with its keys and its
 * rest (`Session.towards`, `Session.idle`), and the transitions the spec asks for (`transitions`). An agent lists a
 * part's states (`moves`).
 *
 * Sources: Dragology (the algebra, distance from rendered states), today's `src/drag` (stickiness, guesses kept in
 * plain memory, the fuzzer), d1 (drags from the catalog), d3 (drops write layout rules per engine), d4 (`moves` for
 * agents, the keyboard), s1 (line ends, `Draggable`, zones read from the scene).
 *
 * @since 1.0.0
 */
import type * as Part from "@effect-diagram/doc/Part"
import type * as Motion from "@effect-diagram/motion/Motion"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import type * as Effect from "effect/Effect"
import { dual } from "effect/Function"
import type * as Scope from "effect/Scope"
import * as Catalog from "./internal/drag/catalog/generate.ts"
import { type ValueAxis, valueSpec as valueSpecOf } from "./internal/drag/catalog/values.ts"
import type {
  Choice,
  Draggable,
  Frame,
  Generated,
  Override,
  Session,
  Spec,
  StartOptions,
  Target
} from "./internal/drag/dragTypes.ts"
import * as Engine from "./internal/drag/engine.ts"
import * as Memory from "./internal/drag/memory.ts"
import * as Nodes from "./internal/drag/nodes.ts"

export type { ValueAxis } from "./internal/drag/catalog/values.ts"
export { SpecTypeId } from "./internal/drag/dragTypes.ts"
export type {
  Choice,
  Draggable,
  Frame,
  Generated,
  Gesture,
  Override,
  Session,
  Spec,
  StartOptions,
  Target
} from "./internal/drag/dragTypes.ts"

const node = Nodes.nodeOf
const isSpec = (u: unknown): boolean => u instanceof Nodes.SpecImpl

/** One state. Its target is where the grabbed point sits when it is drawn; `guess`, where it is expected till then. */
export const fixed = <M>(state: Choice, options?: { readonly guess?: Scene.Point | undefined }): Spec<M> =>
  Nodes.make({ _tag: "Fixed", state, guess: options?.guess })

/**
 * A continuous family of states whose numbers the drag solves each frame so the grabbed point sits under the
 * pointer, within `constraint` (each entry at most 0; numbers held at its edge slide along it): Gauss-Newton on
 * `guess`, corrected by the last landed render, or with no `guess` on the slope read from landed renders (Broyden),
 * each number first nudged by its step, back where on leaves the constraint. With no `constraint` the check stands
 * in: a solution whose state the model refuses keeps the numbers before it, so a drop is one the model takes. The
 * newest solution is drawn behind the pointer.
 */
export const vary = <M>(options: {
  readonly params: ReadonlyArray<number>
  readonly state: (params: ReadonlyArray<number>) => Choice
  readonly constraint?: ((params: ReadonlyArray<number>) => ReadonlyArray<number>) | undefined
  /** The grabbed point for some numbers, when it is known without drawing (a pinned node sits at its pin). */
  readonly guess?: ((params: ReadonlyArray<number>) => Scene.Point) | undefined
  /** The keyboard's nudge per number; default 8 (40 with Shift). */
  readonly step?: ReadonlyArray<number> | undefined
}): Spec<M> => Nodes.make({ _tag: "Vary", ...options })

/** One state while the pointer is inside `zone` as that state draws it, or as the scene on screen does (`start`). */
export const dropTarget = <M>(
  zone: string,
  state: Choice,
  options?: { readonly in?: "state" | "start" | undefined }
): Spec<M> => Nodes.make({ _tag: "DropTarget", zone, state, in: options?.in ?? "state" })

/** The spec whose target is nearest; the one shown keeps winning until another is `stickiness` px nearer (8). */
export const closest = <M>(
  specs: ReadonlyArray<Spec<M>>,
  options?: { readonly stickiness?: number | undefined }
): Spec<M> => Nodes.make({ _tag: "Closest", nodes: Array.map(specs, node), stickiness: options?.stickiness ?? 8 })

/** A blend of states weighted by inverse distance to the power `sharpness` (2); a drop lands on the heaviest. */
export const between = <M>(
  specs: ReadonlyArray<Spec<M>>,
  options?: { readonly sharpness?: number | undefined }
): Spec<M> => Nodes.make({ _tag: "Between", nodes: Array.map(specs, node), sharpness: options?.sharpness ?? 2 })

/** `background` while the pointer is more than `gap` px (48) from the spec's nearest target. */
export const whenFar: {
  <M>(background: Spec<M>, options?: { readonly gap?: number | undefined }): (self: Spec<M>) => Spec<M>
  <M>(self: Spec<M>, background: Spec<M>, options?: { readonly gap?: number | undefined }): Spec<M>
} = /*#__PURE__*/ dual(
  (args) => isSpec(args[1]),
  <M>(self: Spec<M>, background: Spec<M>, options?: { readonly gap?: number | undefined }): Spec<M> =>
    Nodes.make({ _tag: "WhenFar", node: node(self), background: node(background), gap: options?.gap ?? 48 })
)

/** When the drag reaches `state` it goes on from there: the start becomes that state and the spec `follow(model)`. */
export const switchToStateAndFollow = <M>(state: Choice, follow: (model: M) => Spec<M>): Spec<M> =>
  Nodes.make({ _tag: "Switch", state, follow })

/** The grabbed part drawn at the pointer over the state behind it, so it never leaves the pointer. */
export const withFloating = <M>(self: Spec<M>): Spec<M> => Nodes.make({ _tag: "Floating", node: node(self) })

/** Within `radius` px of the winning state's target, a floating part snaps to its place in that state. */
export const withSnapRadius: {
  (radius: number): <M>(self: Spec<M>) => Spec<M>
  <M>(self: Spec<M>, radius: number): Spec<M>
} = /*#__PURE__*/ dual(2, <M>(self: Spec<M>, radius: number): Spec<M> => {
  const s = node(self)
  return Nodes.make(s._tag === "Floating" ? { ...s, snap: radius } : { _tag: "Floating", node: s, snap: radius })
})

/** Maps the state a drop lands on (one more edit: a label, a tidy-up); still checked when it lands. */
export const onDrop: {
  <M>(f: (choice: Choice, model: M) => Choice): (self: Spec<M>) => Spec<M>
  <M>(self: Spec<M>, f: (choice: Choice, model: M) => Choice): Spec<M>
} = /*#__PURE__*/ dual(
  2,
  <M>(self: Spec<M>, f: (choice: Choice, model: M) => Choice): Spec<M> =>
    Nodes.make<M>({ _tag: "OnDrop", node: node(self), f })
)

/** Maps what the drag shows (a highlighted target, a measuring line), never what a drop does. */
export const during: {
  <M>(f: (scene: Scene.Scene, frame: Frame) => Scene.Scene): (self: Spec<M>) => Spec<M>
  <M>(self: Spec<M>, f: (scene: Scene.Scene, frame: Frame) => Scene.Scene): Spec<M>
} = /*#__PURE__*/ dual(
  2,
  <M>(self: Spec<M>, f: (scene: Scene.Scene, frame: Frame) => Scene.Scene): Spec<M> =>
    Nodes.make<M>({ _tag: "During", node: node(self), f })
)

/** Each `fixed` state the drag reaches becomes the start (`switchToStateAndFollow` on each), with the same spec. */
export const withChaining = <M>(self: Spec<M>): Spec<M> => Nodes.make({ _tag: "Chaining", node: node(self) })

const transition = (which: "drop" | "branch") =>
  dual(
    2,
    <M>(self: Spec<M>, options: Motion.TransitionOptions): Spec<M> =>
      Nodes.make({ _tag: "Transition", node: node(self), which, options })
  )

/** How the drop and a change of state play (`Motion.between`'s options); the states are unchanged. */
export const withDropTransition: {
  (options: Motion.TransitionOptions): <M>(self: Spec<M>) => Spec<M>
  <M>(self: Spec<M>, options: Motion.TransitionOptions): Spec<M>
} = /*#__PURE__*/ transition("drop")
export const withBranchTransition: {
  (options: Motion.TransitionOptions): <M>(self: Spec<M>) => Spec<M>
  <M>(self: Spec<M>, options: Motion.TransitionOptions): Spec<M>
} = /*#__PURE__*/ transition("branch")

/**
 * A part's generated drags on the scene on screen. Plain; one pass over the scene and the model. On a layered
 * drawing a move offers only the places the layout meets in place: another place in the part's rank, or a later
 * rank before its next line's end; an author adds re-layout moves to a spec.
 */
export const generate = <M>(diagram: Draggable<M>) => (model: M, scene: Scene.Scene, part: Part.Ref): Generated<M> =>
  Catalog.generate(diagram, model, scene, part, Memory.CENTER_GRAB)

/** Every state a spec reaches, in the order the keyboard offers them; a `vary` offers its state nudged. Plain. */
export const reach = <M>(spec: Spec<M>): ReadonlyArray<Choice> => Nodes.reach(node(spec))

/**
 * The transitions a spec asks for (`withDropTransition`, `withBranchTransition`), the first of each its tree names,
 * outermost first: how a page plays the drop, and each change of state while the drag lasts. Plain.
 * @stability unstable
 */
export const transitions = <M>(
  spec: Spec<M>
): { readonly drop?: Motion.TransitionOptions; readonly branch?: Motion.TransitionOptions } =>
  Nodes.transitions(node(spec))

/**
 * Every part's main mark on a scene, in the scene's order: the mark named as the part, else its first node or series
 * mark (a commit's dot, a bar). What a drag grabs, and where it reads each state's target; a board walks the parts in
 * this order. Kept per scene. Plain.
 * @stability unstable
 */
export const mainMarks: (scene: Scene.Scene) => ReadonlyMap<string, Scene.Mark> = Memory.mainMarks

/**
 * The spec a press at `at` on `part` drags: the part grabbed there (a line by its nearer end, where its collection
 * has ends; any other part at that point of its main mark), the type's drags generated for that grab, the type's own
 * over them, and `drag`'s (a page's) over the type's. What `start` runs from the same press: give it to `start`
 * (`StartOptions.spec`) to start on it, as a board does once a press passes the slop. Plain; one pass over the scene
 * and the model.
 * @stability unstable
 */
export const specAt = <M>(diagram: Draggable<M>) =>
(
  model: M,
  scene: Scene.Scene,
  part: Part.Ref,
  at: Scene.Point,
  options?: { readonly drag?: Override<M> | undefined }
): Spec<M> => Nodes.make(Engine.specAt(diagram, model, scene, part, at, options))

/**
 * Every state a part's drags reach wherever a board grabs it: a line at each end, any other part at its centre; each
 * once, in the keyboard's order. What an agent is offered (the agent's `moves`). Plain.
 * @stability unstable
 */
export const moves = <M>(diagram: Draggable<M>) =>
(
  model: M,
  scene: Scene.Scene,
  part: Part.Ref,
  options?: { readonly drag?: Override<M> | undefined }
): ReadonlyArray<Choice> => Engine.moves(diagram, model, scene, part, options)

/**
 * A value along a scale that the drag solves for, one number per axis, each at its pointer `path` from `value`, kept
 * within `min` and `max` and nudged by `step`. Its states are drawn exact (or rounded to `fine`) so the slope read off
 * them is true, and a drop rounds to `precision` (100: hundredths). How a chart writes its own value drags.
 */
export const valueSpec: <M>(
  axes: ReadonlyArray<ValueAxis>,
  label: (shown: ReadonlyArray<number>) => string,
  options?: { readonly precision?: number | undefined; readonly fine?: number | undefined }
) => Spec<M> = valueSpecOf

/**
 * Starts a drag of `part`, grabbed at `at` on `scene`, on `specAt`'s spec for that press (or `options.spec`, built
 * already). The first frame is matched against the guesses; the renders run behind the pointer, nearest first, until
 * every state is drawn or the drag ends. A diagram is a target through `Diagram.draggable`.
 */
export const start = <M>(target: Target<M>) =>
(
  model: M,
  scene: Scene.Scene,
  part: Part.Ref,
  at: Scene.Point,
  options?: StartOptions<M>
): Effect.Effect<Session<M>, never, Scope.Scope | Text.TextMetrics> =>
  Engine.launch({ target, model, scene, part, at, options })
