import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { answerEmail, parseAnswer } from '../src/targets/gemini.js'

describe('parseAnswer', () => {
  it('reads the text, web sources and search suggestions of a grounded answer', () => {
    const answer = parseAnswer({
      candidates: [
        {
          content: { parts: [{ text: 'About 384,400 km ' }, { text: '(238,900 miles).' }] },
          groundingMetadata: {
            groundingChunks: [{ web: { uri: 'https://example.com/r1', title: 'nasa.gov' } }, {}],
            searchEntryPoint: { renderedContent: '<div>suggestions</div>' },
          },
        },
      ],
    })
    assert.equal(answer.text, 'About 384,400 km (238,900 miles).')
    assert.deepEqual(answer.sources, [{ uri: 'https://example.com/r1', title: 'nasa.gov' }])
    assert.equal(answer.searchSuggestions, '<div>suggestions</div>')
  })

  it('skips thought parts and copes with no candidates', () => {
    assert.equal(parseAnswer({ candidates: [{ content: { parts: [{ text: 'hmm', thought: true }, { text: 'Yes.' }] } }] }).text, 'Yes.')
    assert.deepEqual(parseAnswer({}), { text: '', sources: [], searchSuggestions: undefined })
  })
})

describe('answerEmail', () => {
  it('escapes the question and answer in the HTML part', () => {
    const email = answerEmail('is <b> bold?', { text: 'Yes & <b> is.', sources: [] })
    assert.equal(email.subject, 'Ask Gemini: is <b> bold?')
    assert.match(email.html, /Yes &amp; &lt;b&gt; is\./)
    assert.match(email.html, /You asked: is &lt;b&gt; bold\?/)
    assert.match(email.text, /^Yes & <b> is\.\n\nYou asked: is <b> bold\?$/)
  })

  it('shortens long questions in the subject only', () => {
    const question = 'why '.repeat(40).trim()
    const email = answerEmail(question, { text: 'Because.', sources: [] })
    assert.equal(email.subject.length, 'Ask Gemini: '.length + 80)
    assert.ok(email.text.endsWith(question))
  })
})
