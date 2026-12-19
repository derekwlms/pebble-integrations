/**
 * Spoken prefixes, and which target gets the rest of the sentence. The first match wins.
 * Recordings that match nothing are acknowledged and dropped.
 */

export type TargetName = 'claude' | 'gemini'

export interface Route {
  name: string
  /** Must capture the rest of the utterance, after the trigger phrase, as group 1. */
  pattern: RegExp
  target: TargetName
}

/**
 * "Ask <name> …", optionally after "hey" or "ok". List every spelling speech-to-text has been
 * seen to produce for the name; a word boundary keeps "cloud" from matching "Cloudflare".
 */
export function askPattern(spellings: string[]): RegExp {
  const name = `(?:${spellings.join('|')})(?:'s)?`
  return new RegExp(String.raw`^\W*(?:(?:hey|ok|okay)\W+)?ask\W+${name}\b\W*(.*)$`, 'is')
}

export const routes: Route[] = [
  {
    name: 'ask-claude',
    pattern: askPattern(['claude', 'claud', 'clawed', 'cloud', 'clod', 'klaud']),
    target: 'claude',
  },
  {
    name: 'ask-gemini',
    pattern: askPattern(['gemini', 'jemini', 'gemeni']),
    target: 'gemini',
  },
]

export function matchRoute(transcription: string): { route: Route; request: string } | undefined {
  for (const route of routes) {
    const m = route.pattern.exec(transcription.trim())
    if (m) return { route, request: (m[1] ?? '').trim() }
  }
  return undefined
}
