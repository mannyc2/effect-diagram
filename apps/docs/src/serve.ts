/**
 * A preview of apps/docs/dist as a static host serves it: `/e/<id>` answers with `e/<id>.html`, `/` with
 * `index.html`, every other path with its file. No build, no reload: run `bun run docs:build` first.
 *
 *   bun apps/docs/src/serve.ts [port]
 */
import { existsSync, statSync } from "node:fs"
import { join, normalize, resolve, sep } from "node:path"

const dist = resolve(import.meta.dir, "../dist")
const prefix = dist.endsWith(sep) ? dist : `${dist}${sep}`
const port = Number(process.argv[2] ?? 4321)

const fileFor = (pathname: string): string | undefined => {
  let decoded: string
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return undefined
  }
  const clean = normalize(decoded).replace(/^(\.\.[/\\])+/, "")
  for (const candidate of [clean, `${clean}.html`, join(clean, "index.html")]) {
    const full = resolve(dist, `.${sep}${candidate}`)
    if ((full === dist || full.startsWith(prefix)) && existsSync(full) && statSync(full).isFile()) return full
  }
  return undefined
}

const server = Bun.serve({
  port,
  fetch: (request) => {
    const file = fileFor(new URL(request.url).pathname)
    if (file === undefined) return new Response("Not found", { status: 404 })
    const type = file.endsWith(".md") || file.endsWith(".txt") || file.endsWith(".mmd")
      ? "text/plain; charset=utf-8"
      : undefined
    return new Response(Bun.file(file), type === undefined ? {} : { headers: { "content-type": type } })
  }
})
console.log(`docs preview: http://localhost:${server.port}`)
