/**
 * What a thrown value says: an Error's message, or anything else as a string. A parser, a loader or a browser's
 * canvas throws, and the library words what it threw in a problem or an error's message by this one rule.
 */
import { Predicate } from "effect"

/**
 * What a thrown value says: an Error's message, or the value as a string where it threw something else.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const messageOf = (thrown: unknown): string => (Predicate.isError(thrown) ? thrown.message : String(thrown))
