import * as Example from "../src/Example.ts"

// The page's words for each component; its figure joins every component to kube-apiserver, said here as "Talks to"
// where the page gives no verb. Three to a row puts each line between neighbours at 1440 px.
export default Example.make({
  id: "c4-kubernetes",
  title: "A Kubernetes cluster: the control plane and every node",
  types: ["c4"],
  features: ["mermaid", "look"],
  level: 2,
  source: {
    from: "docs",
    cite: "Kubernetes documentation, Kubernetes Components (Core Components: control plane and node components)",
    url: "https://kubernetes.io/docs/concepts/overview/components/",
    at: "2026-12-03",
    licence: "CC BY 4.0"
  },
  story:
    "The control plane's five components and the three on every node, as the Kubernetes docs list them, around kube-apiserver. A look rule in the front matter dashes the two the page calls optional.",
  format: "mermaid",
  text: `---
look:
  rules:
    - when: { ids: [ccm, proxy] }
      set: { dash: [5, 4] }
---
C4Container
  title A Kubernetes cluster's components
  UpdateLayoutConfig($c4ShapeInRow="3", $c4BoundaryInRow="1")
  System_Ext(cloud, "Cloud provider API")
  System_Boundary(plane, "Control plane: manages the cluster's state") {
    Container(ccm, "cloud-controller-manager", "optional", "Integrates with the cloud provider")
    Container(scheduler, "kube-scheduler", "", "Assigns each Pod not yet bound to a suitable node")
    Container(cm, "kube-controller-manager", "", "Runs controllers to implement the API's behavior")
    ContainerDb(etcd, "etcd", "", "Consistent, highly available key value store for all API server data")
    Container(api, "kube-apiserver", "", "Exposes the Kubernetes HTTP API")
  }
  System_Boundary(node, "Every node: keeps Pods running") {
    Container(runtime, "Container runtime", "", "Runs containers")
    Container(kubelet, "kubelet", "", "Ensures that Pods are running, with their containers")
    Container(proxy, "kube-proxy", "optional", "Maintains network rules that implement Services")
  }
  Rel(ccm, cloud, "Integrates with")
  Rel(api, etcd, "Keeps all API data in")
  Rel(scheduler, api, "Binds Pods through")
  Rel(cm, api, "Implements the API through")
  Rel(kubelet, api, "Talks to")
  Rel(proxy, api, "Talks to")
  Rel(kubelet, runtime, "Runs containers with")`
})
