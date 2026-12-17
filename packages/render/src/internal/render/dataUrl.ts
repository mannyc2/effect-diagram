/**
 * Base64 data URLs as the writers make and read them, one shape everywhere (`data:<kind>;base64,<data>`): a picture
 * inlined in a self-contained SVG or read in place, a noise tile, a face handed to resvg. Plain.
 */
import * as Base64 from "effect/encoding/Base64"
import * as Result from "effect/Result"
import * as String from "effect/String"

const BASE64 = /^data:([^;,]+);base64,/i

/** Bytes as a base64 data URL of `kind` (`image/png`). */
export const toDataUrl = (kind: string, bytes: Uint8Array): string => `data:${kind};base64,${Base64.encode(bytes)}`

/** A base64 data URL's kind as written (`image/png`) and its encoded data; none for any other address. */
export const parseDataUrl = (href: string): { readonly kind: string; readonly data: string } | undefined => {
  const m = BASE64.exec(href)
  return m === null ? undefined : { kind: m[1] ?? "", data: String.slice(href, m[0].length) }
}

/** Base64 data decoded; none when it does not decode. */
export const decoded = (data: string): Uint8Array | undefined => {
  const r = Base64.decode(data)
  return Result.isSuccess(r) ? r.success : undefined
}

/** The kinds of face resvg reads: TrueType and OpenType (it reads no WOFF). */
const RESVG_FACES: ReadonlySet<string> = /*#__PURE__*/ new Set(["font/ttf", "font/otf", "font/sfnt"])

/** A face's bytes when its address is TrueType or OpenType data, which resvg reads; none for any other. */
export const resvgFace = (src: string): Uint8Array | undefined => {
  const d = parseDataUrl(src)
  return d === undefined || !RESVG_FACES.has(String.toLowerCase(d.kind)) ? undefined : decoded(d.data)
}
