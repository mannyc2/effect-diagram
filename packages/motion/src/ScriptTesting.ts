/**
 * The laws every actor is held to, and its own, checked by a seeded fuzzer over states, facts and rooms drawn from its
 * Schemas, as `DragTesting.feel` holds a target's drags to the drag laws. The library's laws:
 * - `mix`: a blend of two states is a state, and exact at both ends.
 * - `move`: a manner's move ends on the state it goes to, its keys are states, and its lengths are sane.
 * - `seek`: a line gives the same state at a time however it is sought, forwards or back.
 * - `frames`: every pinned moment lands on its frame's time exactly.
 * - `keys`: with no idle, the line at a key's time is the key.
 * A failure comes back shrunk, with its replay. Nothing here imports a test runner, and nothing runs an Effect.
 *
 * @since 1.0.0
 * @stability unstable
 */
import * as Laws from "./internal/motion/laws.ts"

export type { Law, LawsOptions, Outcome } from "./internal/motion/laws.ts"

/**
 * The library's laws and the actor's own, for an actor on the stage in context: one outcome per law.
 * @stability unstable
 */
export const laws = Laws.laws
