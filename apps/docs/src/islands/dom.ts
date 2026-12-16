/**
 * What the islands' plain DOM scripts share (islands/load.ts, islands/roomWidth.ts, islands/Room.ts and the morph
 * itself): a static file the build wrote, read as JSON; whether the reader asks for less motion; and a module bundled
 * apart (the room's morph) loaded with the file it plays. Plain DOM, so a page's first load carries no Effect for them.
 */
/** A static file the build wrote, as JSON: a status other than 2xx rejects, with the status. */
export const fetchJson = (file: string): Promise<unknown> =>
  // @effect-diagnostics-next-line globalFetch:off -- runs before Effect loads: a first load carries none of it
  fetch(file).then((r): Promise<unknown> => {
    if (!r.ok) throw new Error(`${r.status}`)
    return r.json()
  })

/** Whether the reader's system asks for less motion. */
export const reducedMotion = (): boolean => globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true

/**
 * A module bundled apart, from the URL of its bundle (made at run time, so the bundler leaves the import alone), and
 * a JSON file, once both are in: the room's morph (`M`, islands/RoomMorph.ts) and the page's forms.
 */
export const importWithJson = <M>(url: string, file: string): Promise<readonly [M, unknown]> => {
  const module: Promise<M> = import(url)
  return Promise.all([module, fetchJson(file)])
}
