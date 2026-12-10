/**
 * Pictures for the writers that carry them. `Assets` turns an image's address (`Scene.Image`'s `href`) into its bytes
 * and media type, and reads a picture's own size from its header (`probe`): `layerFiles` reads under one folder
 * through `FileSystem` and `Path` (an `asset:` id names a file there), and `layerMemory` serves a map of addresses.
 * Each layer reads an address once and keeps what it read, so the frames of a video load a picture once. Raster data
 * URLs decode in place, with or without a service.
 *
 * Writers read the service where the program has one (`Effect.serviceOption`) and need it nowhere else:
 * `Svg.writeSelfContained` inlines pictures as data URLs, and `Png` hands the rasterizer their bytes beside the SVG,
 * never inside it. A picture nothing resolves is drawn as a dashed placeholder, and a warning says which and why.
 *
 * @stability unstable
 * @since 1.0.0
 */
export { layerFiles } from "./internal/render/assetFiles.ts"
export {
  AssetError,
  Assets,
  findAll,
  layerMemory,
  mimeOf,
  pictures,
  resolveAll,
  sizeOf
} from "./internal/render/assets.ts"
export type { Found, Mime, Resolved, Size } from "./internal/render/assets.ts"
