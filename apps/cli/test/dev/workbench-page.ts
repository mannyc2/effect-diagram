/**
 * The workbench's page in a test, run for real: the page `Page.render` makes, loaded in a happy-dom `Window` with its
 * scripts off, and the `SCRIPT` string evaluated in it over stand-ins for `fetch`, `EventSource` and
 * `requestAnimationFrame` that the test answers by hand. Nothing reaches the network.
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { type Element, Window } from "happy-dom"
import * as Page from "../../src/dev/workbench/page.ts"
import type * as Report from "../../src/dev/workbench/report.ts"
import { SCRIPT } from "../../src/dev/workbench/script.ts"

interface Asked {
  readonly url: string
  readonly answer: (status: number, body: string) => void
  readonly fail: (error: Error) => void
}

interface Source {
  readonly url: string
  readonly emit: (type: string, data: string) => void
}

export interface Opened {
  readonly window: Window
  readonly byId: (id: string) => Element
  readonly asked: Array<Asked>
  readonly sources: Array<Source>
  /** The callbacks the page asked `requestAnimationFrame` for and has not been given a frame yet. */
  readonly drawing: Array<() => void>
  /** The next frame: every callback asked for run. */
  readonly frame: () => void
}

/** A promise's callbacks run, and theirs: the queue drained before the next macrotask. */
export const settle = Effect.promise(() => new Promise<void>((resolve) => setImmediate(resolve)))

/**
 * The page of `report` in a fresh window, its script run over the stand-ins; `liveAt` is the body's `data-live-at`
 * (removed when undefined). The scope closes the window.
 */
export const open = (report: Report.Report, liveAt?: string) =>
  Effect.gen(function*() {
    const html = yield* Page.render(report)
    const window = yield* Effect.acquireRelease(
      Effect.sync(() => new Window({ url: "http://localhost:4000/" })),
      (w) => Effect.promise(() => w.happyDOM.close())
    )
    window.document.write(html)
    if (liveAt === undefined) window.document.body.removeAttribute("data-live-at")
    else window.document.body.setAttribute("data-live-at", liveAt)
    const asked: Array<Asked> = []
    const sources: Array<Source> = []
    const drawing: Array<() => void> = []
    Object.assign(window, {
      fetch: (url: string) =>
        new Promise((resolve, reject) =>
          asked.push({
            url: `${url}`,
            answer: (status, body) =>
              resolve({
                ok: status >= 200 && status < 300,
                status,
                text: () => Promise.resolve(body),
                json: () => Promise.resolve().then(() => JSON.parse(body))
              }),
            fail: reject
          })
        ),
      EventSource: class {
        readonly listeners = new Map<string, Array<(event: { readonly data: string }) => void>>()
        readonly url: string
        constructor(url: string) {
          this.url = url
          sources.push({
            url,
            emit: (type, data) => Array.forEach(this.listeners.get(type) ?? [], (listener) => listener({ data }))
          })
        }
        addEventListener(type: string, listener: (event: { readonly data: string }) => void) {
          this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
        }
        close() {}
      },
      requestAnimationFrame: (callback: () => void) => drawing.push(callback)
    })
    window.eval(SCRIPT)
    const byId = (id: string): Element => {
      const found = window.document.getElementById(id)
      if (found === null) throw new Error(`the page has no #${id}`)
      return found
    }
    const frame = () => Array.forEach(drawing.splice(0), (callback) => callback())
    return { window, byId, asked, sources, drawing, frame } satisfies Opened
  })

export const click = (page: Opened, element: Element) => element.dispatchEvent(new page.window.Event("click"))
