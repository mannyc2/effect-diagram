// An agent fixes a diagram through the agent's verbs, the ones `effect-diagram mcp` serves. No model is called: the
// agent's side is the calls a model makes, written down, and the page's board takes its edit through `accept` like
// any other. `TestAgent` serves the verbs in memory against that board; the recording beside this file is what the
// session answered, and replaying it must answer the same.
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import * as BunPath from "@effect/platform-bun/BunPath"
import * as Agent from "effect-diagram/Agent"
import * as Data from "effect-diagram/Data"
import * as Diagram from "effect-diagram/Diagram"
import * as Png from "effect-diagram/Png"
import * as Testing from "effect-diagram/testing"
import * as TestAgent from "effect-diagram/testing/agent"
import * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import { mermaid as flowchart } from "effect-diagram/types/flowchart/mermaid"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Match from "effect/Match"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as TestClock from "effect/testing/TestClock"
import misspelt from "../check-misspelt-node.ts"

/** The page's diagram: the ready gate's flow with laws misspelt lasw. */
export const model = Result.getOrThrow(Schema.decodeResult(Data.codec(Flowchart, "yaml"))(misspelt.text))

// What the host serves: refs, measuring and fonts, PNGs through resvg (which reads its WASM and the default face
// through Bun's FileSystem and Path), and the flowchart type.
const host = Layer.mergeAll(
  Agent.refs(),
  Text.layerTables.pipe(Layer.provideMerge(Text.layerFontsBuiltin)),
  Png.layerWasm.pipe(Layer.provide(Layer.merge(BunFileSystem.layer, BunPath.layer))),
  Diagram.register([flowchart])
)

/** Whether the draw verb answered a PNG with bytes in it: a picture to look at. */
const pictured = Match.type<Agent.DrawResult>().pipe(
  Match.tag("Png", (drawn) => drawn.png.length > 0),
  Match.orElse(() => false)
)

/** One turn of the session: what the agent did, and what came back. */
export interface Turn {
  readonly agent: string
  readonly answer: unknown
}

/** The session, start to end: look at the board, check, take the fix, check again, look at the picture. */
export const session = Effect.gen(function*() {
  const turns: Array<Turn> = []
  const board = yield* Testing.TestSession.make(Flowchart)(model, { animate: false })
  const agent = yield* TestAgent.make(Flowchart)(board, { name: "fixer" })

  const first = yield* agent.look
  const checked = yield* agent.verbs.check({ diagram: { ref: first.ref }, reply: "none" })
  turns.push({
    agent: "check the board's diagram",
    answer: { ok: checked.ok, summary: checked.summary, problems: checked.problems }
  })

  // The problem carries its fix as a JSON Patch; the agent proposes exactly that to the page.
  const fix = Array.flatMap(checked.problems, (p) => p.fix ?? [])
  const proposed = yield* agent.propose(fix)
  turns.push({ agent: "propose the problem's fix", answer: proposed })

  const now = yield* agent.look
  const again = yield* agent.verbs.check({ diagram: { ref: now.ref }, reply: "none" })
  turns.push({ agent: "check again", answer: { ok: again.ok, summary: again.summary, problems: again.problems } })

  const drawn = yield* agent.verbs.draw({ diagram: { ref: now.ref }, width: 390 })
  turns.push({
    agent: "look at it at 390 px",
    answer: { words: drawn.words, problems: drawn.problems, png: pictured(drawn) }
  })
  return turns
}).pipe(
  Effect.scoped,
  Effect.provide(Layer.merge(Agent.handlers.pipe(Layer.provideMerge(host)), TestClock.layer()))
)
