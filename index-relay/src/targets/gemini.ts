import type { Outcome } from '../target.js'

/**
 * Answers a question with Gemini, grounded in Google Search, for delivery by email.
 * https://ai.google.dev/gemini-api/docs/google-search
 *
 * Uses generateContent: Google now steers new projects to the Interactions API, but
 * generateContent remains fully supported and its response is simpler to read here.
 * Search grounding needs a paid-tier key (a Cloud project with billing), which also keeps
 * prompts and answers out of Google's product training.
 */
const MODEL = 'gemini-helium'

const INSTRUCTIONS =
  'The user said this out loud to a voice-recording ring, right after the words "Ask Gemini". ' +
  'It came through speech-to-text, so expect misheard words and missing punctuation; answer what ' +
  'they most plausibly meant. They will read your answer later, in an email on their phone: lead ' +
  'with the answer, keep it short, and write plain text without Markdown.'

export interface Answer {
  text: string
  sources: { title: string; uri: string }[]
  /** Google's "Search Suggestions" (HTML), which its terms require showing with grounded answers. */
  searchSuggestions?: string
}

export async function askGemini(
  apiKey: string,
  question: string,
): Promise<{ ok: true; answer: Answer } | (Outcome & { ok: false })> {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
    method: 'POST',
    headers: { 'x-goog-api-key': apiKey, 'content-type': 'application/json' },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: INSTRUCTIONS }] },
      contents: [{ role: 'user', parts: [{ text: question }] }],
      tools: [{ google_search: {} }],
    }),
    signal: AbortSignal.timeout(45_000),
  })
  const body = await res.text()
  if (!res.ok) return { ok: false, status: res.status, detail: body.slice(0, 500) }

  const answer = parseAnswer(JSON.parse(body) as GenerateContentResponse)
  // Typically a blocked prompt; asking again won't help, so report it as permanent.
  if (!answer.text) return { ok: false, status: 422, detail: `no answer: ${body.slice(0, 300)}` }
  return { ok: true, answer }
}

interface GenerateContentResponse {
  candidates?: {
    content?: { parts?: { text?: string; thought?: boolean }[] }
    groundingMetadata?: {
      groundingChunks?: { web?: { uri?: string; title?: string } }[]
      searchEntryPoint?: { renderedContent?: string }
    }
  }[]
}

export function parseAnswer(response: GenerateContentResponse): Answer {
  const candidate = response.candidates?.[0]
  const text = (candidate?.content?.parts ?? [])
    .filter((part) => !part.thought)
    .map((part) => part.text ?? '')
    .join('')
    .trim()
  const sources = (candidate?.groundingMetadata?.groundingChunks ?? []).flatMap(({ web }) =>
    web?.uri ? [{ uri: web.uri, title: web.title || web.uri }] : [],
  )
  return { text, sources, searchSuggestions: candidate?.groundingMetadata?.searchEntryPoint?.renderedContent }
}

export function answerEmail(question: string, answer: Answer): { subject: string; text: string; html: string } {
  const subject = `Ask Gemini: ${question.length > 80 ? `${question.slice(0, 79)}…` : question}`

  const text = [
    answer.text,
    ...(answer.sources.length ? ['', 'Sources:', ...answer.sources.map((s) => `- ${s.title}: ${s.uri}`)] : []),
    '',
    `You asked: ${question}`,
  ].join('\n')

  const html = [
    `<div style="white-space:pre-wrap">${escapeHtml(answer.text)}</div>`,
    answer.sources.length
      ? `<p>Sources:</p><ul>${answer.sources
          .map((s) => `<li><a href="${escapeHtml(s.uri)}">${escapeHtml(s.title)}</a></li>`)
          .join('')}</ul>`
      : '',
    answer.searchSuggestions ?? '',
    `<p style="color:#777">You asked: ${escapeHtml(question)}</p>`,
  ].join('\n')

  return { subject, text, html }
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
