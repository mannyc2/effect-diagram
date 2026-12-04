import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import tcp from "./state-tcp-connection.ts"

export default Example.make({
  id: "motion-scroll-score",
  title: "A score played by the page's scroll",
  types: ["state"],
  features: ["score", "scroll"],
  level: 2,
  source: tcp.source,
  story:
    "RFC 9293's states as state-tcp-connection draws them, and a score over them: an active open to ESTABLISHED, then the side that closes first through FIN-WAIT-1 and FIN-WAIT-2 to TIME-WAIT, the camera on each step's two states while its arrow grows in. A score is a timeline that takes only a time, so the code below plays it from the page's scroll: a share of the way down, times the score's length. The drawing here is the score's last frame.",
  format: "mermaid",
  text: tcp.text,
  code: code("motion-scroll-score.ts")
})
