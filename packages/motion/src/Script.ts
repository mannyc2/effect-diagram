/**
 * Scripts: facts on times. A fact says what is true from then on (an actor arrived on a part, holds a pose, has
 * pressed a part), never how anything moves. The shared facts are one tagged union of Schemas, none of which names a
 * body; an actor adds its own beside them. `plan` folds a script into a line: the page read once, a move between each
 * two states from the actor's manner, each fact's time pinning one moment of its move, every pinned moment moved to
 * the first frame at or after it and the lengths fitted so it lands there. A mistake is a Problem at its fact, never
 * a failure. A line seeks by replay, so any time gives the same state however it is reached.
 *
 * @since 1.0.0
 * @stability unstable
 */
import * as Scripts from "./internal/motion/script.ts"
import * as Lives from "./internal/motion/scriptLive.ts"

export type { PlanOptions } from "./internal/motion/plan.ts"
export { LiveError } from "./internal/motion/scriptLive.ts"
export type { Live, TellOptions } from "./internal/motion/scriptLive.ts"
export {
  Arrived,
  Contact,
  ContactFact,
  Dropped,
  Fact,
  Frame,
  FrameRate,
  Held,
  Hovered,
  InvalidState,
  Moment,
  Patched,
  Posed,
  Pressed,
  Restyled,
  Scrolled,
  Span,
  Typed,
  UnknownFact,
  UnknownPart,
  UnknownPose,
  UnknownWay,
  Unreachable
} from "./internal/motion/scriptTypes.ts"
export type {
  Actor,
  Drawn,
  Entry,
  Focus,
  Ground,
  Key,
  Layer,
  Length,
  Line,
  Manner,
  Move,
  Placed,
  Room,
  Script,
  ScriptError
} from "./internal/motion/scriptTypes.ts"

/**
 * A script of these entries, in order.
 * @stability unstable
 */
export const make = Scripts.make

/**
 * A fact on a time: a number is milliseconds.
 * @stability unstable
 */
export const at = Scripts.at

/**
 * A fact after the one before it, once that change is done and its state has held for the actor's least hold.
 * @stability unstable
 */
export const after = Scripts.after

/**
 * A fact on a word of the narration: when the narration says it. A word it never says is a Problem that names the word,
 * and so is one said more than once, unless the use is named: `{ line: "L04", word: "ask", nth: 2 }`.
 * @stability unstable
 */
export const onWord = Scripts.onWord

/**
 * A script's JSON Schema against the facts an actor understands: what an agent may write.
 * @stability unstable
 */
export const schema = Scripts.schema

/**
 * A script read from JSON against an actor's facts, or every Problem in it, each at its path.
 * @stability unstable
 */
export const decode = Scripts.decode

/**
 * Every code a plan's Problems carry, with its severity and what it means: the one table the motion skill and the docs
 * read, as `Problem.codes` is for a diagram's.
 * @stability unstable
 */
export const codes = Scripts.codes

/**
 * Plans a script for an actor from its first state, against one reading of the page, at the `FrameRate` provided.
 * @stability unstable
 */
export const plan = Scripts.plan

/**
 * An actor standing on another's line, which moves under it: a scroll's page (a number line, the page moved up by
 * it), or any line whose state `where` places. The actor's `ride` is given that ground while a state holds, and the
 * line reads it at any time it likes; the actor's own moves are the page's, drawn where the page is.
 *
 * ```ts
 * const scroll = yield* Script.plan(scrolls, View.scroller({ align: "end" }), View.top)
 * const line = yield* Script.plan(facts, Diagram.actor(Mascot).pipe(Script.riding(scroll)), first)
 * ```
 * @stability unstable
 */
export const riding = Scripts.riding

/**
 * How many Problems plans have found, by code: a `Metric.frequency`.
 * @stability unstable
 */
export const problemCount = Scripts.problemCount

/**
 * How long plans take: a `Metric.timer`.
 * @stability unstable
 */
export const planTime = Scripts.planTime

/**
 * A line that grows while it plays, for facts learned as they come: each told fact appended, planned with those told
 * in the same frame, and its `tell` done when its own moment is drawn, on the page as it reads then. A fact told before
 * its move would leave plays as a film of the same facts would; one told late, taken back or met by a new reading of
 * the page is planned again from the next frame's state, its velocity kept. A fact told `within` a time is due by then, as a host's input
 * waiting on it is: its manner told the room, its keys giving to fit, and what still can't make it `script/late`.
 * Frames are paced on the `Clock`, and each contact due on one goes to `Host.Input` when the host takes input.
 * @stability unstable
 */
export const live = Lives.live

/**
 * How long a live line takes to draw a told fact's moment: a `Metric.timer`.
 * @stability unstable
 */
export const tellTime = Lives.tellTime
