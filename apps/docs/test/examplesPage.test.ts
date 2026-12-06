// @vitest-environment happy-dom
/**
 * The examples page (/examples): its cards come in rounds, every type's first before any type's second; a card
 * opens its example in the playground, but one of a type of its own; the type picker offers the types the page has;
 * and the page's script (islands/examples.ts) filters in place, by words and by type, from the address and back to
 * every card, keeping what is asked in the address.
 */
import * as Effect from "effect/Effect"
import { HtmlServer } from "effect/ui/html"
import { afterEach, describe, expect, it } from "vitest"
import { type Card, examplesMd, ExamplesPage, playHref, rounds } from "../src/examplesPage.ts"
import { shows, start, words } from "../src/islands/examples.ts"
import type { Key } from "../src/keys.ts"

const card = (id: string, title: string, type: Key | "custom", typeName: string, alt = ""): Card => ({
  id,
  title,
  story: `${title}.`,
  type,
  typeName,
  href: playHref(id, "mermaid", type),
  src: `/e/${id}.svg`,
  width: 390,
  height: type === "gantt" ? 700 : 300,
  alt
})

const given: ReadonlyArray<Card> = [
  card("pie-votes", "Votes by party", "pie", "Pie", "A pie chart of 3 slices."),
  card("pie-budget", "A budget split", "pie", "Pie"),
  card("pie-fruit", "Fruit sold", "pie", "Pie"),
  card(
    "sequence-oauth-pkce",
    "Where PKCE's code verifier travels",
    "sequence",
    "Sequence",
    "A sequence of 4 messages."
  ),
  card("sequence-tls", "A TLS handshake", "sequence", "Sequence"),
  card("gantt-releases", "Node releases", "gantt", "Gantt"),
  card("custom-strip", "A strip of stops", "custom", "A type of its own")
]
const cards = rounds(given, (c) => c.type)

const render = async (): Promise<string> => {
  const page = await Effect.runPromise(
    HtmlServer.renderToHtml(ExamplesPage({ commit: "00000000", day: "2026-12-06", effect: "4.2.0" }, cards), {}, {
      budget: 0,
      static: true
    })
  )
  return page.html
}

describe("the cards", () => {
  it("come in rounds: each type's first, the types with the most first, then each type's second", () => {
    expect(cards.map((c) => c.id)).toEqual([
      "pie-votes",
      "sequence-oauth-pkce",
      "gantt-releases",
      "custom-strip",
      "pie-budget",
      "sequence-tls",
      "pie-fruit"
    ])
  })

  it("open the playground with the example's name; a text not in Mermaid also names its type", () => {
    expect(playHref("pie-votes", "mermaid", "pie")).toBe("/play?format=mermaid&example=pie-votes")
    expect(playHref("gantt-releases", "json", "gantt")).toBe("/play?format=json&type=gantt&example=gantt-releases")
    expect(playHref("custom-strip", "mermaid", "custom")).toBeUndefined()
  })
})

describe("the page", () => {
  it("draws each card once, with its anchor, and links all but the type of its own", async () => {
    const html = await render()
    for (const c of cards) expect(html.split(`id="${c.id}"`).length - 1).toBe(1)
    expect(html.match(/class="example-card-link"/g)?.length).toBe(cards.length - 1)
    expect(html).toContain(`<form class="search-field" action="/examples"`)
  })

  it("offers every type and the types its cards have, and no other", async () => {
    const html = await render()
    const offered = [...html.matchAll(/class="type-picker-choice" href="[^"]*" data-type(?:="([^"]*)")?/g)].map((m) =>
      m[1] ?? ""
    )
    expect(offered).toEqual(["", "gantt", "pie", "sequence", "custom"])
  })

  it("writes no metadata row", async () => {
    expect(await render()).not.toMatch(/[·•]/)
  })

  it("has a twin that lists every example by type, each linking to its own twin", () => {
    const md = examplesMd(cards)
    expect(md).toContain("## Pie\n\n- [Votes by party](/e/pie-votes.md): Votes by party.")
    expect(md.indexOf("## A type of its own")).toBeLessThan(md.indexOf("## Gantt"))
    for (const c of cards) expect(md).toContain(`(/e/${c.id}.md)`)
  })
})

describe("the search and the picker", () => {
  let stop: () => void = () => undefined
  afterEach(() => stop())

  const open = async (address: string) => {
    history.replaceState(null, "", address)
    document.body.innerHTML = await render()
    stop = start()
    const field = document.querySelector<HTMLInputElement>(".search-field-input")!
    const shown = () =>
      [...document.querySelectorAll<HTMLElement>(".masonry-item")].filter((li) => !li.hidden).map((li) =>
        li.firstElementChild!.id
      )
    const type = (text: string) => {
      field.value = text
      field.dispatchEvent(new Event("input"))
    }
    const pick = (key: string) =>
      document.querySelector<HTMLElement>(`.type-picker-choice[data-type="${key}"]`)!.click()
    const said = () => ({
      name: document.querySelector(".type-picker-name")?.textContent,
      current: document.querySelector(`.type-picker-choice[aria-current="true"]`)?.getAttribute("data-type"),
      status: document.querySelector(".filters-status")?.textContent,
      empty: document.getElementById("examples-empty")!.hidden,
      address: `${location.pathname}${location.search}`
    })
    return { field, shown, type, pick, said }
  }

  it("keeps the cards that hold every word, in their title, their drawing's description or their id", async () => {
    const page = await open("/examples")
    expect(page.shown()).toHaveLength(cards.length)
    page.type("PKCE")
    expect(page.shown()).toEqual(["sequence-oauth-pkce"])
    page.type("oauth")
    expect(page.shown()).toEqual(["sequence-oauth-pkce"])
    page.type("pie slices")
    expect(page.shown()).toEqual(["pie-votes"])
    expect(page.said()).toMatchObject({ status: "1 example", address: "/examples?q=pie+slices", empty: true })
  })

  it("keeps a type's cards when it is picked, and names it on the button", async () => {
    const page = await open("/examples")
    page.pick("pie")
    expect(page.shown()).toEqual(["pie-votes", "pie-budget", "pie-fruit"])
    expect(page.said()).toEqual({
      name: "Pie",
      current: "pie",
      status: "3 examples",
      empty: true,
      address: "/examples?type=pie"
    })
    expect(document.querySelector(".type-picker-icon svg")?.getAttribute("data-type")).toBe("pie")
    page.pick("")
    expect(page.shown()).toHaveLength(cards.length)
    expect(page.said()).toMatchObject({ name: "All types", current: "", address: "/examples" })
    expect(document.querySelector(".type-picker-icon svg")).toBeNull()
  })

  it("says when nothing is left, and its link shows every card again", async () => {
    const page = await open("/examples?type=gantt")
    page.type("handshake")
    expect(page.shown()).toEqual([])
    expect(page.said()).toMatchObject({ status: "No examples", empty: false })
    document.querySelector<HTMLElement>("#examples-empty a")!.click()
    expect(page.shown()).toHaveLength(cards.length)
    expect(page.said()).toMatchObject({ name: "All types", empty: true, address: "/examples" })
    expect(page.field.value).toBe("")
  })

  it("starts from what the address asks, and leaves an address with an unknown type at every type", async () => {
    const asked = await open("/examples?q=releases&type=gantt")
    expect(asked.shown()).toEqual(["gantt-releases"])
    expect(asked.field.value).toBe("releases")
    expect(asked.said()).toMatchObject({ name: "Gantt", current: "gantt" })
    stop()
    const unknown = await open("/examples?type=flowchart")
    expect(unknown.shown()).toHaveLength(cards.length)
    expect(unknown.said()).toMatchObject({ name: "All types", current: "" })
  })

  it("focuses the search on `/`, but not while a field has the keys", async () => {
    const page = await open("/examples")
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true }))
    expect(document.activeElement).toBe(page.field)
    page.field.value = "a"
    const typed = new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true })
    page.field.dispatchEvent(typed)
    expect(typed.defaultPrevented).toBe(false)
  })
})

describe("the words", () => {
  it("are the search's, in lower case, whatever the spaces", () => {
    expect(words("  OAuth   PKCE ")).toEqual(["oauth", "pkce"])
  })

  it("keep a card of the type picked, or of any when none is, holding every word", () => {
    const c = { type: "pie", text: "votes by party pie" }
    expect(shows(c, "", [])).toBe(true)
    expect(shows(c, "pie", ["votes", "party"])).toBe(true)
    expect(shows(c, "sequence", [])).toBe(false)
    expect(shows(c, "", ["votes", "budget"])).toBe(false)
  })
})
