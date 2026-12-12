/**
 * A destination for a routed request: Claude, Gemini, a notes app, … Each one lives in
 * src/targets/ and is wired up with its secrets in src/handler.ts.
 */
export type Target = (request: string) => Promise<Outcome>

export interface Outcome {
  ok: boolean
  /** HTTP status from the downstream service, or 0 if the request never got a response. */
  status: number
  /** On success, where to find the result (for example a session URL); on failure, why. */
  detail: string
}
