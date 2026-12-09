/** One law's result, shared by every law of the group and the drag feel (`./drag.ts`). */

/** One law's result: the first counterexample, if any, the smallest one checking found. */
export interface LawResult {
  readonly law: string
  readonly ok: boolean
  readonly counterexample?: unknown
  readonly message?: string | undefined
  /**
   * A token that checks the failing model again, with the steps that shrank it (`LawOptions.replay`): only for a
   * model the law drew itself, not the guide example or a model it was given. Effect's own token
   * (`Arbitrary.Replay`), which holds only for the Effect release that made it.
   */
  readonly replay?: string | undefined
}
