import * as Example from "../src/Example.ts"

export default Example.make({
  id: "architecture-service-worker",
  title: "A service worker between page and network",
  types: ["architecture"],
  features: ["mermaid"],
  level: 2,
  source: {
    from: "spec",
    cite:
      "Service Workers Nightly (W3C Candidate Recommendation Draft, 23 November 2026): §1 Motivations, §4.6.7 event.respondWith(r), §5.5 CacheStorage, Handle Fetch",
    url: "https://www.w3.org/TR/service-workers/",
    at: "2026-12-03",
    licence: "W3C permissive document license"
  },
  story:
    "A page's fetch reaches the service worker that controls it as a fetch event. The worker answers from Cache Storage or with a fetch of its own; a fetch event it leaves without respondWith goes on to the network, as if no worker were there.",
  format: "mermaid",
  text: `architecture-beta
  group browser(server)[Browser]
  service page(internet)[page] in browser
  service worker(server)[service worker] in browser
  service cache(disk)[Cache Storage] in browser
  service network(cloud)[network]
  page:R -[fetch event]-> L:worker
  worker:B -[caches.match]-> T:cache
  worker:R -[fetch, or no respondWith]-> L:network`
})
