/**
 * What a page's drags keep: a board drags a flowchart from a first state its module keeps, as a page's own figure
 * is, and the page keeps each drop and drags on from it. What a drag reached and the page moved on from is let go.
 */
import { describe, expect, it } from "@effect/vitest"
import { setFlagsFromString } from "node:v8"
import { runInNewContext } from "node:vm"
import { Mark, Picture } from "effect-diagram"
import { Board } from "effect-diagram/board"
import { Drag } from "effect-diagram/drag"
import { Ptr } from "effect-diagram/examples"
import { Flowchart } from "effect-diagram/types"

/**
 * Which of these something still holds, as Node's collector finds, which a test gets once the flag is set. It
 * is run after a turn of the event loop, and again after a longer wait while any is still there, up to twenty
 * times. One run isn't enough on a busy machine: of 1,000 runs of a test like this, ten at a time, seven had one
 * to four of four diagrams still there after the first collection, and none after the second.
 */
const held = async (refs: ReadonlyArray<WeakRef<object>>): Promise<ReadonlyArray<boolean>> => {
  setFlagsFromString("--expose-gc")
  const collect: unknown = runInNewContext("gc")
  if (typeof collect !== "function") throw new Error("Node gave no collector")
  let still = refs.map(() => true)
  for (let pass = 0; pass < 20 && still.includes(true); pass++) {
    await new Promise((resolve) => setTimeout(resolve, pass))
    collect()
    still = refs.map((each) => each.deref() !== undefined)
  }
  return still
}

describe("a page's drags on a board", () => {
  it("let go of each state a node was moved from before the last drag, from a first state its module keeps", async () => {
    const allow = [Drag.of(Flowchart)]
    let model = Board.init({ id: "feeds" })
    let state: Flowchart.Model = Ptr.feeds
    /** One event through the board's update, the page keeping a drop. */
    const step = (event: Board.Event): ReadonlyArray<Board.Request<Flowchart.Model>> => {
      const [next, requests] = Board.update(model, event, { type: Flowchart.type, state, allow })
      model = next
      for (const request of requests) if (request._tag === "Dropped") state = request.state
      return requests
    }
    // "files" goes after "machines" and back before "scanners", six times, each drop ended as a reader who asked
    // for less motion has it.
    const dropped: Array<WeakRef<Flowchart.Model>> = []
    for (let drop = 0; drop < 6; drop++) {
      const picture = Flowchart.type.draw(state)
      const from = Mark.middle(Picture.find(picture, "node:files")!)
      const to = Mark.middle(Picture.find(picture, drop % 2 === 0 ? "node:machines" : "node:scanners")!)
      const before = state
      step({ _tag: "Grabbed", id: "node:files", at: from })
      step({ _tag: "Moved", at: { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 } })
      step({ _tag: "Moved", at: to })
      for (const request of step({ _tag: "Released", at: to })) {
        if (request._tag === "Frame") step({ _tag: "Frame", ticket: request.ticket, now: 0, isReduced: true })
      }
      expect(state).not.toBe(before)
      dropped.push(new WeakRef(state))
    }
    expect(await held(dropped.slice(0, 4))).toEqual([false, false, false, false])
    expect(dropped.at(-1)?.deref()).toBe(state)
  })
})
