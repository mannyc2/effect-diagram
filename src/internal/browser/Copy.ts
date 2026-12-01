/**
 * A board copied as an image, with the page's own cards in it, by HTML-in-Canvas, which Chrome 157 ships and no
 * other engine has yet: whichever framework drew the board, it's the element of the board's id. The element is
 * cloned into a canvas beside it, so the page's styles reach the copy as they reach the board, and drawn there once
 * the canvas paints; the canvas is see-through and takes no pointer, and goes once the PNG is made. A browser without
 * it, or a page with no element of the id, gives a reason in words. A still with no browser is `Svg.render`'s, which
 * draws a card's words from the font tables.
 *
 * @since 0.1.0
 */
import { Effect, Result, Schema } from "effect"
import { messageOf } from "../Thrown.ts"

/**
 * A copy that couldn't be made, and why, as its message, with what the canvas threw as its cause where it threw.
 *
 * @stability unstable
 * @category errors
 * @since 0.1.0
 */
export class CopyFailed extends Schema.TaggedError<CopyFailed>()("CopyFailed", { message: Schema.String, cause: Schema.optional(Schema.Defect()) }) {}

/**
 * The most pixels a side of a copy has: a board drawn larger is copied at a smaller scale.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const MOST = 8192

/**
 * The canvas for a box of the page at a scale: its pixels, the scale held so neither side passes `MOST`.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const pixels = (width: number, height: number, scale: number): Readonly<{ width: number; height: number; scale: number }> => {
  const held = Math.min(scale, MOST / Math.max(width, height, 1))
  return { width: Math.max(1, Math.round(width * held)), height: Math.max(1, Math.round(height * held)), scale: held }
}

type Painting = HTMLCanvasElement & { requestPaint: () => void; onpaint: (() => void) | null }

type Drawing = CanvasRenderingContext2D & { drawElementImage: (element: Element, x: number, y: number) => unknown }

const isPainting = (canvas: HTMLCanvasElement): canvas is Painting => "requestPaint" in canvas

const isDrawing = (context: CanvasRenderingContext2D | null): context is Drawing => context !== null && "drawElementImage" in context

/**
 * Whether the browser draws HTML into a canvas: a canvas's requestPaint and its 2D context's drawElementImage.
 *
 * @stability unstable
 * @category predicates
 * @since 0.1.0
 */
export const isSupported = (): boolean =>
  typeof HTMLCanvasElement === "function" && "requestPaint" in HTMLCanvasElement.prototype &&
  typeof CanvasRenderingContext2D === "function" && "drawElementImage" in CanvasRenderingContext2D.prototype

/** How long a copy waits for the canvas to paint, in milliseconds: a page that is hidden paints nothing. */
const PATIENCE = 5000

type Copied = Readonly<{ blob: Blob; width: number; height: number }>

/** An element drawn as a PNG at a scale: cloned into a canvas beside it, drawn once the canvas paints. */
const drawn = (element: HTMLElement, scale: number): Effect.Effect<Copied, CopyFailed> =>
  Effect.callback<Copied, CopyFailed>((resume) => {
    const box = element.getBoundingClientRect()
    const size = pixels(box.width, box.height, scale)
    const canvas = document.createElement("canvas")
    const copy = element.cloneNode(true)
    const failed = (message: string, cause?: unknown): void => {
      canvas.remove()
      resume(Effect.fail(CopyFailed.make({ message, cause })))
    }
    if (!isPainting(canvas) || !(copy instanceof HTMLElement)) return failed("This browser can't draw HTML into a canvas: Chrome 157 can")
    // Chrome 157 asks for content=drawable on the canvas, and drawable on what it draws.
    canvas.setAttribute("content", "drawable")
    canvas.setAttribute("aria-hidden", "true")
    canvas.inert = true
    canvas.width = size.width
    canvas.height = size.height
    canvas.style.cssText = `position:fixed;left:0;top:0;width:${box.width}px;height:${box.height}px;opacity:0;pointer-events:none`
    copy.removeAttribute("id")
    copy.setAttribute("drawable", "")
    copy.style.width = `${box.width}px`
    copy.style.height = `${box.height}px`
    copy.style.margin = "0"
    canvas.append(copy)
    canvas.onpaint = () => {
      canvas.onpaint = null
      const context = canvas.getContext("2d")
      if (!isDrawing(context)) return failed("The canvas gave no 2D context that draws HTML")
      const drew = Result.try(() => context.drawElementImage(copy, 0, 0))
      if (Result.isFailure(drew)) return failed(messageOf(drew.failure), drew.failure)
      canvas.toBlob((blob) => {
        canvas.remove()
        if (blob === null) return failed("The canvas gave no PNG")
        resume(Effect.succeed({ blob, width: size.width, height: size.height }))
      }, "image/png")
    }
    // Beside the board, under the same ancestors, so a page's styles for where the board sits reach the copy.
    element.after(canvas)
    // A transformed ancestor holds a fixed canvas where it is, and a canvas off the screen draws nothing.
    const placed = canvas.getBoundingClientRect()
    if (placed.right <= 0 || placed.bottom <= 0 || placed.left >= innerWidth || placed.top >= innerHeight) {
      return failed("The canvas fell off the screen, as under an ancestor with a transform, where it draws nothing")
    }
    canvas.requestPaint()
    return Effect.sync(() => canvas.remove())
  }).pipe(
    Effect.timeoutOrElse({ duration: PATIENCE, orElse: () => Effect.fail(CopyFailed.make({ message: "The canvas never painted, as on a page that is hidden" })) })
  )

/**
 * The element of the id as a PNG, at the scale given or the screen's.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const image = (id: string, scale?: number): Effect.Effect<Copied, CopyFailed> =>
  Effect.suspend(() => {
    if (!isSupported()) return Effect.fail(CopyFailed.make({ message: "This browser can't draw HTML into a canvas: Chrome 157 can" }))
    const element = document.getElementById(id)
    if (element === null) return Effect.fail(CopyFailed.make({ message: `No element has the id "${id}"` }))
    return drawn(element, scale ?? globalThis.devicePixelRatio)
  })
