/**
 * A gallery card's alt text (draw.ts `altOf`): `Diagram.describe`'s first sentence, cut to 125 characters at a clause
 * boundary. The cases are describe's own sentences, from examples in the gallery.
 */
import * as BunServices from "@effect/platform-bun/BunServices"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Effect from "effect/Effect"
import * as String from "effect/String"
import { altMost, altOf, firstSentence, prepareExample, shortAlt } from "../src/draw.ts"
import { examples, examplesOf } from "../src/files.ts"

describe("a gallery card's alt text", () => {
  it("is the first sentence, which a numbered item or an abbreviation does not end", () => {
    expect(firstSentence("A Cynefin framework: five domains, each with its own way of deciding. Clear: duplicate-id."))
      .toBe("A Cynefin framework: five domains, each with its own way of deciding.")
    expect(shortAlt(
      "10 Steps to Naturalization: a flowchart of 12 steps and 11 lines, starting: 1. Determine if you are already a " +
        "U.S. citizen; No need to apply; 2. Determine if you are eligible; Not yet eligible."
    )).toBe(
      "10 Steps to Naturalization: a flowchart of 12 steps and 11 lines, starting: 1. Determine if you are already a " +
        "U.S. citizen."
    )
  })

  it("keeps a sentence that fits as it is", () => {
    const fits = "A flowchart of 6 steps and 5 lines, starting: Mermaid text; Model; Checked model; Scene."
    expect(shortAlt(fits)).toBe(fits)
  })

  it("keeps the whole items of a list that fit", () => {
    expect(shortAlt(
      "A flowchart of 11 steps and 15 lines, starting: A request arrives; Target URI matches? §4; Forward the request; " +
        "Method allows reuse? §4."
    )).toBe(
      "A flowchart of 11 steps and 15 lines, starting: A request arrives; Target URI matches? §4; Forward the request."
    )
    expect(shortAlt(
      "Mermaid's documented examples, by type: a pie chart of 7 slices, 522 in all: Flowchart 114 (22%), Class 38 " +
        "(7.3%), Sequence 38 (7.3%), Git graph 35 (6.7%), Block 30 (5.7%)."
    )).toBe(
      "Mermaid's documented examples, by type: a pie chart of 7 slices, 522 in all: Flowchart 114 (22%), Class 38 (7.3%)."
    )
  })

  it("never ends inside an item or on the lone word before a list", () => {
    expect(shortAlt(
      "A sequence of 13 messages between 2 participants (Client, Server), starting: c to s: ClientHello + key_share + " +
        "signature_algorithms + psk_key_exchange_modes + pre_shared_key; s to c: ServerHello + key_share."
    )).toBe("A sequence of 13 messages between 2 participants (Client, Server).")
    expect(shortAlt(
      "Share of electricity by source, 2024 (%): a radar chart of 5 curves on 6 axes, from 0 at the middle to 80 at the " +
        "rim: China, Coal 57.8, Gas 3.2, Nuclear 4.5, Hydro 13.4, Wind 9.9, Solar 8.3; United States, Coal 15.2."
    )).toBe(
      "Share of electricity by source, 2024 (%): a radar chart of 5 curves on 6 axes, from 0 at the middle to 80 at the rim."
    )
  })

  it("cuts before a bracket when the head runs long", () => {
    expect(shortAlt(
      "A successful Git branching model: a git graph of 11 commits on 5 branches (master, hotfix-1.2.1, release-1.2, " +
        "develop, myfeature), 5 of them merges."
    )).toBe("A successful Git branching model: a git graph of 11 commits on 5 branches.")
  })

  layer(BunServices.layer)((it) => {
    it.effect("reads a label's line break as a space, and leaves the parts listed after the summary out", () =>
      Effect.gen(function*() {
        const [usecase, packet] = yield* examplesOf(["usecase-gtfs-realtime", "packet-ipv4-header"])
        expect(altOf(prepareExample(usecase!))).toBe(
          "Who uses GTFS Realtime: a use case diagram of 2 actors, 4 use cases and 7 relationships: Trip updates; " +
            "Service alerts."
        )
        expect(altOf(prepareExample(packet!))).toBe(
          "The IPv4 header, RFC 791: a packet of 14 fields and 192 bits, in rows of 32."
        )
      }))

    it.effect("holds at most 125 characters on every card, and a cut one closes", () =>
      Effect.gen(function*() {
        for (const e of yield* examples) {
          const p = prepareExample(e)
          const alt = altOf(p)
          expect(alt.length, e.id).toBeGreaterThan(0)
          expect(alt.length, e.id).toBeLessThanOrEqual(altMost)
          // An alt the description holds word for word is its first sentence as describe writes it; any other was cut.
          if (!String.includes(Diagram.describe(p.diagram, p.checked), alt)) expect(alt, e.id).toMatch(/[.…]$/)
        }
      }))
  })
})
