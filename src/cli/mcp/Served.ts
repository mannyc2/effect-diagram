/**
 * What the MCP server reads, and the contract's handlers reading it. They import no MCP code, no PNG writer and no
 * platform, so a page that asks the contract itself, through `effect-diagram/cli/mcp`'s `Diagrams` and `Handlers`,
 * bundles only them.
 */
import { Layer } from "effect"
import { Format } from "effect-diagram"
import { all as Mermaid } from "effect-diagram/mermaid"
import * as Types from "effect-diagram/types"
import { FORMATS } from "../rpc/Diagrams.ts"
import * as Handled from "../internal/rpc/Handlers.ts"

/**
 * What the server reads: every format and every type, and a text none of the formats recognizes as Mermaid, which
 * agents write most, so a typo in its first line gets Mermaid's own fix.
 *
 * @stability unstable
 * @category layers
 * @since 0.1.0
 */
export const Served = Format.Formats.layer(FORMATS, { otherwise: Mermaid }).pipe(Layer.provideMerge(Types.layerAll))

/**
 * The contract's handlers with what they read left to their caller: the formats a text can be in (`Format.Formats`) and the
 * types they read with (`Types`), each selected through the layer's `R`, as `Format.read` selects them. A page
 * that reads only pie charts written as JSON provides `Format.Formats.layer([Json])` and `Types.layer(Pie)`.
 *
 * @stability unstable
 * @category layers
 * @since 0.1.0
 */
export const HandlersWithoutDependencies = Handled.layer

/**
 * The contract's handlers, reading what the server reads. They draw SVG and ask for no PNG writer, so a page can ask them itself.
 *
 * @stability unstable
 * @category layers
 * @since 0.1.0
 */
export const Handlers = HandlersWithoutDependencies.pipe(Layer.provide(Served))
