/**
 * A hybrid logical clock (Kulkarni et al., 2014): a wall-clock time in ms, a counter for events in the same ms, and
 * the replica that made it. Every edit a board lands takes the next time of its replica's clock (`tick`), and a
 * replica that hears of another's edit moves its clock past it (`receive`), so times only grow and two replicas order
 * every edit the same way (`Order`): by time, then counter, then replica. What `Board.Persistence` and
 * `@effect-diagram/board/EventLog` order edits by, in place of a version number each replica counts on its own.
 *
 * @since 1.0.0
 */
import * as Order_ from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Schema_ from "effect/Schema"

/** A time on a replica's hybrid logical clock. */
export interface Hlc {
  /** The wall-clock time it was made at, or the latest heard of, in ms since the epoch. */
  readonly wallMs: number
  /** Events within the same `wallMs`, counted from 0. */
  readonly logical: number
  /** The replica whose clock made it: what breaks a tie. */
  readonly replicaId: string
}

/** The time before every edit on a replica: 0 ms, count 0. */
export const zero = (replicaId: string): Hlc => ({ wallMs: 0, logical: 0, replicaId })

/** Whether a value is a clock time. Total: any value may be asked. */
export const isHlc = (u: unknown): u is Hlc =>
  Predicate.hasProperty(u, "wallMs") && Predicate.isNumber(u.wallMs) && Predicate.hasProperty(u, "logical") &&
  Predicate.isNumber(u.logical) && Predicate.hasProperty(u, "replicaId") && Predicate.isString(u.replicaId)

const finite = (n: number): number => (Number.isFinite(n) ? n : 0)

/** The next time on `local`'s clock at wall time `nowMs`: later than `local`, whatever the wall clock says. */
export const tick = (local: Hlc, nowMs: number): Hlc => {
  const now = finite(nowMs)
  return now > local.wallMs
    ? { wallMs: now, logical: 0, replicaId: local.replicaId }
    : { wallMs: local.wallMs, logical: local.logical + 1, replicaId: local.replicaId }
}

/** `local`'s clock once it hears of `remote` at wall time `nowMs`: later than both, on `local`'s replica. */
export const receive = (local: Hlc, remote: Hlc, nowMs: number): Hlc => {
  const wall = Math.max(local.wallMs, remote.wallMs, finite(nowMs))
  const logical = wall === local.wallMs && wall === remote.wallMs
    ? Math.max(local.logical, remote.logical) + 1
    : wall === local.wallMs
    ? local.logical + 1
    : wall === remote.wallMs
    ? remote.logical + 1
    : 0
  return { wallMs: wall, logical, replicaId: local.replicaId }
}

/** Times in order: by wall time, then counter, then replica id; two replicas sort the same edits the same way. */
export const Order: Order_.Order<Hlc> = /*#__PURE__*/ Order_.combine(
  Order_.combine(
    Order_.mapInput(Order_.Number, (h: Hlc) => h.wallMs),
    Order_.mapInput(Order_.Number, (h: Hlc) => h.logical)
  ),
  Order_.mapInput(Order_.String, (h: Hlc) => h.replicaId)
)

/** The later of two times. */
export const max = (a: Hlc, b: Hlc): Hlc => (Order(a, b) >= 0 ? a : b)

/** A clock time as JSON: what a log or a wire carries. */
export const Schema: Schema_.Codec<Hlc> = /*#__PURE__*/ Schema_.Struct({
  wallMs: Schema_.Finite,
  logical: Schema_.Finite,
  replicaId: Schema_.String
})
