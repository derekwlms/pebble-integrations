import type { Outcome } from '../target.js'

/**
 * Starts a new Claude Code cloud session by firing a routine's API trigger.
 * https://platform.claude.com/docs/en/api/claude-code/routines-fire (research preview: may change)
 *
 * The text reaches the session inside a <routine-fire-payload> block, which the routine's saved
 * prompt (routine/prompt.md) must tell Claude to act on.
 */
const ANTHROPIC_VERSION = '2026-10-21'
const MAX_TEXT = 65_536

export async function fireRoutine(routineId: string, token: string, text: string): Promise<Outcome> {
  const res = await fetch(`https://api.anthropic.com/v1/claude_code/routines/${encodeURIComponent(routineId)}/fire`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'anthropic-version': ANTHROPIC_VERSION,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ text: text.slice(0, MAX_TEXT) }),
    signal: AbortSignal.timeout(10_000),
  })
  const body = await res.text()
  if (!res.ok) return { ok: false, status: res.status, detail: body.slice(0, 500) }

  let url: string | undefined
  try {
    url = (JSON.parse(body) as { claude_code_session_url?: string }).claude_code_session_url
  } catch {
    // A 2xx whose body we can't read still started the session; report it as-is.
  }
  return { ok: true, status: res.status, detail: url ?? body.slice(0, 500) }
}
