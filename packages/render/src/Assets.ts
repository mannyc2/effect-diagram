/**
 * Pictures for the writers that carry them. `Assets` turns an image's address (`Scene.Image`'s `href`) into its bytes
 * and media type, and reads a picture's own size from its header (`probe`): `layerFiles` reads under one folder
 * through `FileSystem` and `Path` (an `asset:` id names a file there), `layerMemory` serves a map of addresses, and
 * `layerHttp` fetches web addresses over the program's `HttpClient`, each checked before a writer sees it (the
 * caller's `allow` on every redirect, public addresses only, handed to the client in `PinnedHost` for it to connect
 * to, the bytes' own signature with SVG refused, size as it streams, pixels from the header).
 * Each layer reads an address once and keeps what it read, so the frames of a video load a picture once: a lookup is a
 * `ResolveImage` request to the layer's `RequestResolver`, kept in a cache (`RequestResolver.asCache`), so lookups
 * asked at once are one read and a later one is none; a failed read is tried again. Different addresses asked at once
 * are read in batches, at most eight at a time, and a picture's size is kept once read, as its bytes are. Raster data
 * URLs decode in place, with or without a service. Under a sink that takes `CACHE` (`Observe.Current`), each lookup is
 * told as cache operations (hit, miss, store, evict) of `render/assets`, a size's of `render/probes`, each keyed by
 * its address with no query or credentials.
 *
 * Writers read the service where the program has one (`Effect.serviceOption`) and need it nowhere else:
 * `Svg.writeSelfContained` inlines pictures as data URLs, and `Png` hands the rasterizer their bytes beside the SVG,
 * never inside it. A picture nothing resolves is drawn as a dashed placeholder, and a warning says which and why.
 *
 * @stability unstable
 * @since 1.0.0
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Option from "effect/Option"
import { mimeOf as mimeOfBytes, sizeOf as sizeOfBytes } from "./internal/render/imageHeader.ts"
import type { Mime } from "./internal/render/imageHeader.ts"

export { isPublicAddress } from "./internal/render/assetAddress.ts"
export { layerFiles } from "./internal/render/assetFiles.ts"
export { layerHttp, PinnedHost } from "./internal/render/assetHttp.ts"
export type { HttpAssetsOptions, Pinned, WebAddress } from "./internal/render/assetHttp.ts"
export {
  AssetError,
  Assets,
  findAll,
  layerMemory,
  pictures,
  resolveAll,
  ResolveImage
} from "./internal/render/assets.ts"
export type { Found, Resolved } from "./internal/render/assets.ts"
export type { Mime } from "./internal/render/imageHeader.ts"

/**
 * A picture's kind from its signature (PNG, JPEG, WebP, GIF, AVIF); none for anything else, SVG included.
 * @stability unstable
 */
export const mimeOf = (bytes: Uint8Array): Option.Option<Mime> => Option.fromUndefinedOr(mimeOfBytes(bytes))

/**
 * A picture's own size in pixels, from its header; none when the header does not read.
 * @stability unstable
 */
export const sizeOf = (bytes: Uint8Array): Option.Option<Scene.Size> => Option.fromUndefinedOr(sizeOfBytes(bytes))
