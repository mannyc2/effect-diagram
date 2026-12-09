// Words that would collide at phone width. The sequence never lets them: where a message's words don't fit over
// their arrow, the narrow form wraps them, and the drawing says which and where, a `wrapped` problem at the step's
// path. Pinned to the form as written (`layout.forms`), the words stay on one line and the drawing scrolls instead.
import * as Diagram from "effect-diagram/Diagram"
import * as Text from "effect-diagram/Text"
import type { Model_ as Sequence } from "effect-diagram/types/sequence"
import { mermaid } from "effect-diagram/types/sequence/mermaid"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import tls from "../sequence-tls13-handshake.ts"

export const handshake: Sequence = Result.getOrThrow(Schema.decodeResult(mermaid.codec)(tls.text))

/** The drawing's width and what it reports, at a width, with the author's forms when given. */
export const check = (width: number, forms?: ReadonlyArray<string>) =>
  Diagram.draw(mermaid.diagram)(forms === undefined ? handshake : { ...handshake, layout: { forms } }, { width }).pipe(
    Effect.map(({ problems, scene }) => ({
      width: scene.width,
      problems: Array.map(problems, (p) => ({ code: p.code, at: p.at, message: p.message }))
    })),
    Effect.provideService(Text.TextMetrics, Text.metricsBuiltin)
  )
