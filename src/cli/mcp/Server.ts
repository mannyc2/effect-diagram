/**
 * The library as an MCP server, so an agent that writes a diagram can check it, see it and read it back before
 * a person does: `effect-diagram-mcp`, over stdin and stdout. Each tool is a request of the contract,
 * `src/rpc/Diagrams.ts`: named by its tag, titled and described by its annotations, taking its payload, and
 * answered by the contract's handlers through the group's own client, in-process. A request whose answer is a
 * drawing to look at answers with its SVG as a PNG beside its words, drawn by the `Png` writer it asks for, and every
 * other with its data. It's an edge of the library, and the core imports none of it. It imports no PNG writer and no
 * platform itself, so a page can load it for `Diagrams` and `Handlers`: the bin, `src/mcp/main.ts`, serves the
 * tools over stdio with Bun's platform and resvg's writer. The tools, `layerTools`, are a module of their own,
 * `Tools.ts`, and the handlers another, `Served.ts`. The package's `sideEffects` says neither acts when it loads,
 * so a page that imports only `Diagrams` and `Handlers` bundles none of effect/ai's MCP server. A page that reads
 * other formats or types than the server's gives its own to `HandlersWithoutDependencies`. A request's
 * annotations are read by `Title`, `Summary` and `Image`, as each tool is titled, described and answered by them.
 */
export { Png, PngFailed } from "effect-diagram/png/service"
export { Diagrams, Image, Summary, Title } from "../rpc/Diagrams.ts"
export { Handlers, HandlersWithoutDependencies, Served } from "./Served.ts"
export { INSTRUCTIONS, layerStdio, layerTools } from "./Tools.ts"
