# pebble-integrations

Integrations for Pebble devices. Each top-level folder is a self-contained project with its own
README, tests and deploy, and they share one pnpm workspace.

| Project | What it does |
| --- | --- |
| [`index-relay`](index-relay/) | Webhook for the Index 01 ring. Routes recordings by how you start the sentence: "Ask Claude …" starts a Claude Code session; "Ask Gemini …" emails you Gemini's answer. New phrases and destinations are added here. |

```sh
pnpm install        # whole workspace
pnpm test           # every project
```

AWS-hosted projects deploy with CDK into the account and region from your AWS CLI config, and keep
secrets in SSM Parameter Store under `/<project>/…`, never in this repo.
