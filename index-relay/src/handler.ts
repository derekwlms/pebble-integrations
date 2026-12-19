import { claimDelivery, parameter, releaseDelivery, sendEmail } from './aws.js'
import { createHandler } from './relay.js'
import { fireRoutine } from './targets/claude.js'
import { answerEmail, askGemini } from './targets/gemini.js'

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
    gemini: async (request) => {
      const result = await askGemini(await parameter(`${prefix}/gemini/api-key`), request)
      if (!result.ok) return result
      const id = await sendEmail({
        from: env('MAIL_FROM'),
        to: await parameter(`${prefix}/gemini/email-to`),
        ...answerEmail(request, result.answer),
      })
      return { ok: true, status: 200, detail: `emailed (SES ${id})` }
    },
  },
  // Transcripts are deliberately not logged; only their length and where they went.
  log: (message, fields) => console.log(JSON.stringify({ message, ...fields })),
})
