/**
 * The engine's own unions told apart beside its per-move core: the landings, the view, the press, the spec's nodes and
 * the seen measure read every leaf's target and status, what every result shows and every mark of a state. Plain
 * guards, one a tag, each narrowing whichever of the engine's unions holds that tag (a target, a status, what a match
 * shows, a between's member, a render job, a spec's node, a mark). They sit on PAT-04's fence: through
 * `Data.taggedEnum`'s `$is`, whose one body every guard in the program shares, a line's step on a chain of 500 nodes
 * took 1.5 to 1.8 times as long (a press and 40 moves a run, four to six runs a tree, interleaved with the pinned base;
 * through these, 0.96 to 0.98). The match and the glide themselves (`match.ts`, `glide.ts`) compare their tags in
 * place: a guard shared by several unions sees all their shapes, and through these the line's step on the whole
 * library ran 1.12x. Off that path a union of the engine's is matched through `Data.taggedEnum` (`matchJob`, the
 * actor's commands and posts).
 */

/** A value of a tagged union. */
type Tagged = { readonly _tag: string }

/** `T`'s variant tagged `K`. */
type Variant<T, K extends string> = Extract<T, { readonly _tag: K }>

/** A target at a grabbed point (`fixed`, a switch). */
export const isPointTarget = <T extends Tagged>(g: T): g is Variant<T, "Point"> => g._tag === "Point"

/** A target at a part's zone (`dropTarget`, `zoneOf`). */
export const isZoneTarget = <T extends Tagged>(g: T): g is Variant<T, "Zone"> => g._tag === "Zone"

/** A leaf's status not checked yet. */
export const isPending = <T extends Tagged>(s: T): s is Variant<T, "Pending"> => s._tag === "Pending"

/** A leaf's status its check or its render refused. */
export const isRefused = <T extends Tagged>(s: T): s is Variant<T, "Bad"> => s._tag === "Bad"

/** A leaf's status checked, its render still to land. */
export const isChecked = <T extends Tagged>(s: T): s is Variant<T, "Checked"> => s._tag === "Checked"

/** A leaf's status once its render landed. */
export const isDrawnStatus = <T extends Tagged>(s: T): s is Variant<T, "Drawn"> => s._tag === "Drawn"

/** The start shown: nothing matched. */
export const isEmpty = <T extends Tagged>(a: T): a is Variant<T, "Empty"> => a._tag === "Empty"

/** One leaf: shown, a between's member, a render job. */
export const isLeaf = <T extends Tagged>(a: T): a is Variant<T, "Leaf"> => a._tag === "Leaf"

/** A vary: shown, a between's member, a render job at some numbers, a spec's node. */
export const isVary = <T extends Tagged>(a: T): a is Variant<T, "Vary"> => a._tag === "Vary"

/** A between's blend shown. */
export const isBlended = <T extends Tagged>(a: T): a is Variant<T, "Blended"> => a._tag === "Blended"

/** A blend's render job, by its join. */
export const isBlend = <T extends Tagged>(j: T): j is Variant<T, "Blend"> => j._tag === "Blend"

/** `fixed`: one state, at its guess till drawn. */
export const isFixed = <T extends Tagged>(s: T): s is Variant<T, "Fixed"> => s._tag === "Fixed"

/** `dropTarget`. */
export const isDropTarget = <T extends Tagged>(s: T): s is Variant<T, "DropTarget"> => s._tag === "DropTarget"

/** `closest`. */
export const isClosest = <T extends Tagged>(s: T): s is Variant<T, "Closest"> => s._tag === "Closest"

/** `between`. */
export const isBetween = <T extends Tagged>(s: T): s is Variant<T, "Between"> => s._tag === "Between"

/** `whenFar`. */
export const isWhenFar = <T extends Tagged>(s: T): s is Variant<T, "WhenFar"> => s._tag === "WhenFar"

/** `switchToStateAndFollow`: a state the drag goes on from by its own spec. */
export const isSwitch = <T extends Tagged>(s: T): s is Variant<T, "Switch"> => s._tag === "Switch"

/** `withFloating`. */
export const isFloating = <T extends Tagged>(s: T): s is Variant<T, "Floating"> => s._tag === "Floating"

/** `onDrop`. */
export const isOnDrop = <T extends Tagged>(s: T): s is Variant<T, "OnDrop"> => s._tag === "OnDrop"

/** `during`. */
export const isDuring = <T extends Tagged>(s: T): s is Variant<T, "During"> => s._tag === "During"

/** `withChaining`. */
export const isChaining = <T extends Tagged>(s: T): s is Variant<T, "Chaining"> => s._tag === "Chaining"

/** `withDropTransition` or `withBranchTransition`. */
export const isTransition = <T extends Tagged>(s: T): s is Variant<T, "Transition"> => s._tag === "Transition"

/** `custom`: an operator of the author's own. */
export const isCustom = <T extends Tagged>(s: T): s is Variant<T, "Custom"> => s._tag === "Custom"

/** A mark drawn by an outline: a line, or any shape written as one (the seen measure, per mark of every state). */
export const isPathMark = <T extends Tagged>(m: T): m is Variant<T, "Path"> => m._tag === "Path"

/** A box, its corners maybe round. */
export const isRectMark = <T extends Tagged>(m: T): m is Variant<T, "Rect"> => m._tag === "Rect"

/** A text. */
export const isTextMark = <T extends Tagged>(m: T): m is Variant<T, "Text"> => m._tag === "Text"

/** An ellipse. */
export const isEllipseMark = <T extends Tagged>(m: T): m is Variant<T, "Ellipse"> => m._tag === "Ellipse"

/** An icon. */
export const isIconMark = <T extends Tagged>(m: T): m is Variant<T, "Icon"> => m._tag === "Icon"

/** A picture. */
export const isImageMark = <T extends Tagged>(m: T): m is Variant<T, "Image"> => m._tag === "Image"

/** A press on a line's end. */
export const isEndGrab = <T extends Tagged>(g: T): g is Variant<T, "End"> => g._tag === "End"

/** A clip drawn by an outline of its own. */
export const isOutlineClip = <T extends Tagged>(c: T): c is Variant<T, "Outline"> => c._tag === "Outline"
