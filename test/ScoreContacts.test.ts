import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import { Cue, Score } from "effect-diagram/score"
import { Review } from "effect-diagram/score/review"
import { Contact } from "effect-diagram/score/act"
import { Flowchart } from "effect-diagram/types"

// A score's contacts (handoffs/character-kit/BRIEF.md, step 1): a moment a part touches a page, on a word or a time,
// which changes nothing the score draws, and which `Score.contacts` gives as the input a browser's glue sends
// (handoffs/parcel-library/boundary.md, section 3).

const FLOW: Flowchart.Model = { title: "Copy and paste", nodes: [{ id: "a", label: "Copy" }, { id: "b", label: "Paste" }], edges: [{ from: "a", to: "b" }] }
const WORDS: Cue.Words = { W2: [["poke", 2567, 2800], ["the", 2800, 2900], ["button", 2900, 3300]] }
const CUES: ReadonlyArray<unknown> = [
  { _tag: "Vary", at: { line: "W2", word: "poke" }, align: "lands", duration: 600, patch: [{ op: "replace", path: "/nodes/0/label", value: "Copied" }] },
  { _tag: "Contact", id: "poke", at: { line: "W2", word: "poke" }, kind: "press", on: { place: "copy" }, by: "hand:right", label: "poke" },
  { _tag: "Contact", at: { after: "poke", delay: 633 }, kind: "type", on: { x: 412.5, y: 88 }, text: "94107" },
  { _tag: "Edit", at: { ms: 2800 }, duration: 600, patch: [{ op: "replace", path: "/nodes/1/label", value: "Pasted" }] }
]
const score = Schema.decodeUnknownSync(Score.Score)({ type: "flowchart", model: FLOW, cues: CUES, words: WORDS })
const timeline = Score.resolve(Flowchart, score as Score.Score<Flowchart.Model>)

describe("a score's contacts", () => {
  it("reads a Contact cue and writes it back, on the page's own channel", () => {
    expect(Schema.encodeSync(Score.Score)(score).cues).toEqual(CUES)
    expect(score.cues.map(Cue.channelOf)).toEqual(["model", "contact", "contact", "model"])
    expect(() => Schema.decodeUnknownSync(Cue.Cue)({ _tag: "Contact", at: { ms: 0 }, kind: "click", on: { x: 0, y: 0 } })).toThrow()
  })

  it("lands each on its anchor's time, beside a change of the model, and changes nothing drawn", () => {
    expect(timeline.problems).toEqual([])
    const contacts = timeline.changes.filter((change) => change.channel === "contact")
    expect(contacts.map((change) => [change.start, change.end])).toEqual([[2567, 2567], [3200, 3200]])
    for (const change of contacts) expect(change.after).toBe(change.before)
    // The Vary lands on the poke as the contact does, and the Edit plays on while the type lands.
    expect(timeline.changes.find((change) => change.cue._tag === "Vary")?.end).toBe(2567)
    expect(Score.at(timeline, 3200).model?.change.cue._tag).toBe("Edit")
  })

  it("gives the browser's glue its input: each contact's time, kind, place or point, and what it names", () => {
    const sent = Score.contacts(timeline)
    expect(sent).toEqual([
      { t: 2567, kind: "press", at: { place: "copy" }, label: "poke", by: "hand:right" },
      { t: 3200, kind: "type", at: { x: 412.5, y: 88 }, text: "94107" }
    ])
    // The same JSON the act kit's Schema reads, which a page's side declares again.
    expect(Schema.decodeUnknownSync(Schema.Array(Contact.Contact))(JSON.parse(JSON.stringify(sent)))).toEqual(sent)
  })

  it("is told by the review as a milestone on a row of its own", () => {
    const sections = Review.gantt(timeline).sections
    expect(sections.map((section) => section.name)).toEqual(["model", "contact"])
    expect(sections[1]?.tasks.map((task) => task.milestone)).toEqual([true, true])
  })
})
