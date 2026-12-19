# index-relay

Routes recordings from a Pebble Index 01 ring to integrations, based on how you start the sentence.

| You say | What happens |
| --- | --- |
| "Ask Claude …" | A new Claude Code session starts with the rest of the sentence as your request. Open it in the Claude app (Code) on your phone or desktop. |
| "Ask Gemini …" | Gemini answers using Google Search, and the answer is emailed to you from `gemini@pebble.derekwilliams.us`. |

```
Index 01 ─BT─▶ Pebble app ─webhook─▶ Lambda function URL ─▶ Claude Code routine ─▶ new cloud session
               (transcribes)          (this repo: checks       "fire" API
                                       token, phrase, dupes)
```

The Index app allows one webhook per gesture, so this relay is the single entry point for every ring
integration. Hold & talk keeps going to the Index agent as usual; "Also send to webhook" sends a
copy here, and anything that doesn't start with a known phrase is acknowledged and dropped.

## Layout

- `src/routes.ts`: spoken phrases, and which target each one sends to.
- `src/targets/`: one module per destination. `claude.ts` fires a Claude Code routine; `gemini.ts`
  asks Gemini and formats the answer email.
- `src/relay.ts`: webhook parsing, auth, routing, retry and duplicate handling.
- `src/handler.ts`: Lambda entry point; gives each target its secrets from SSM (`src/aws.ts`).
- `infra/`: CDK stack (Lambda + function URL, DynamoDB table, log group, SES sending identity for
  `pebble.derekwilliams.us` with its DKIM records in Route 53).
- `routine/prompt.md`: the saved prompt for the Claude Code routine (kept here so it's versioned).
- `scripts/say.sh`: sends a fake ring recording to the deployed relay. `scripts/logs.sh` tails its logs.

## Setup (once)

### 1. Create the Claude Code routine

At [claude.ai/code/routines](https://claude.ai/code/routines), create a routine:

- **Name:** Ask Claude (ring)
- **Prompt:** paste `routine/prompt.md`. It has to mention the `routine-fire-payload` block; without
  that, Claude treats what you said as background rather than as the request.
- **Repository:** any repo you'd like Claude to be able to work in. A private scratch repo is fine for
  general questions.
- **Trigger:** add **API**. Note the routine id in the Fire URL (`…/routines/trig_…/fire`), then
  **Generate token** and copy it. It is shown once; generating a new one revokes the old.

### 2. Store the secrets in SSM

```sh
aws login

# The token the Pebble app will send (step 4 copies it to your phone).
aws ssm put-parameter --name /index-relay/webhook-token --type SecureString \
  --value "$(openssl rand -hex 24)"

# Routine id and token from step 1 (read silently, so they stay out of shell history).
read -r  "ROUTINE_ID?Routine id (trig_…): "
read -rs "ROUTINE_TOKEN?Routine token (sk-ant-oat01-…): "; echo
aws ssm put-parameter --name /index-relay/claude/routine-id --type String --value "$ROUTINE_ID"
aws ssm put-parameter --name /index-relay/claude/routine-token --type SecureString --value "$ROUTINE_TOKEN"
unset ROUTINE_ID ROUTINE_TOKEN
```

For Ask Gemini, create an API key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey)
in a Google Cloud project **with billing enabled**: Search grounding isn't available on the free
tier, and on the paid tier Google doesn't use your questions to improve its products. Then:

```sh
read -rs "GEMINI_KEY?Gemini API key: "; echo
aws ssm put-parameter --name /index-relay/gemini/api-key --type SecureString --value "$GEMINI_KEY"
unset GEMINI_KEY
read -r "EMAIL_TO?Send answers to: "
aws ssm put-parameter --name /index-relay/gemini/email-to --type String --value "$EMAIL_TO"
```

(`read "VAR?prompt"` is zsh syntax; in bash use `read -rp "prompt" VAR`.) To rotate a value later,
rerun the `put-parameter` with `--overwrite`. The relay picks up the change within 5 minutes; no
redeploy is needed.

### 3. Deploy

From this `index-relay/` folder (the repo root has no deploy script):

```sh
pnpm install
pnpm test
pnpm run deploy        # `pnpm deploy` is a different, built-in pnpm command
```

From the repo root, the equivalent is `pnpm --filter index-relay run deploy`.

The first deploy to an account/region needs `npx cdk bootstrap` once. The deploy prints `WebhookUrl`.

### 4. Point the ring at it

In the Pebble app, on the **Index** tab, open **Hold & talk**:

- Keep it routed to the Index agent, and turn on **Also send to webhook**.
- **URL:** the `WebhookUrl` output.
- **Payload:** Transcription only.
- **Header:** name `Authorization`, value `Bearer <webhook token>`. To copy the token to your clipboard
  (Universal Clipboard can paste it on an iPhone), run
  `aws ssm get-parameter --name /index-relay/webhook-token --with-decryption --query Parameter.Value --output text | pbcopy`
- Save, then **Send test event**. **Recent runs** should show it succeeded.

### 5. Try it

Hold the button: "Ask Claude, what's the tallest building in Chicago?" Within a few seconds, a session
appears in the Claude app under Code, and in the routine's run history.

Without the ring: `scripts/say.sh "Ask Claude what's the tallest building in Chicago"` (this really
starts a session).

## Behaviour worth knowing

- **Matching:** the phrase must open the recording ("Ask Claude", optionally after "Hey" or "OK").
  Common mis-transcriptions ("Ask Cloud", "Ask Clawed") match too; "Remind me to ask Claude" doesn't.
- **The Index agent also hears it:** Hold & talk recordings still go to the Index agent, which may
  save "Ask Claude …" as a note as well.
- **Retries:** the app retries network errors, 408, 429 and 5xx every minute, up to 10 times.
  Transient Claude-side failures return 503 so it retries; permanent ones (say, a revoked routine
  token) return 424, which shows under Recent runs with a **Retry** button for after you fix it.
  Each delivery id starts at most one session, however often it's retried.
- **Ask Gemini email:** the first answers may land in Gmail's spam folder until you mark one
  "Not spam" (or add a filter for `gemini@pebble.derekwilliams.us`). The model is set in
  `src/targets/gemini.ts`. Google's terms require showing its "Search Suggestions" with grounded
  answers, so the email includes them.
- **Privacy:** transcripts aren't logged, only their length, the route and the session URL.
- **Limits:** routines allow 30 fires per hour per routine. Routines and the fire endpoint are a
  research preview, so the API may change (`ANTHROPIC_VERSION` in `src/claude.ts`).
- **Cost:** within the AWS free tier for this volume (Lambda, on-demand DynamoDB, standard SSM
  parameters, SES). Gemini bills per token, and Search grounding is free for 5,000 searches a month,
  then $14 per 1,000.

## Adding an integration

1. Add a module in `src/targets/` that takes the request text and returns an `Outcome` (`src/target.ts`).
2. Add its name to `TargetName` and a route to `routes` in `src/routes.ts`. For an "Ask …" phrase,
   use `askPattern([...])` with the spellings speech-to-text produces for the name.
3. Wire it up in `src/handler.ts`, with any secrets stored in SSM under `/index-relay/<target>/`
   (the Lambda can already read everything under `/index-relay/`).
4. Add cases to `test/`, then `pnpm test && pnpm run deploy`.

Each target also has to decide where its result shows up. A Claude Code routine creates a session
you can open in the Claude app. A plain model API (Gemini's, for example) only returns text, so that
target also needs to deliver the answer somewhere: a push notification, an email or a document.
