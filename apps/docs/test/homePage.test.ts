/**
 * The homepage (homePage.ts): its title and lede over the ways to every example and to the playground; an example on
 * a plate, its drawing first and its Mermaid one press away; a drawing in a room, whose slider stays hidden until a
 * script finds the box can cross one of the drawing's edges; the install and a first drawing as it is given them, the
 * install read from the package's README; an example from each area on cards that open the playground, under a
 * heading that leads to every example; and the `.md` twin, which says the same.
 */
import * as Effect from "effect/Effect"
import { HtmlServer } from "effect/ui/html"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import type { TypeKey } from "../src/areas.ts"
import { type Card, playHref } from "../src/examplesPage.ts"
import { type HomeContent, homeMd, HomePage, installOf, lede, plateId, roomId, title } from "../src/homePage.ts"
import { edgesOf, narrowest, widestOf } from "../src/ui/Room.ts"
import { samples } from "../src/ui/samples.ts"

const card = (id: string, title: string, type: TypeKey): Card => ({
  id,
  title,
  story: `${title}, in a sentence.`,
  type,
  href: playHref(id, "mermaid", type),
  src: `/e/${id}.svg`,
  width: 390,
  height: 300,
  alt: `${title}, drawn.`
})

const forms = samples.flowchart.forms()

const content: HomeContent = {
  plate: {
    card: card(plateId, "Where PKCE's code verifier travels", "sequence"),
    forms: samples.sequence.forms(),
    text: "sequenceDiagram\n  Client->>Server: <code_verifier> & t_m"
  },
  room: {
    card: card(roomId, "What effect-diagram does with a text", "flowchart"),
    forms,
    file: "/assets/forms-flowchart-format-render-0.json"
  },
  install: "bun add effect-diagram@beta effect",
  first: { name: "first-drawing.ts", code: "export const pets = 1 < 2 && 3 > 2" },
  examples: [card("swimlane-a", "How an RFC is published", "swimlane"), card("packet-a", "The IPv4 header", "packet")]
}

const built = { commit: "00000000", day: "2026-12-06", effect: "4.2.0" }

const rendered = Effect.runPromise(HtmlServer.renderToHtml(HomePage(built, content), {}, { budget: 0, static: true }))
  .then((p) => p.html)

const escaped = (text: string): string => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")

/** The part of the page from the first `from` on, up to the next `to`. */
const between = (html: string, from: string, to: string): string => {
  const start = html.indexOf(from)
  expect(start).toBeGreaterThanOrEqual(0)
  const end = html.indexOf(to, start + from.length)
  return html.slice(start, end < 0 ? undefined : end)
}

describe("the homepage", () => {
  it("opens with its title and lede, over the ways to every example and to the playground", async () => {
    const html = await rendered
    expect(html).toContain(`<h1 class="hero-title">${title}</h1>`)
    expect(html).toContain(`<p class="hero-lede">${lede}</p>`)
    const actions = between(html, `<div class="hero-actions">`, "</header>")
    expect([...actions.matchAll(/ href="([^"]*)"/g)].map((m) => m[1])).toEqual(["/examples", "/play"])
  })

  it("shows an example on a plate, its drawing first and its Mermaid one press away, with no script", async () => {
    const html = await rendered
    const plate = between(html, `<div class="tabs"`, `<section class="section"`)
    expect(plate).toContain(`data-frame="plate"`)
    expect(plate.indexOf(`id="plate-drawing"`)).toBeLessThan(plate.indexOf(`id="plate-text"`))
    expect(plate.match(/<div class="ed-r\d+-[\d_-]+">/g)).toHaveLength(content.plate.forms.length)
    expect(plate).toContain(`<code>${escaped(content.plate.text)}</code>`)
    expect(plate).toContain(`<p class="tabs-caption">${content.plate.card.title}</p>`)
    expect([...plate.matchAll(/<input class="tabs-input" type="radio" name="plate" value="(\w+)"( checked)?>/g)]
      .map((m) => [m[1], m[2] !== undefined])).toEqual([["drawing", true], ["text", false]])
    expect(plate).toContain(`>Mermaid</label>`)
    expect(plate).not.toContain("<script")
  })

  it("puts a drawing in a room, its slider from a phone's width to the widest form, hidden till of use", async () => {
    const html = await rendered
    const room = between(html, `<figure class="room"`, "</figure>")
    const widest = Math.ceil(widestOf(forms))
    expect(room).toContain(`data-edges="${edgesOf(forms).join(" ")}"`)
    expect(room).toContain(`data-forms="${content.room.file}"`)
    expect(room).toContain(`<div class="room-box" id="room" style="--room-widest:${widest}px">`)
    expect(room.match(/<div class="ed-r\d+-[\d_-]+">/g)).toHaveLength(forms.length)
    expect(room).toContain(`<span class="room-caption">${content.room.card.title}</span>`)
    expect(room).toContain(`<span class="room-control" hidden>`)
    expect(room).toContain(
      `<input class="room-slider" id="room-width" type="range" min="${narrowest}" max="${widest}" step="1" ` +
        `value="${widest}" aria-controls="room">`
    )
    expect(room).toContain(`<output class="room-width" for="room-width">${widest} px</output>`)
  })

  it("gives the install and a first drawing as it is given them", async () => {
    const html = await rendered
    const install = between(html, `<section class="section" aria-labelledby="install">`, "</section>")
    expect(install).toContain(`<code>${escaped(content.install)}</code>`)
    expect(install).toContain(`<figcaption class="code-block-title">${content.first.name}</figcaption>`)
    expect(install).toContain(`<code>${escaped(content.first.code)}</code>`)
  })

  it("ends with an example of each area on cards that open the playground, under a link to every example", async () => {
    const html = await rendered
    const examples = between(html, `<section class="section" aria-labelledby="examples">`, "</section>")
    expect(examples).toContain(`<a class="section-link" href="/examples">Examples`)
    expect([...examples.matchAll(/class="example-card-link" href="([^"]*)"/g)].map((m) => m[1]))
      .toEqual(content.examples.map((c) => escaped(c.href ?? "")))
  })

  it("writes no dot between data", async () => {
    expect(await rendered).not.toMatch(/[·•]/)
  })
})

describe("the room's numbers", () => {
  it("are its forms' widths: the widest form, and each width from which the drawing takes another", () => {
    expect(widestOf(forms)).toBe(Math.max(...forms.map((f) => f.scene.width * f.scene.fit.scale)))
    const froms = forms.map((f) => f.from).sort((a, b) => a - b)
    expect(edgesOf(forms)).toEqual(froms.slice(1))
    expect(edgesOf([...forms].reverse())).toEqual(froms.slice(1))
  })
})

describe("the install", () => {
  it("is the sh block under a README's Install, and the package's README has one", () => {
    expect(installOf("# x\n\n## Install\n\n```sh\nbun add x\n```\n\n```sh\nnot this\n```\n")).toBe("bun add x")
    expect(installOf("# x\n\n## Use\n\n```sh\nbun add x\n```\n")).toBeUndefined()
    const readme = readFileSync(join(import.meta.dirname, "../../../packages/effect-diagram/README.md"), "utf8")
    expect(installOf(readme)).toMatch(/^bun add effect-diagram/)
  })
})

describe("the homepage's twin", () => {
  it("says the same in Markdown, under the page's headings, the drawings as their texts", async () => {
    const md = homeMd(content)
    const html = await rendered
    const headings = [...html.matchAll(/<h2 class="section-title"[^>]*>(.*?)<\/h2>/g)]
      .map((m) => m[1]!.replace(/<svg[\s\S]*?<\/svg>/g, "").replace(/<[^>]*>/g, ""))
    expect(md.startsWith(`# effect-diagram\n\n> ${lede}\n\n`)).toBe(true)
    expect([...md.matchAll(/^## (.*)$/gm)].map((m) => m[1])).toEqual([content.plate.card.title, ...headings])
    expect(md).toContain("```mermaid\n" + content.plate.text + "\n```")
    expect(md).toContain("```sh\n" + content.install + "\n```")
    expect(md).toContain("```ts\n" + content.first.code + "\n```")
    for (const c of [content.room.card, ...content.examples]) {
      expect(md).toContain(`- [${c.title}](/e/${c.id}.md): ${c.story}`)
    }
    expect(md.endsWith("Every example, by area and type: [/examples.md](/examples.md).\n")).toBe(true)
  })
})
