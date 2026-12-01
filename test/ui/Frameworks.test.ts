// @vitest-environment happy-dom
/**
 * Round 2's six shared examples on Effect UI pages: each page in examples/ draws its figure from effect-diagram's
 * examples/frameworks/figures.ts, and one fact is read off what each page shows. What a page shows is read from its
 * DOM tree: tag, attributes, style, form value, and children. Then a score played on an Effect UI page, on the
 * screen's frames and on its scroll. Each test fails where console.error runs.
 */
import type { Component } from "@effect/ui"
import { BrowserHost, type Html } from "@effect/ui/html"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "@effect/vitest"
import { Effect, Result } from "effect"
import { Figure, Mark, Motion, type Type } from "effect-diagram"
import { Pie } from "effect-diagram/types"
import type { MockInstance } from "vitest"
import * as Figures from "../../examples/frameworks/figures.ts"
import { FlowCards } from "../../examples/ui/flowCards.ts"
import { KanbanDrag } from "../../examples/ui/kanbanDrag.ts"
import { DonutActive } from "../../examples/ui/pieActive.ts"
import { DonutText } from "../../examples/ui/pieDonutText.ts"
import { PieInteractive } from "../../examples/ui/pieInteractive.ts"
import { LabelList } from "../../examples/ui/pieLabelList.ts"
import * as ScoreOnScroll from "../../examples/ui/scoreOnScroll.ts"

const ROOM = 640

// WHAT A PAGE SHOWS

type Shown = Readonly<{
  tag: string
  attrs: Readonly<Record<string, string>>
  style: Readonly<Record<string, string>>
  value: string | undefined
  children: ReadonlyArray<Shown | string>
}>

const styleOf = (text: string | null): Readonly<Record<string, string>> =>
  Object.fromEntries((text ?? "").split(";").flatMap((each) => {
    const [name, ...rest] = each.split(":")
    return name === undefined || rest.length === 0 ? [] : [[name.trim(), rest.join(":").trim()]]
  }))

const fromDom = (element: Element): Shown => ({
  tag: element.localName,
  attrs: Object.fromEntries([...element.attributes].filter((each) => each.name !== "style").map((each) => [each.name, each.value])),
  style: styleOf(element.getAttribute("style")),
  value: element instanceof HTMLSelectElement ? element.value : undefined,
  children: [...element.childNodes].flatMap((child): ReadonlyArray<Shown | string> =>
    child instanceof Element ? [fromDom(child)] : child.nodeType === 3 ? [child.textContent ?? ""] : []
  )
})

const every = (shown: Shown): ReadonlyArray<Shown> => [shown, ...shown.children.flatMap((child) => (typeof child === "string" ? [] : every(child)))]

const words = (shown: Shown): string =>
  shown.children.map((child) => (typeof child === "string" ? child : words(child))).join("").replace(/\s+/g, " ").trim()

const hasClass = (shown: Shown, name: string): boolean => (shown.attrs["class"] ?? "").split(/\s+/).includes(name)

const markOf = (page: Shown, id: string): Shown => {
  const found = every(page).find((each) => each.attrs["data-mark"] === id)
  if (found === undefined) throw new Error(`the page shows no ${id}`)
  return found
}

const pressed = (page: Shown): ReadonlyArray<string> =>
  every(page).flatMap((each) => (each.attrs["aria-pressed"] === "true" && each.attrs["data-mark"] !== undefined ? [each.attrs["data-mark"]] : []))

const withClass = (page: Shown, name: string): Shown => {
  const found = every(page).find((each) => hasClass(each, name))
  if (found === undefined) throw new Error(`the page shows no .${name}`)
  return found
}

const wordsAt = (mark: Shown): Mark.Point => {
  const text = every(mark).find((each) => each.tag === "text")
  const [x = Number.NaN, y = Number.NaN] = (text?.style["translate"] ?? "").split(/\s+/).map((each) => Number.parseFloat(each))
  const line = text === undefined ? undefined : every(text).find((each) => each.tag === "tspan" && each.attrs["y"] !== undefined)
  return { x: x + Number(line?.attrs["x"]), y: y + Number(line?.attrs["y"]) }
}

const ends = (mark: Shown): ReadonlyArray<Mark.Point> =>
  every(mark).flatMap((each) => (each.tag === "path" ? (each.attrs["d"] ?? "").split(/(?=[MLCQZ])/i) : [])).flatMap((piece) => {
    const numbers = piece.match(/-?\d*\.?\d+(?:e-?\d+)?/gi)?.map(Number) ?? []
    return numbers.length < 2 ? [] : [{ x: numbers[numbers.length - 2] as number, y: numbers[numbers.length - 1] as number }]
  })

const reach = (mark: Shown, center: Mark.Point): number => Math.max(...ends(mark).map((point) => Math.hypot(point.x - center.x, point.y - center.y)))

const centerOf = <P extends Type.Places>(figure: Figure.Figure<Pie.Model, P>, state: Pie.Model): Mark.Point => {
  const staged = Figure.stages(figure, state, { room: ROOM })
  const center = Result.isSuccess(staged) ? staged.success.layout?.anchors?.["center"] : undefined
  if (center === undefined) throw new Error("the figure's layout names no center")
  return center
}

// THE FACTS, ONE FOR EACH EXAMPLE

const inTheHole = (page: Shown): void => {
  const center = centerOf(Figures.DONUT_TEXT, Figures.VISITORS)
  const radius = Math.max(...Figures.VISITORS.slices.map((slice) => reach(markOf(page, `slice:${slice.label}`), center)))
  const note = markOf(page, "note:0")
  const at = wordsAt(note)
  expect(words(note)).toBe("1,125 visitors")
  expect(Math.hypot(at.x - center.x, at.y - center.y)).toBeLessThan(radius * 0.6)
}

const pastTheOthers = (page: Shown): void => {
  const center = centerOf(Figures.DONUT_ACTIVE, Figures.VISITORS)
  const [chrome, ...rest] = Figures.VISITORS.slices.map((slice) => reach(markOf(page, `slice:${slice.label}`), center))
  for (const other of rest) expect(chrome).toBeCloseTo(other * 1.08, 1)
}

const namesInside = (page: Shown): void => {
  const center = centerOf(Figures.LABEL_LIST, Figures.VISITORS)
  const radius = Math.max(...Figures.VISITORS.slices.map((slice) => reach(markOf(page, `slice:${slice.label}`), center)))
  const labels = Figures.VISITORS.slices.map((slice) => markOf(page, `share:${slice.label}`))
  expect(labels.map(words)).toEqual(Figures.VISITORS.slices.map((slice) => slice.label))
  for (const label of labels) expect(Math.hypot(wordsAt(label).x - center.x, wordsAt(label).y - center.y)).toBeLessThan(radius)
}

const monthPinned = (page: Shown, month: string): void => {
  const select = every(page).find((each) => each.tag === "select")
  expect(select?.value).toBe(month)
  expect(pressed(page)).toEqual([Figures.sliceOf(month)])
}

const cardsInBoxes = (page: Shown): void => {
  const drawing = Figure.toType(Figures.FLOW).draw(Figures.LABEL_FLOW, { room: ROOM })
  for (const node of Figures.LABEL_FLOW.nodes) {
    const box = every(page).find((each) => each.attrs["data-mark"] === `node:${node.id}` && hasClass(each, "ed-card"))
    if (box === undefined) throw new Error(`the page shows no card for ${node.id}`)
    const placed = Mark.placed(Mark.bounds(drawing.marks.find((mark) => mark.id === `node:${node.id}`)!))
    expect([box.style["left"], box.style["top"], box.style["width"], box.style["height"]]).toEqual([placed.x, placed.y, placed.width, placed.height].map((each) => `${each}px`))
    expect(words(withClass(box, "step"))).toBe([node.label, node.note].filter(Boolean).join(""))
  }
}

const droppedAndKept = (page: Shown): void => {
  expect(words(withClass(page, "state"))).toBe("Todo: Test, Write; Done: Ship")
  expect(words(withClass(page, "ed-said"))).toBe("Write, dropped.")
}

// THE DOM HARNESS

const at = (id: string): string => `[data-mark="${id}"]`
const frames = new Map<number, FrameRequestCallback>()
let handles = 0
let warned: MockInstance<typeof console.error> | undefined

beforeAll(() => {
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback): number => {
    handles += 1
    frames.set(handles, callback)
    return handles
  })
  vi.stubGlobal("cancelAnimationFrame", (handle: number): void => {
    frames.delete(handle)
  })
  const own = HTMLElement.prototype.getBoundingClientRect
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    return this.localName === "figure" ? new DOMRect(0, 0, ROOM, 480) : own.call(this)
  })
})

beforeEach(() => {
  warned = vi.spyOn(console, "error")
})

afterEach(() => {
  frames.clear()
  document.body.innerHTML = ""
  const calls = warned?.mock.calls ?? []
  warned?.mockRestore()
  warned = undefined
  expect(calls, "what the test wrote to console.error").toEqual([])
})

const found = (host: HTMLElement, query: string): Element => {
  const element = host.querySelector(query)
  if (element === null) throw new Error(`the page shows no ${query}`)
  return element
}

const settle = Effect.promise(() => new Promise<void>((resolve) => setTimeout(resolve, 10)))

const frameOn = async (): Promise<void> => {
  for (const now of [1000, 1000 + Motion.TRANSITION.duration * 2]) {
    const due = [...frames.values()]
    frames.clear()
    for (const callback of due) callback(now)
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

// MOUNTING A PAGE

const Host = BrowserHost.layer()

const mountUi = <Name extends string, Model, Msg, Events>(
  component: Component.Members<Name, {}, Model, Msg, Events, never, Html.Elements, any, never>
) =>
  Effect.gen(function*() {
    const host = document.createElement("div")
    document.body.append(host)
    const root = yield* BrowserHost.mountEffect(component, {}, host, { head: false })
    yield* settle
    return { host, root, shows: () => fromDom(host) }
  })

describe("round 2's six examples on an Effect UI page", () => {
  it.live("pie-donut-text: writes the note's words in the hole", () =>
    Effect.gen(function*() {
      const { shows } = yield* mountUi(DonutText)
      inTheHole(shows())
    }).pipe(Effect.provide(Host)))

  it.live("pie-active: draws Chrome's slice out past the others", () =>
    Effect.gen(function*() {
      const { shows } = yield* mountUi(DonutActive)
      pastTheOthers(shows())
    }).pipe(Effect.provide(Host)))

  it.live("pie-label-list: writes each slice's name inside the pie", () =>
    Effect.gen(function*() {
      const { shows } = yield* mountUi(LabelList)
      namesInside(shows())
    }).pipe(Effect.provide(Host)))

  it.live("pie-interactive: pins the month the select picks, and a press on a slice sets the select", () =>
    Effect.gen(function*() {
      const { host, shows } = yield* mountUi(PieInteractive)
      monthPinned(shows(), "January")
      const select = found(host, "select.month") as HTMLSelectElement
      select.value = "March"
      select.dispatchEvent(new Event("change", { bubbles: true }))
      yield* settle
      monthPinned(shows(), "March")
      found(host, `g${at("slice:May")}`).dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))
      yield* settle
      monthPinned(shows(), "May")
    }).pipe(Effect.provide(Host)))

  it.live("flow-cards: draws the page's card in each node's box", () =>
    Effect.gen(function*() {
      const { shows } = yield* mountUi(FlowCards)
      cardsInBoxes(shows())
    }).pipe(Effect.provide(Host)))

  it.live("kanban-drag: drops a card a reader moves, as a new state the page keeps", () =>
    Effect.gen(function*() {
      const { host, shows } = yield* mountUi(KanbanDrag)
      const sendKey = (name: string) =>
        Effect.gen(function*() {
          found(host, `g${at("card:Write")}`).dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }))
          yield* settle
        })
      yield* sendKey(" ")
      yield* sendKey("ArrowDown")
      yield* Effect.promise(frameOn)
      yield* sendKey("Enter")
      yield* Effect.promise(frameOn)
      yield* settle
      droppedAndKept(shows())
    }).pipe(Effect.provide(Host)))
})

describe("a score played on an Effect UI page, on the screen's frames and on its scroll", () => {
  const scoreOf = (page: Shown): Shown => withClass(page, "ed-score")

  it.live("shows at a place in its paragraphs what the screen's frames show at the time that place maps to, and changes on scroll", () =>
    Effect.gen(function*() {
      expect(ScoreOnScroll.timeAt(1.25)).toBe(2500)
      const { host, root, shows } = yield* mountUi(ScoreOnScroll.ScoreOnScroll)
      const start = scoreOf(shows())
      found(host, "button.play").dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))
      yield* settle
      for (let i = 0; i < 5; i++) root.send(ScoreOnScroll.Message.Ticked({ deltaTime: 500 }))
      yield* settle
      const played = scoreOf(shows())
      expect(played).not.toEqual(start)

      root.send(ScoreOnScroll.Message.Scrolled({ at: 1.25 }))
      yield* settle
      expect(scoreOf(shows())).toEqual(played)

      root.send(ScoreOnScroll.Message.Scrolled({ at: 2 }))
      yield* settle
      expect(words(markOf(scoreOf(shows()), "node:checked:label"))).toBe("Postage checked")

      root.send(ScoreOnScroll.Message.Scrolled({ at: 3 }))
      yield* settle
      expect(words(markOf(scoreOf(shows()), "node:checked:label"))).toBe("Postage checked, paid")

      // Playing past the end stops Play, and pressing Play again restarts from 0.
      found(host, "button.play").dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))
      yield* settle
      root.send(ScoreOnScroll.Message.Ticked({ deltaTime: 4000 }))
      root.send(ScoreOnScroll.Message.Ticked({ deltaTime: 4000 }))
      yield* settle
      expect(withClass(shows(), "play").attrs["aria-pressed"]).toBe("false")
    }).pipe(Effect.provide(Host)))
})
