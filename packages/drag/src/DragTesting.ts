/**
 * The black-box feel laws (contract C2, `packages/effect-diagram/test/contracts/dragTesting.ts`; specs/04 §4.1): every
 * law read from a session's previews alone, so any engine and any `VarySolver` is checked alike (PAT-20). `feel` runs
 * them on the drag every caller gets (`Drag.start`); the suite itself takes the engine as a value, so a planted mutant
 * is checked the same way.
 *
 * @since 1.0.0
 */
import * as Array from "effect/Array"
import type * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as String from "effect/String"
import * as Drag from "./Drag.ts"
import type { Driver } from "./internal/drag/feel/driver.ts"
import { feelWith } from "./internal/drag/feel/suite.ts"
import type { Case, Law, Result } from "./internal/drag/feel/types.ts"
import * as Nodes from "./internal/drag/nodes.ts"
import {
  isBetween,
  isChaining,
  isClosest,
  isCustom,
  isDuring,
  isFloating,
  isOnDrop,
  isTransition,
  isVary,
  isWhenFar
} from "./internal/drag/tags.ts"

export type { Case, Law, Result } from "./internal/drag/feel/types.ts"

/**
 * Whether the match `matchId` of `spec` floats: its own id (after the starts a switch went through) names a `vary` or
 * a `between` the spec holds under `withFloating`, as the engine names its nodes (`Nodes.resolve`), whose part it
 * draws on the pointer over the state behind it.
 */
const floats = <S, A>(spec: Drag.Spec<S, A>, matchId: string): boolean => {
  const own = Array.lastNonEmpty(String.split(matchId, ">"))
  const under = (n: Nodes.Keyed<S, A>, floating: boolean): Option.Option<boolean> => {
    if (Nodes.isState(n)) return Option.none()
    if (isVary(n)) return n.id === own ? Option.some(floating) : Option.none()
    if (isBetween(n)) return n.id === own ? Option.some(floating) : among(n.nodes, floating)
    if (isClosest(n) || isCustom(n)) return among(n.nodes, floating)
    if (isWhenFar(n)) return Option.orElse(under(n.node, floating), () => under(n.background, floating))
    if (isFloating(n)) return under(n.node, true)
    if (isOnDrop(n) || isDuring(n) || isChaining(n) || isTransition(n)) return under(n.node, floating)
    return n satisfies never
  }
  const among = (nodes: ReadonlyArray<Nodes.Keyed<S, A>>, floating: boolean): Option.Option<boolean> =>
    Array.findFirst(nodes, (c) => under(c, floating))
  return Option.getOrElse(under(Nodes.resolve(Nodes.nodeOf(spec), {}), false), () => false)
}

/** The drag every caller gets, as the suite drives it. */
const engine: Driver = {
  start: (target, options) => Drag.start(target, options),
  reach: Drag.reach,
  mainMarks: Drag.mainMarks,
  grabOf: Drag.grabOf,
  grabPoint: Drag.grabPoint,
  floats,
  feel: Drag.Feel
}

/**
 * Every law (or `laws`) over every draggable part of every case, at zoom 0.5, 1 and 2 (or `zoomLevels`), read from the
 * previews alone, against the `VarySolver` in context (Levenberg-Marquardt where none is given), seeded alike on every
 * run. A law that checked nothing is not ok. Its error is `never`: a failing render refuses its state, as in
 * `Drag.start`, and a law it starves fails as unchecked.
 *
 * @since 1.0.0
 */
export const feel = <S, A, R, E>(
  target: Drag.Target<S, A, R, E>,
  cases: ReadonlyArray<Case<S>>,
  options?: {
    readonly laws?: ReadonlyArray<Law> | undefined
    readonly zoomLevels?: ReadonlyArray<number> | undefined
  }
): Effect.Effect<ReadonlyArray<Result>, never, R> => feelWith(engine)(target, cases, options)
