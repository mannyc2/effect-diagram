/**
 * Pictures: which addresses an image may load, and where its picture sits in its box. `Scene` makes the first public;
 * the writers draw by the second, so the SVG, the board and a PNG crop alike.
 */
import * as Number from "effect/Number"
import * as String from "effect/String"
import type { Box, Image } from "./sceneTypes.ts"

/** Whitespace, controls, quotes, angle brackets, backticks and backslashes: never in an address an image loads. */
// oxlint-disable-next-line no-control-regex
const UNSAFE = /[\s\u0000-\u001f\u007f-\u009f"'<>`\\]/
const RASTER = /^data:image\/(?:png|jpeg|webp|gif|avif);base64,[A-Za-z0-9+/]+={0,2}$/i
const NAMED = /^(?:https?:\/\/[^/]|asset:.)/i
const SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/

/**
 * An image's address if a writer may load it: http(s), a relative path (not `//`), an `asset:` id for an `Assets`
 * service, or base64 PNG, JPEG, WebP, GIF or AVIF data. Never SVG data (it can carry script), another scheme, a bare
 * fragment (`#…` names a part of the page, not a picture), or an address with whitespace, controls, quotes, angle
 * brackets or backslashes.
 */
export const safeImageHref = (href: string): string | undefined =>
  href === "" || String.startsWith(href, "#") || UNSAFE.test(href)
    ? undefined
    : RASTER.test(href) || NAMED.test(href) || !(SCHEME.test(href) || String.startsWith(href, "//"))
    ? href
    : undefined

/** Where an image's picture is drawn. */
export interface Placed {
  /** The picture's rectangle: the box, or, with the picture's own size known, exactly where the fit puts it. */
  readonly rect: Box
  /** How the picture keeps its shape in `rect` (SVG's `preserveAspectRatio`): `none` when `rect` is exact. */
  readonly aspect: string
  /** The box the picture is cut to, with the image's round corners: none when it stays inside its box uncut. */
  readonly clip: { readonly box: Box; readonly radius: number } | undefined
}

const share = (
  t: number | undefined
) => (t === undefined || !globalThis.Number.isFinite(t) ? 0.5 : Number.clamp(t, { minimum: 0, maximum: 1 }))
const third = (t: number) => (t < 1 / 3 ? "Min" : t > 2 / 3 ? "Max" : "Mid")

/**
 * Where an image's picture sits in its box, as CSS's `object-fit` and `object-position` put it: the picture's point at
 * the focus meets the box's point at the same shares. Without the picture's own size, the focus goes to the nearest
 * third, and a `cover` crops itself.
 */
export const placeImage = (m: Image): Placed => {
  const box = { x: m.x, y: m.y, width: Math.max(0, m.width), height: Math.max(0, m.height) }
  const radius = Math.max(0, Math.min(m.radius ?? 0, box.width / 2, box.height / 2))
  const fit = m.fit ?? "cover"
  const n = m.natural
  const u = share(m.focus?.[0])
  const v = share(m.focus?.[1])
  if (
    fit === "fill" || n === undefined || !(n.width > 0 && n.height > 0 && n.width < Infinity && n.height < Infinity)
  ) {
    const aspect = fit === "fill" ? "none" : `x${third(u)}Y${third(v)} ${fit === "cover" ? "slice" : "meet"}`
    return { rect: box, aspect, clip: radius > 0 ? { box, radius } : undefined }
  }
  const s = (fit === "cover" ? Math.max : Math.min)(box.width / n.width, box.height / n.height)
  const width = n.width * s
  const height = n.height * s
  const rect = { x: box.x + (box.width - width) * u, y: box.y + (box.height - height) * v, width, height }
  const spills = width > box.width + 0.005 || height > box.height + 0.005
  return { rect, aspect: "none", clip: radius > 0 || spills ? { box, radius } : undefined }
}
