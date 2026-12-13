// A score played by the page's scroll. The score is a `Motion.timeline` over one drawing of RFC 9293's states: for
// each step a connection takes from CLOSED to TIME-WAIT, the camera frames the step's two states and its arrow
// grows in. A timeline takes only a time, so any stream of times plays it: `Motion.play` with the share of the
// page scrolled times the score's length.
import * as Motion from "effect-diagram/Motion"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Stream from "effect/Stream"
import { at, prepare } from "../../src/draw.ts"
import tcp from "../state-tcp-connection.ts"

export const scene = at(prepare("mermaid", tcp.text, "state"), 960).scene

/** An active open, then the side that closes first, to TIME-WAIT: each a state of the figure. */
export const walk = ["CLOSED", "SYN_SENT", "ESTAB", "FIN_WAIT_1", "FIN_WAIT_2", "TIME_WAIT"]
export const arrows = Array.map(walk.slice(1), (s, i) => `transitions/${walk[i]}->${s}`)

export const score = Motion.timeline([
  { _tag: "Show", scene },
  { _tag: "Camera", frame: [], duration: 300 },
  ...Array.flatMap(arrows, (arrow, i): ReadonlyArray<Motion.Step> => [
    { _tag: "Camera", frame: [`states/${walk[i]}`, `states/${walk[i + 1]}`], duration: 400 },
    { _tag: "Reveal", targets: [arrow], duration: 500 }
  ]),
  { _tag: "Camera", frame: [], duration: 600 }
])

/** The score at each share of the way down (0 at the top, 1 at the bottom). */
export const byScroll = <E, R>(shares: Stream.Stream<number, E, R>) =>
  Motion.play(score, Stream.map(shares, (share) => Number.clamp(share, { minimum: 0, maximum: 1 }) * score.durationMs))

/** On a page: the window's scroll as shares, each frame the score at that point (a view writes it out). */
export const onPage = byScroll(
  Stream.suspend(() =>
    Stream.fromEventListener(window, "scroll", { passive: true }).pipe(
      Stream.map(() => window.scrollY / Math.max(1, document.documentElement.scrollHeight - window.innerHeight))
    )
  )
)
