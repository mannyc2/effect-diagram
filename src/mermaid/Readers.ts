/**
 * Every Mermaid kind, loaded now, as the format `all`, for a caller that reads them all. A page that draws one kind
 * at a time reads Mermaid through `lazy`, which loads each kind's grammar the first time a text needs it.
 */
import { Effect } from "effect"
import type * as Format from "../draw/Format.ts"
import * as Mermaid from "./Format.ts"
import * as Grammars from "../internal/mermaid/Grammars.ts"

/**
 * Every Mermaid kind, loaded now.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const all: Format.Format = Mermaid.make((kind) => Effect.succeed(Grammars.get(kind)))
