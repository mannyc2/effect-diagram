/**
 * A diagram as an actor of a script: `make` gives any type's actor, moving by the type's own `motion`
 * (`Diagram.moving`) or by `thesis`, the blend every type has.
 *
 * An entry of its own: a page that only draws (`Diagram`) loads neither `motion` nor `morph`.
 *
 * @stability unstable
 * @since 4.0.0
 */
export { make, thesis } from "./internal/run/actor.ts"
export type { Motion, Moving } from "./internal/run/actor.ts"
