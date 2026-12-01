import { Optic } from "effect"
import { type Mark, Picture } from "../../src/index.ts"
import { Drag } from "../../src/drag/index.ts"
import type { Example } from "./Example.ts"

// Dragology's sixth study example: blocks on four tracks of a timeline. A block drags along its track and onto
// another, and stays inside the track it's on.

export type Block = Readonly<{ id: string; pos: number; track: number; color: string }>

export type State = Readonly<{ blocks: ReadonlyArray<Block> }>

const NUM_TRACKS = 4
const TRACK_H = 36
const GAP = 6
const BLOCK_W = 80
const TRACK_W = 340
const LEFT = 10
const TOP = 10

/** The furthest along its track a block's left edge can go. */
export const LAST = TRACK_W - BLOCK_W

/** The id of a block's mark. */
export const blockId = (id: string): string => `block-${id}`

const trackY = (track: number): number => TOP + track * (TRACK_H + GAP)

export const draw = (state: State): Mark.Picture => {
  const tracks = Array.from({ length: NUM_TRACKS }, (_, track): Mark.Mark => ({
    id: `track-${track}`,
    role: "track",
    of: ["tracks", track],
    shape: { type: "box", x: LEFT, y: trackY(track), width: TRACK_W, height: TRACK_H, radius: 4 },
    fill: "raised",
    stroke: "line-faint"
  }))
  const blocks = state.blocks.map((block, index): Mark.Mark => ({
    id: blockId(block.id),
    role: "block",
    of: ["blocks", index],
    shape: { type: "box", x: LEFT + block.pos, y: trackY(block.track), width: BLOCK_W, height: TRACK_H, radius: 6 },
    fill: block.color,
    words: Picture.words(block.id, { size: 13, weight: 600 }),
    ink: "bg",
    press: true
  }))
  return { title: "A timeline", width: 370, height: 200, marks: [...tracks, ...blocks] }
}

export const drag = (state: State, part: string): Drag.Spec<State> | undefined => {
  const index = state.blocks.findIndex((block) => blockId(block.id) === part)
  if (index === -1) return undefined
  // One vary of the block's place along each track, and the nearest track wins.
  const along = Array.from({ length: NUM_TRACKS }, (_, track) => {
    const onTrack: State = { blocks: state.blocks.map((block, at) => (at === index ? { ...block, track } : block)) }
    return Drag.vary(onTrack, [Optic.id<State>().key("blocks").at(index).key("pos")], {
      constraint: (s) => Drag.inOrder([0, s.blocks[index]?.pos ?? 0, LAST])
    })
  })
  return Drag.closest(along)
}

export const example: Example<State> = {
  id: "timeline",
  title: "Timeline",
  says: "Drag a block along its track or onto another track: it follows the pointer and stays inside the track.",
  uses: ["Closest", "Vary"],
  initial: {
    blocks: [
      { id: "Cats", pos: 10, track: 0, color: "series-1" },
      { id: "Dogs", pos: 100, track: 1, color: "series-4" },
      { id: "Clouds", pos: 50, track: 3, color: "series-3" }
    ]
  },
  draw,
  drag,
  // Every block on one of the four tracks and inside it, to a hundredth of a pixel.
  check: (state) =>
    state.blocks.every((block) =>
      Number.isInteger(block.track) && block.track >= 0 && block.track < NUM_TRACKS && Number.isFinite(block.pos) && block.pos >= -0.01
      && block.pos <= LAST + 0.01
    )
}
