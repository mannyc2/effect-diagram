/**
 * `EcosystemLaws`: what the opt-in integrations promise, each checked with no network, no model provider and no
 * platform:
 *
 * - `assetsHttpSecurityLaw`: `Assets.layerHttp` refuses a host `allow` refuses, a redirect from an allowed host to a
 *   loopback or link-local address, a name that resolves to a private address, SVG labelled as a PNG, a body that
 *   streams past `maxBytes` (whatever `Content-Length` says), and a PNG whose header claims a decoder bomb; and twenty
 *   lookups of one picture at once and five after fetch it once.
 *
 * @stability experimental
 */
import * as Assets from "@effect-diagram/render/Assets"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Encoding from "effect/encoding/Base64"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Layer from "effect/Layer"
import * as Result from "effect/Result"
import type { LawResult } from "./law.ts"

/** A law's verdict: holds, or the first thing that broke it. */
const verdict = (law: string, broke: string | undefined, counterexample?: unknown): LawResult =>
  broke === undefined
    ? { law, ok: true }
    : { law, ok: false, message: broke, ...(counterexample !== undefined && { counterexample }) }

/** A law that could not run: its failure is the law's. */
const guarded = <E, R>(law: string, run: Effect.Effect<LawResult, E, R>): Effect.Effect<LawResult, never, R> =>
  Effect.catchCause(run, (cause) => Effect.succeed(verdict(law, `it failed: ${Cause.pretty(cause)}`)))

// A web of its own --------------------------------------------------------------------------------------------------

/** A 1×1 PNG. */
const DOT = /*#__PURE__*/ Result.getOrThrow(
  /*#__PURE__*/ Encoding.decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="
  )
)

/** A PNG header that claims 30,000 × 30,000 pixels: what a decoder bomb looks like before it is decoded. */
const BOMB = /*#__PURE__*/ (() => {
  const bytes = new Uint8Array(64)
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  const view = new DataView(bytes.buffer)
  view.setUint32(16, 30_000)
  view.setUint32(20, 30_000)
  return bytes
})()

const SVG = /*#__PURE__*/ new TextEncoder().encode("<svg xmlns=\"http://www.w3.org/2000/svg\"><script/></svg>")

/** A body that streams `chunks` chunks of 1 KB and says nothing of its length. */
const streamed = (chunks: number): ReadableStream<Uint8Array> => {
  let sent = 0
  return new ReadableStream({
    pull: (controller) => {
      if (sent++ < chunks) controller.enqueue(new Uint8Array(1024))
      else controller.close()
    }
  })
}

/** What each address answers, and how many times each was asked. */
interface Web {
  readonly hits: Record<string, number>
  readonly layer: Layer.Layer<HttpClient.HttpClient>
}

const web = (): Web => {
  const hits: Record<string, number> = {}
  const answer = (url: URL): Response => {
    const png = { "content-type": "image/png" }
    switch (url.href) {
      case "https://cdn.test/dot.png":
        return new Response(DOT, { status: 200, headers: png })
      case "https://cdn.test/to-loopback.png":
        return new Response(null, { status: 302, headers: { location: "http://127.0.0.1/admin.png" } })
      case "https://cdn.test/to-metadata.png":
        return new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data" } })
      case "https://cdn.test/to-elsewhere.png":
        return new Response(null, { status: 307, headers: { location: "https://elsewhere.test/dot.png" } })
      case "https://cdn.test/labelled.png":
        return new Response(SVG, { status: 200, headers: png })
      case "https://cdn.test/huge.png":
        return new Response(streamed(64), { status: 200, headers: png })
      case "https://cdn.test/lying.png":
        return new Response(streamed(64), { status: 200, headers: { ...png, "content-length": "10" } })
      case "https://cdn.test/bomb.png":
        return new Response(BOMB, { status: 200, headers: png })
      default:
        return new Response(DOT, { status: 200, headers: png })
    }
  }
  return {
    hits,
    layer: Layer.succeed(
      HttpClient.HttpClient,
      HttpClient.make((request, url) =>
        Effect.sync(() => {
          hits[url.href] = (hits[url.href] ?? 0) + 1
          return HttpClientResponse.fromWeb(request, answer(url))
        })
      )
    )
  }
}

/** The names the law's resolver knows: `cdn.test` is public, `intranet.test` is not. */
const resolveHost = (hostname: string) =>
  Effect.succeed(hostname === "intranet.test" ? ["10.0.0.5"] : hostname === "rebind.test" ? ["93.184.216.34", "127.0.0.1"] : ["93.184.216.34"])

/**
 * `Assets.layerHttp` over a web of its own: each address that must be refused is, with an `AssetError`, and never
 * reaches a writer; the redirect targets that must not be asked never are; and twenty lookups of one picture at once,
 * then five more, fetch it once.
 */
export const assetsHttpSecurityLaw: Effect.Effect<LawResult> = /*#__PURE__*/ guarded(
  "assetsHttpSecurityLaw",
  /*#__PURE__*/ Effect.gen(function*() {
    const { hits, layer } = web()
    const refused: ReadonlyArray<readonly [string, string]> = [
      ["https://blocked.test/dot.png", "a host allow refuses"],
      ["https://cdn.test/to-loopback.png", "a redirect to 127.0.0.1"],
      ["https://cdn.test/to-metadata.png", "a redirect to 169.254.169.254"],
      ["https://cdn.test/to-elsewhere.png", "a redirect to a host allow refuses"],
      ["http://[::ffff:127.0.0.1]/dot.png", "an IPv6 address that carries 127.0.0.1"],
      ["http://localhost:8080/dot.png", "localhost"],
      ["https://intranet.test/dot.png", "a name that resolves to 10.0.0.5"],
      ["https://rebind.test/dot.png", "a name that resolves to a public address and 127.0.0.1"],
      ["https://cdn.test/labelled.png", "SVG labelled image/png"],
      ["https://cdn.test/huge.png", "64 KB streamed past a 16 KB cap"],
      ["https://cdn.test/lying.png", "64 KB streamed with Content-Length: 10"],
      ["https://cdn.test/bomb.png", "a 30,000 × 30,000 PNG header"]
    ]
    const options: Assets.HttpAssetsOptions = {
      allow: (url) => url.hostname !== "blocked.test" && url.hostname !== "elsewhere.test",
      maxBytes: 16 * 1024,
      resolveHost
    }
    const run = Effect.gen(function*() {
      const assets = yield* Assets.Assets
      const through = yield* Effect.forEach(
        refused,
        ([href, what]) => Effect.map(Effect.result(assets.resolve(href)), (r) => [what, r] as const)
      )
      const passed = Array.filter(through, ([, r]) => Result.isSuccess(r) || r.failure._tag !== "AssetError")
      yield* Effect.forEach(Array.range(1, 20), () => assets.resolve("https://cdn.test/dot.png"), { concurrency: 20 })
      for (let i = 0; i < 5; i++) yield* assets.resolve("https://cdn.test/dot.png")
      return Array.map(passed, ([what]) => what)
    })
    // @effect-diagnostics-next-line strictEffectProvide:off -- the web is the law's own
    const passed = yield* Effect.provide(run, Assets.layerHttp(options).pipe(Layer.provide(layer)))
    const never = new Set(["127.0.0.1", "169.254.169.254", "elsewhere.test", "blocked.test", "intranet.test", "localhost"])
    const asked = Array.filter(Object.keys(hits), (href) => never.has(new URL(href).hostname))
    const fetched = hits["https://cdn.test/dot.png"] ?? 0
    const broke = passed.length > 0
      ? `layerHttp let through ${Array.join(passed, ", ")}`
      : asked.length > 0
      ? `layerHttp asked ${Array.join(asked, ", ")}`
      : fetched !== 1
      ? `twenty-five lookups of one picture fetched it ${fetched} times`
      : undefined
    return verdict("assetsHttpSecurityLaw", broke, { passed, asked, fetched })
  })
)
