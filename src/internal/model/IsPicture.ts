/**
 * The test of a picture, which `Picture` exports, apart from the picture's functions, so a module that reads a call's
 * first argument by it brings in none of them.
 */
import { Predicate } from "effect"
import type { Picture } from "../../model/Mark.ts"

/**
 * Whether a value is a picture: an object whose `marks` is a list. A dual function reads its first argument by it, so
 * a call is data-first when it is one; a point, a room or a limit is never one, though a limit names `marks` too.
 *
 * @category guards
 * @since 0.1.0
 * @stability stable
 */
export const isPicture = (value: unknown): value is Picture => Predicate.hasProperty(value, "marks") && Array.isArray(value.marks)
