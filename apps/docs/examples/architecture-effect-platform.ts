import * as Example from "../src/Example.ts"

// The services in the output types of the two layers, as @effect/platform-bun 4.2.0 (the release bun.lock pins)
// declares them: BunHttpServer.layer is layerServer's HttpServer merged with layerHttpServices (HttpPlatform,
// Etag.Generator and BunServices.layer), drawn here without that middle merge; BunServices is the union of five.
export default Example.make({
  id: "architecture-effect-platform",
  title: "Effect's platform services, and the Bun layers that provide them",
  types: ["architecture"],
  features: ["mermaid"],
  level: 2,
  source: {
    from: "data",
    cite:
      "@effect/platform-bun 4.2.0: src/BunHttpServer.ts (layer, layerServer, layerHttpServices) and src/BunServices.ts (BunServices, layer)",
    url: "https://www.npmjs.com/package/@effect/platform-bun/v/4.2.0",
    at: "2026-12-03",
    licence: "MIT"
  },
  story:
    "BunHttpServer.layer provides an HttpServer, the HttpPlatform and an Etag.Generator, and with them everything BunServices.layer provides: FileSystem, Path, ChildProcessSpawner, Stdio and Terminal.",
  format: "mermaid",
  text: `architecture-beta
  group http[BunHttpServer.layer]
  service httpServer(internet)[HttpServer] in http
  service platform(server)[HttpPlatform] in http
  service etag(disk)[Etag.Generator] in http
  group bunServices[BunServices.layer] in http
  service fileSystem(disk)[FileSystem] in bunServices
  service path(disk)[Path] in bunServices
  service spawner(server)[ChildProcessSpawner] in bunServices
  service stdio(server)[Stdio] in bunServices
  service terminal(server)[Terminal] in bunServices`
})
