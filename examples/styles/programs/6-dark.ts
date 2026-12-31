/** Dark mode for a styled drawing: each colour of a finish has its dark value, so the writer is asked for the scheme. */
import * as Look from "effect-diagram/Look"
import * as Svg from "effect-diagram/Svg"
import * as Effect from "effect/Effect"
import { poster } from "../src/looks.ts"
import { road } from "./2-one-truck-two-scenes.ts"

export const dayAndNight = road.pipe(
  Effect.map((scene) => ({
    day: Svg.write(scene),
    night: Svg.write(scene, { scheme: "dark" }),
    /** As the reader's system says. */
    either: Svg.write(scene, { scheme: "auto" })
  })),
  Effect.provideService(Look.Current, poster)
)
