// A page that draws pies and XY charts from Mermaid text: `Mermaid.read` with both codecs (front matter, the
// grammars, the models' Schemas), then `Diagram.draw` with the built-in text metrics and the SVG writer. What
// reading Mermaid adds to the charts' draw path.
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Svg from "effect-diagram/Svg"
import * as Text from "effect-diagram/Text"
import { type Model_ as PieModel, Pie } from "effect-diagram/types/pie"
import { mermaid as pie } from "effect-diagram/types/pie/mermaid"
import { type Model_ as XyModel, XyChart } from "effect-diagram/types/xychart"
import { mermaid as xychart } from "effect-diagram/types/xychart/mermaid"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"

const read = Mermaid.read([pie, xychart])

type Read = { readonly type: string; readonly model: unknown }
/** Whether the read came from the codec named `type`: `Mermaid.read` has checked the model with that type's Schema. */
const from = <M>(type: string) => (r: Read): r is { readonly type: string; readonly model: M } => r.type === type
const [isPie, isXy] = [from<PieModel>("pie"), from<XyModel>("xychart")]

const write = (drawn: Effect.Effect<Diagram.Drawn, never, Text.TextMetrics>): string =>
  Svg.write(Effect.runSync(drawn.pipe(Effect.provideService(Text.TextMetrics, Text.metricsBuiltin))).scene)

/** The text as an SVG string fitted to `width`, or undefined when it reads as neither chart. */
export const svg = (text: string, width?: number): string | undefined => {
  const r = read(text)
  if (Result.isFailure(r)) return undefined
  const s = r.success
  if (isPie(s)) return write(Diagram.draw(Pie)(s.model, { width }))
  return isXy(s) ? write(Diagram.draw(XyChart)(s.model, { width })) : undefined
}
