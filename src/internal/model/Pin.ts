/**
 * The look a pin and a step give a picture, as rules, with no Schema: `Rule.PIN`, which `Paint.lit` runs where a page
 * gives none of its own, so the board loads it as data.
 *
 * @since 0.1.0
 */
import type { Rule } from "../../model/Rule.ts"
import type { Selector } from "../../model/Selector.ts"

/** How much of a part shows that a pin has no tie to, or that a step is ahead of. */
export const FADED = 0.2

/** How much of a part of a step behind the one being read shows. */
const SEEN = 0.55

/** Every instance: a record of no part whose `not` takes out none. */
const EVERY: Selector = { not: [] }

/**
 * The rules a picture is lit by, as `Paint.lit` holds what a reader lit: while something is pinned, a part with no
 * tie to the pin fades to 0.2; a part a step is ahead of fades to 0.2 too; and a part of a step behind the one being
 * read shows at 0.55, the later rule, so a part seen at an earlier step stays seen where a pin fades it. Each fades a
 * mark by its own opacity. The selections are the ones `Paint.lit` holds: `pin`, `pinned`, `step`, `seen` and
 * `ahead`. A page's own rules in their place light a picture its own way.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const PIN: ReadonlyArray<Rule> = [
  { select: EVERY, when: { selection: "pin", empty: "all" }, set: {}, else: { opacity: FADED } },
  { select: EVERY, when: "ahead", set: { opacity: FADED } },
  { select: EVERY, when: "seen", set: { opacity: SEEN } }
]
