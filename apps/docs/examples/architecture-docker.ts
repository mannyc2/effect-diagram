import * as Example from "../src/Example.ts"

// The catalog's source, Docker's "Docker overview" (docs.docker.com/get-started/docker-overview/), now redirects to a
// guide with no architecture section; the nearest current pages are Docker Engine's (the client, the APIs, the daemon
// and the objects it manages) and that guide's registry section (where images are pulled from and pushed to).
export default Example.make({
  id: "architecture-docker",
  title: "Docker's client, daemon and registry",
  types: ["architecture"],
  features: ["mermaid"],
  level: 1,
  source: {
    from: "docs",
    cite:
      "Docker Engine (docs.docker.com/engine/): the client-server application; What is a container? (docs.docker.com/learn/content/what-is-a-container/): registries",
    url: "https://docs.docker.com/engine/",
    at: "2026-12-03"
  },
  story:
    "The docker CLI talks to the dockerd daemon over the Engine API; the daemon creates and manages images and containers, and pulls images from a registry such as Docker Hub and pushes them there.",
  format: "mermaid",
  text: `architecture-beta
  group host(server)[Docker host]
  service cli(internet)[docker CLI]
  service daemon(server)[dockerd] in host
  service images(disk)[images] in host
  service containers(server)[containers] in host
  service registry(cloud)[Docker Hub]
  cli:R -[Engine API]-> L:daemon
  daemon:R <-[pull, push]-> L:registry
  daemon:B -[creates, manages]-> T:images
  daemon:B -[creates, manages]-> T:containers`
})
