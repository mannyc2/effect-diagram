import * as Example from "../src/Example.ts"

// The post's own commands, in its order: 1.1.5 in production, myfeature merged into develop with --no-ff, release-1.2
// cut from develop and merged into master (tagged 1.2) and back into develop, then hotfix-1.2.1 cut from master and
// merged the same way. Each commit id is the one git prints in the post; its merges print none. (The post's messages,
// "Bumped version number to 1.2" and the like, make the narrow form scroll: it does not wrap a label.) Lanes in the
// figure's order read from master: hotfixes, releases, develop, features.
export default Example.make({
  id: "git-gitflow",
  title: "git-flow: one feature, one release and one hotfix, as the post types them",
  types: ["gitgraph"],
  features: ["yaml"],
  level: 2,
  source: {
    from: "docs",
    cite:
      "Vincent Driessen, \"A successful Git branching model\" (2010): the commands under Feature branches, Release branches and Hotfix branches",
    url: "https://nvie.com/posts/a-successful-git-branching-model/",
    at: "2026-12-04"
  },
  story:
    "The model's five kinds of branch: a feature goes into develop, a release branch takes develop to master and comes back, and a hotfix leaves master and returns to both; master gets a tag at every merge.",
  format: "yaml",
  text: `title: A successful Git branching model
branches:
  - id: master
    order: 0
  - id: hotfix-1.2.1
    from: master
    order: 1
  - id: release-1.2
    from: develop
    order: 2
  - id: develop
    from: master
    order: 3
  - id: myfeature
    from: develop
    order: 4
commits:
  - branch: master
    tags: ["1.1.5"]
  - id: "ea1b82a"
    branch: develop
  - id: "05e9557"
    branch: myfeature
  - branch: develop
    merge: myfeature
  - id: "74d9424"
    branch: release-1.2
  - branch: master
    merge: release-1.2
    tags: ["1.2"]
  - branch: develop
    merge: release-1.2
  - id: "41e61bb"
    branch: hotfix-1.2.1
  - id: "abbe5d6"
    branch: hotfix-1.2.1
  - branch: master
    merge: hotfix-1.2.1
    tags: ["1.2.1"]
  - branch: develop
    merge: hotfix-1.2.1
`
})
