// A page that checks, fixes and looks at a diagram itself, as the docs' checks section does: the contract's handlers
// in the page, asked through the group's own client, with no PNG writer. test/mcp.test.ts builds it for a browser.
import { Effect } from "effect"
import { RpcTest } from "effect/rpc"
import { Diagrams, Handlers } from "effect-diagram/cli/mcp"

export const checkAndFix = (text: string) =>
  Effect.gen(function*() {
    const ask = yield* RpcTest.makeClient(Diagrams, { flatten: true })
    const check = yield* ask("check", { text, format: "yaml" })
    const fix = yield* ask("fix", { text, format: "yaml" })
    return { check, fix, look: yield* ask("look", { text: fix.text ?? text, format: "yaml" }) }
  }).pipe(Effect.scoped, Effect.provide(Handlers), Effect.runPromise)
