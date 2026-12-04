import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import merges from "./git-library-merges.ts"

export default Example.make({
  id: "motion-video-frames",
  title: "Frames for a video at 1920×1080",
  types: ["gitgraph"],
  features: ["score", "video"],
  level: 3,
  source: {
    ...merges.source,
    cite:
      `${merges.source.cite}, as git-library-merges draws it; the frame sizes from packages/effect-diagram/test/corpus/frames.json`
  },
  story:
    "Four of the rewrite's lanes branching and merging (git-library-merges; git-history-replay, the catalog's source, waits on a stable incremental git layout), as a score rendered frame by frame. On a 1920×1080 canvas and a 1080×1920 one a camera fits the drawing, then each commit and branch comes in turn; every frame at 30 fps is a scene, and each is written as a PNG of the video's size.",
  format: "mermaid",
  text: merges.text,
  code: code("motion-video-frames.ts")
})
