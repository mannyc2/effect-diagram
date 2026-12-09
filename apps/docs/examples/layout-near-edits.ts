import * as Array from "effect/Array"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { code, data } from "../src/files.ts"
import reuse from "./flowchart-http-cache-reuse.ts"

const rfc = data("rfc9111-section4.txt")
const words = (s: string) => String.replace(s, /\s+/g, " ")

/** The text with its one `from` replaced; throws when `from` is not there, so an edit never misses its place. */
const swap = (text: string, from: string, to: string): string => {
  if (String.split(text, from).length !== 2) throw new Error(`the text holds "${from}" other than once`)
  return String.replace(text, from, to)
}

/**
 * Five requirements of RFC 9111 §4 (and §4.3.1's opening) that flowchart-http-cache-reuse leaves out, each added to
 * the text before it. Each names the sentence it follows, and the file throws when the committed RFC text lacks it.
 */
const steps: ReadonlyArray<{ readonly what: string; readonly says: string; readonly edit: (text: string) => string }> =
  [
    {
      what: "an Age header generated before reuse (§4.2.3)",
      says:
        "When a stored response is used to satisfy a request without validation, a cache MUST generate an Age header field",
      edit: (t) =>
        swap(
          swap(
            t,
            `fresh -->|yes| reuse["Reuse the stored response"]`,
            `fresh -->|yes| age["Generate the Age header §4.2.3"]\n  age --> reuse["Reuse the stored response"]`
          ),
          `stale -->|yes| reuse`,
          `stale -->|yes| age`
        )
    },
    {
      what: "the most recent stored response chosen (§4)",
      says: "When more than one suitable response is stored, a cache MUST use the most recent one",
      edit: (t) =>
        swap(
          t,
          `vary -->|yes| nocache{"no-cache directive? §5.2.2.4"}`,
          `vary -->|yes| recent["Use the most recent stored response §4"]\n  recent --> nocache{"no-cache directive? §5.2.2.4"}`
        )
    },
    {
      what: "a cache with no clock validating every use (§4)",
      says: "A cache without a clock (Section 5.6.7 of [HTTP]) MUST revalidate stored responses upon every use.",
      edit: (t) =>
        swap(
          t,
          `nocache -->|no| fresh{"Fresh? §4.2"}`,
          `nocache -->|no| clock{"Has a clock? §4"}\n  clock -->|no| validate\n  clock -->|yes| fresh{"Fresh? §4.2"}`
        )
    },
    {
      what: "an unsafe method written through (§4)",
      says: "A cache MUST write through requests with methods that are unsafe",
      edit: (t) =>
        swap(
          swap(
            t,
            `req["A request arrives"] --> uri{"Target URI matches? §4"}`,
            `req["A request arrives"] --> unsafe{"Unsafe method? §4"}\n  unsafe -->|no| uri{"Target URI matches? §4"}`
          ),
          `uri -->|no| fwd["Forward the request"]`,
          `uri -->|no| fwd["Forward the request"]\n  unsafe -->|yes| fwd`
        )
    },
    {
      what: "validation sent as a conditional request (§4.3.1)",
      says: "When generating a conditional request for validation",
      edit: (t) =>
        swap(t, `validate["Validate it with the origin §4.3"]`, `validate["Send a conditional request §4.3.1"]`)
    }
  ]

/** The five edits in order, each text the one before it edited. */
export const edits: ReadonlyArray<{ readonly what: string; readonly text: string }> = Array.reduce(
  steps,
  Array.empty<{ readonly what: string; readonly text: string }>(),
  (done, step) => {
    if (!String.includes(words(rfc.text), step.says)) throw new Error(`RFC 9111's text does not say: ${step.says}`)
    return [...done, { what: step.what, text: step.edit(done.at(-1)?.text ?? reuse.text) }]
  }
)

export default Example.make({
  id: "layout-near-edits",
  title: "Edits that move only what they must",
  types: ["flowchart"],
  features: ["near", "motion"],
  level: 2,
  source: {
    from: "spec",
    cite: "RFC 9111 §4, Constructing Responses from Caches, and §4.3.1, Sending a Validation Request",
    url: "https://www.rfc-editor.org/rfc/rfc9111#section-4",
    at: "2026-12-04"
  },
  story:
    "Five requirements of RFC 9111 §4 added to flowchart-http-cache-reuse one at a time, each edit drawn from the drawing before it (DrawOptions.previous) and fresh. At 1440 px the nodes an edit leaves alone move a median 0.8 px from the drawing before, 112.3 px at most (a step added above them moves them down a rank), against 31.5 px and 127.4 px drawn fresh; at 390 px the rail places them the same either way (0.0 px, 132.0 px at most).",
  format: "mermaid",
  text: reuse.text,
  data: [rfc],
  also: Array.flatMap(edits, (e, i) => [
    { caption: `Edit ${i + 1}, ${e.what}, drawn from the drawing before it`, text: e.text, width: 1440, near: true },
    { caption: `Edit ${i + 1}, drawn fresh`, text: e.text, width: 1440 }
  ]),
  code: code("layout-near-edits.ts")
})
