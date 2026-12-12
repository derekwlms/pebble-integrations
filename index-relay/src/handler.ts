import { claimDelivery, parameter, releaseDelivery } from './aws.js'
import { createHandler } from './relay.js'
import { fireRoutine } from './targets/claude.js'

function env(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`Missing environment variable ${name}`)
  return value
}

const table = env('TABLE_NAME')
/** Each target's secrets live under `${prefix}/<target>/`; see README. */
const prefix = env('PARAM_PREFIX')

export const handler = createHandler({
  webhookToken: () => parameter(`${prefix}/webhook-token`),
  claim: (id) => claimDelivery(table, id),
  release: (id) => releaseDelivery(table, id),
  targets: {
    claude: async (request) =>
      fireRoutine(
        await parameter(`${prefix}/claude/routine-id`),
        await parameter(`${prefix}/claude/routine-token`),
        request,
      ),
  },
  // Transcripts are deliberately not logged; only their length and where they went.
  log: (message, fields) => console.log(JSON.stringify({ message, ...fields })),
})
