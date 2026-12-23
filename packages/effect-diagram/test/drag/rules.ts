/**
 * The drag's own rules a test may break (`plant.ts`), and one of the board's, each a function of a module of its own that
 * the test file mocks:
 *
 * - `vi.mock("…/drag/pace.ts", async (real) => (await import("…/drag/rules.ts")).broken(await real()))`
 * - the same over `…/drag/view.ts`, for `landingFade`, and over the board's `space.ts`, for `dragCamera`.
 *
 * Each mocked function answers as the real one, unless the drag in hand has it broken. This file imports nothing of the
 * drag: a mock is made while the drag's modules load.
 */
import type * as Effect from "effect/Effect"
import * as Record from "effect/Record"
import * as Ref from "effect/Ref"
import type * as Space from "../../../board/src/internal/board/space.ts"
import type * as Pace from "../../../drag/src/internal/drag/pace.ts"

export interface Rules {
  /** What one sample pays: `(moved) => moved` pays a flick's whole travel in one. */
  readonly admission?: typeof Pace.admission | undefined
  /** When a render gives way: `() => true` to every newer one, so under steady movement none lands. */
  readonly interrupts?: typeof Pace.interrupts | undefined
  /** How a landing comes in: `() => undefined` shows it whole at once. */
  readonly landingFade?: (() => undefined) | undefined
  /** How a drag reads the board's camera. */
  readonly dragCamera?: typeof Space.dragCamera | undefined
}

const now = Ref.makeUnsafe<Rules>({})

/** The rules broken from now on: none, by `{}`. */
export const breakRules = (rules: Rules): Effect.Effect<void> => Ref.set(now, rules)

/** A module of the drag's with each of its functions `Rules` names answering as the rule broken now, or as itself. */
export const broken = <M extends object>(real: M): M => {
  const mocked: Record<string, unknown> = Record.fromEntries(Record.toEntries({ ...real }))
  for (const name of ["admission", "interrupts", "landingFade", "dragCamera"] as const) {
    const own = mocked[name]
    if (typeof own !== "function") continue
    mocked[name] = (...args: ReadonlyArray<never>) => Reflect.apply(Ref.getUnsafe(now)[name] ?? own, undefined, args)
  }
  return mocked as M
}
