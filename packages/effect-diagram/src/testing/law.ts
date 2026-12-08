/** One law's result, shared by the laws (`./index.ts`) and the drag feel (`./drag.ts`). */

/** One law's result: the first counterexample, if any. */
export interface LawResult {
  readonly law: string
  readonly ok: boolean
  readonly counterexample?: unknown
  readonly message?: string | undefined
}
