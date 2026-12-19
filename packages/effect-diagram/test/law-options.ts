/**
 * What the soak (`bench/soak`) tells the laws about a built-in type besides its seed and runs: nothing today. The parts
 * a type gives no mark by design are the type's own word (`Diagram.Options.unmarked`), which the laws read from it.
 */
import type * as Diagram from "effect-diagram/Diagram"
import type * as Testing from "effect-diagram/testing"

/** The options every law run of `diagram` takes in the soak. */
export const lawOptions = <M, E>(_diagram: Diagram.Diagram<M, E>): Testing.LawOptions => ({})
