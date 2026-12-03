/** `Diagram.Types` and `Diagram.types`: the types a host serves. */
import * as Context from "effect/Context"
import * as Layer from "effect/Layer"
import type { Any } from "../Diagram.ts"
import type * as Mermaid from "../Mermaid.ts"

/**
 * The types a host serves (agents, the CLI, Mermaid detection): each a type, or its Mermaid codec, which carries the
 * type and reads its text. Nothing registers on import.
 */
// oxlint-disable-next-line typescript/no-explicit-any -- declared: one list holds every type's codec
export class Types extends /*#__PURE__*/ Context.Reference<ReadonlyArray<Any | Mermaid.Codec<any>>>(
  "effect-diagram/Diagram/Types",
  { defaultValue: () => [] }
) {}

// oxlint-disable-next-line typescript/no-explicit-any -- as `Types`
export const types = (types: ReadonlyArray<Any | Mermaid.Codec<any>>): Layer.Layer<never> => Layer.succeed(Types, types)
