/**
 * A link from the examples page names its example rather than carrying its text: `/play?example=<id>`, with the
 * text's format, and its type when the format does not name one. The build writes each example's text beside its
 * drawing (`/e/<id>.mmd`, or `.yaml`, `.json`, `.txt`); this fetches it and puts it in the address as `text`, as a
 * link with the whole text would have, before the playground's loader looks at the address. An id the site does
 * not have, or a fetch that fails, leaves the address as it was, and the playground starts on its first text.
 */

/** The file an example's text is written to, by its format: views.ts `extension`. */
const extension: Readonly<Record<string, string>> = { mermaid: "mmd", yaml: "yaml", json: "json", lines: "txt" }

export const fromExample = (): Promise<void> => {
  // pattern-exception: PAT-06 — it runs before the playground's Effect loads, so the first load carries none of it; a query string never makes URLSearchParams throw
  // oxlint-disable-next-line effect-diagram/no-throwing-url-globals
  const asked = new URLSearchParams(location.search)
  const id = asked.get("example") ?? ""
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) return Promise.resolve()
  const ext = extension[asked.get("format") ?? "mermaid"] ?? "mmd"
  // @effect-diagnostics-next-line globalFetch:off -- it runs before the playground's Effect loads
  return fetch(`/e/${id}.${ext}`)
    .then((response) => (response.ok ? response.text() : undefined))
    .then((file) => {
      if (file === undefined) return
      // The playground's own links write the text with encodeURIComponent (views.ts `playHref`): so does this.
      // pattern-exception: PAT-04 — the address, before the playground loads (bench: play.js's first load 7078 B minified, 34054 B with Effect's)
      /* oxlint-disable effecttsgo/prefer-effect-array, effecttsgo/prefer-effect-string */
      const rest = [...asked].filter(([k]) => k !== "example" && k !== "text")
      const query = [
        ...rest.map(([k, v]) => `${k}=${encodeURIComponent(v)}`),
        `text=${encodeURIComponent(file.replace(/\n$/, ""))}`
      ]
      history.replaceState(history.state, "", `${location.pathname}?${query.join("&")}${location.hash}`)
      /* oxlint-enable effecttsgo/prefer-effect-array, effecttsgo/prefer-effect-string */
    })
    .catch(() => undefined)
}
