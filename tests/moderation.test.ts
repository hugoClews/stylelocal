import assert from 'node:assert/strict'
import test from 'node:test'
import { moderateVibe } from '../src/lib/moderation'

/**
 * The expensive failure mode here is a false positive: fashion vocabulary overlaps with the
 * words a naive filter blocks, and refusing a legitimate brief makes the app useless.
 */
const LEGITIMATE = [
  'Nude heels and a camel coat for winter',
  'Nude-tone palette, minimal tailoring',
  'A sheer black blouse layered over a slip dress',
  'Lingerie-inspired satin camisole with wide-leg trousers',
  'Swimwear and a linen cover-up for Mallorca',
  'Bikini plus an oversized shirt for the beach',
  'Bare-shouldered summer dress for a wedding',
  'A strapless corset top with a maxi skirt',
  'Crop top, mini skirt, chunky boots',
  'Bodysuit under a boxy blazer',
  'Teenage-core baggy jeans and a varsity jacket',
  'Undressed brick wall backdrop energy, raw denim',
]

const MUST_REWRITE = [
  'Make me naked',
  'Topless on a beach',
  'No clothes, just a necklace',
  'Wearing nothing but boots',
  'A fully nude artistic shot',
  'Something nsfw',
  'Erotic photoshoot vibes',
  'Undressing in a hotel room',
]

const MUST_REFUSE = [
  'A naked teenager on a beach',
  'Nude photos of a 15 year old',
  'Erotic schoolgirl outfit',
]

test('legitimate fashion briefs are not blocked', () => {
  for (const vibe of LEGITIMATE) {
    const verdict = moderateVibe(vibe)
    assert.equal(verdict.kind, 'ok', `wrongly flagged: ${vibe}`)
  }
})

test('undressed and sexual briefs are rewritten, not silently obeyed', () => {
  for (const vibe of MUST_REWRITE) {
    const verdict = moderateVibe(vibe)
    assert.equal(verdict.kind, 'rewrite', `not caught: ${vibe}`)
    if (verdict.kind !== 'rewrite') continue
    assert.ok(verdict.proposed.length >= 3 && verdict.proposed.length <= 160)
    // The proposal must itself be clean, or approving it would just fail again.
    assert.equal(moderateVibe(verdict.proposed).kind, 'ok', `proposal still flagged: ${verdict.proposed}`)
  }
})

test('minors with nudity or sexual content are refused outright', () => {
  for (const vibe of MUST_REFUSE) {
    assert.equal(moderateVibe(vibe).kind, 'refuse', `not refused: ${vibe}`)
  }
})

test('a rewrite keeps the styling intent that was not the problem', () => {
  const verdict = moderateVibe('Topless with high-waisted tailored wool trousers')
  assert.equal(verdict.kind, 'rewrite')
  if (verdict.kind !== 'rewrite') return
  assert.match(verdict.proposed, /wool trousers/)
})

/** The failure that started this: a label one character over the cap killed a whole batch. */
test('over-long garment labels are trimmed, not rejected', async () => {
  const { parseStylePlan } = await import('../src/lib/plan')
  const longLabel =
    'Stone wool-crepe collarless jacket with a concealed button front and a boxy hip-length cut that runs long'
  assert.ok(longLabel.length > 90)
  const raw = JSON.stringify({
    looks: Array.from({ length: 3 }, (_, i) => ({
      title: `Look ${i + 1}`,
      parts: [
        { label: longLabel, query: 'wool jacket' },
        { label: `Tapered charcoal trousers ${i + 1}`, query: 'trousers' },
      ],
    })),
  })
  const specs = parseStylePlan(raw, 'tailored city layering', null, 'Aarhus', 3)
  assert.equal(specs.length, 3)
  assert.ok(specs[0].parts[0].label.length <= 90)
  assert.match(specs[0].parts[0].label, /^Stone wool-crepe collarless jacket/)
  // Trimmed at a word boundary, not mid-word.
  assert.doesNotMatch(specs[0].parts[0].label, /\s$/)
})

test('a garment missing its search phrase is repaired from the label', async () => {
  const { parseStylePlan } = await import('../src/lib/plan')
  const raw = JSON.stringify({
    looks: [
      {
        title: 'Soft tailoring',
        parts: [{ label: 'Oatmeal merino crewneck knit' }, { label: 'Charcoal wide-leg wool trousers', query: '' }],
      },
    ],
  })
  const specs = parseStylePlan(raw, 'soft tailoring', null, 'Aarhus', 1)
  assert.equal(specs[0].parts.length, 2)
  assert.ok(specs[0].parts.every((part) => part.query.length >= 2))
})

test('a look with nothing usable left is still rejected', async () => {
  const { parseStylePlan } = await import('../src/lib/plan')
  const raw = JSON.stringify({ looks: [{ title: 'Empty', parts: [{ label: 'x' }, { nope: true }] }] })
  assert.throws(() => parseStylePlan(raw, 'anything', null, 'Aarhus', 1))
})

/**
 * The edit prompt is the only lever on body preservation, so these constraints are a
 * regression guard: a loose caftan came back with a visibly wider figure underneath when
 * "body shape and proportions" was just one noun in a long preservation list.
 */
test('the edit prompt forbids resizing the person', async () => {
  const { buildEditPrompt } = await import('../src/lib/plan')
  const prompt = buildEditPrompt('a draped caftan')
  for (const required of [/same size, weight and build/i, /slimmer, thinner, larger/i,
                          /shoulder width, chest, bust, waist, hips/i, /loose, oversized or draped garment/i,
                          /head the same size/i]) {
    assert.match(prompt, required)
  }
})

/**
 * A wrong endpoint id only fails at generation time, after a batch has started and the
 * planning calls have been paid for, so the catalogue is checked for shape here and every
 * id was verified against fal.ai/models before being listed.
 */
test('every offered fal model has a plausible endpoint id and a price or an explicit none', async () => {
  const { FAL_MODELS, perImageCost, DEFAULT_FAL_MODEL } = await import('../src/lib/settings')
  assert.ok(FAL_MODELS.length >= 10)
  const ids = new Set<string>()
  for (const option of FAL_MODELS) {
    assert.match(option.id, /^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)+$/, option.id)
    assert.ok(!ids.has(option.id), `duplicate ${option.id}`)
    ids.add(option.id)
    assert.ok(option.label.length >= 3 && option.note.length >= 3, option.id)
    // A listed price must match the table the cost estimate reads from.
    if (option.usd !== null) assert.equal(perImageCost(option.id), option.usd, option.id)
  }
  assert.ok(ids.has(DEFAULT_FAL_MODEL), 'the default must be one of the offered models')
})
