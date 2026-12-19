import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { matchRoute } from '../src/routes.js'

describe('matchRoute', () => {
  const askClaude = [
    ["Ask Claude what's the tallest building in Chicago", "what's the tallest building in Chicago"],
    ['ask claude, remind me how git rebase --onto works.', 'remind me how git rebase --onto works.'],
    ['Ask Cloud: summarize the news about Pebble', 'summarize the news about Pebble'],
    ['Hey, ask Clawed to draft a thank-you note', 'to draft a thank-you note'],
    ['  Okay ask Claude\'s opinion on tabs versus spaces', 'opinion on tabs versus spaces'],
    ['Ask Claude.', ''],
  ]
  for (const [said, request] of askClaude) {
    it(`routes "${said}"`, () => {
      const m = matchRoute(said)
      assert.equal(m?.route.name, 'ask-claude')
      assert.equal(m?.request, request)
    })
  }

  for (const [said, request] of [
    ['Ask Gemini how far away is the moon', 'how far away is the moon'],
    ['ask jemini, what time is sunset today?', 'what time is sunset today?'],
  ]) {
    it(`routes "${said}" to Gemini`, () => {
      const m = matchRoute(said)
      assert.equal(m?.route.target, 'gemini')
      assert.equal(m?.request, request)
    })
  }

  for (const said of [
    'Remind me to ask Claude about the deploy',
    'Ask Cloudflare support about DNS',
    'Ask Clara if she wants coffee',
    'Buy milk',
  ]) {
    it(`ignores "${said}"`, () => assert.equal(matchRoute(said), undefined))
  }
})
