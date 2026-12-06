/**
 * The playground with an example's text: the link names the example, and the playground fetches its text from the
 * file beside its drawing (islands/playExample.ts). A text not in Mermaid names its type as well. An example of a
 * type of its own has none, since the playground draws only the 33.
 */
import type { Key } from "./keys.ts"

export const playHref = (id: string, format: string, type: Key | "custom"): string | undefined =>
  type === "custom"
    ? undefined
    : `/play?format=${format}${format === "mermaid" ? "" : `&type=${type}`}&example=${id}`
