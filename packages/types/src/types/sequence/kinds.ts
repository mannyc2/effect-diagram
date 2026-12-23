/**
 * Sequence's block kinds and how its steps are keyed, shared by its Schema (`model.ts`, `check.ts`) and its drawing
 * (`plan.ts`): plain data, no Schema, so a page that only draws loads none.
 */
import type * as Part from "@effect-diagram/doc/Part"
import type { Step } from "./model.ts"

/** The kinds of block. */
export const blockKinds = ["loop", "alt", "opt", "par", "critical", "break", "rect"] as const

/** The kinds of block, to ask of any step's `type`. */
export const BLOCKS: ReadonlySet<unknown> = /*#__PURE__*/ new Set<unknown>(blockKinds)

/** A step that is a block. */
export type Block = Extract<Step, { readonly type: (typeof blockKinds)[number] }>

/** Whether a step is a block: narrowing on `type` cannot tell, as a branch's and an activation's are unions too. */
export const isBlock = (s: Step): s is Block => BLOCKS.has(s.type)

/** How steps are keyed, as the catalog keys them: an id, else `from->to`, else `#index`. */
export const STEPS: Part.Keying = { key: "steps", ends: ["from", "to"] }
