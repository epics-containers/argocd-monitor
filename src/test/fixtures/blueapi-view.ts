// scripts/views/blueapi.yaml as the chart serves it; keep the two in step.
export const BLUEAPI_VIEW = {
  "path": "/blueapi",
  "title": "blueapi",
  "target": {
    "kind": "StatefulSet",
    "workload": "(?<beamline>.*)-blueapi",
    "container": "blueapi"
  },
  "poll": {
    "interval": "5m"
  },
  "sources": [
    {
      "name": "repos",
      "type": "exec",
      "command": "for r in {mount:scratch}/*/; do {git-status}; done",
      "parser": "git-status",
      "rows": true
    }
  ],
  "columns": [
    {
      "title": "Beamline",
      "value": "{beamline}"
    },
    {
      "title": "Version",
      "from": "argocd",
      "field": "image.tag"
    },
    {
      "title": "Pod",
      "from": "argocd",
      "field": "status",
      "render": "badge"
    },
    {
      "title": "Restarts",
      "from": "argocd",
      "field": "restarts"
    },
    {
      "title": "Repo",
      "from": "repos",
      "field": "name"
    },
    {
      "title": "Branch",
      "from": "repos",
      "field": "branch"
    },
    {
      "title": "Commit",
      "from": "repos",
      "field": "commit",
      "render": "short-sha"
    },
    {
      "title": "Committed",
      "from": "repos",
      "field": "commitDate",
      "render": "date"
    },
    {
      "title": "State",
      "from": "repos",
      "field": "state",
      "render": "badge"
    },
    {
      "title": "Untracked",
      "from": "repos",
      "field": "untracked",
      "render": "count"
    },
    {
      "title": "Ahead/behind",
      "from": "repos",
      "field": "aheadBehind"
    }
  ]
};
