import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  BATCH_SIZES,
  buildEditPrompt,
  buildInitialSpecs,
  buildVariationSpecs,
  DEFAULT_BATCH,
  outfitSeason,
  parseStylePlan,
  styleConstraints,
  type Spec,
} from '../src/lib/plan'
import { parseLookDescription, parseLookScan, parsePalette } from '../src/lib/vision'
import { decodeEntities, parseMagasin, shoppingQuery } from '../src/lib/shopping'
import { unwrapJson } from '../src/lib/openrouter'
import { validateKey, validateModel } from '../src/lib/settings'
import { matchesSavedLook } from '../src/lib/client/search'
import type { Palette } from '../src/lib/plan'

const PALETTE: Palette = {
  colours: [
    { name: 'Deep navy', hex: '#24365a' },
    { name: 'Warm cream', hex: '#f4ead4' },
    { name: 'Olive', hex: '#808000' },
    { name: 'Charcoal', hex: '#36454f' },
  ],
  reason: 'Visible contrast looks medium; lighting may change this.',
}

function plan(looks: unknown) {
  return JSON.stringify({ looks })
}

function look(title: string, labels: string[]) {
  // The shopping query must be a usable search phrase, not a bare index.
  return { title, parts: labels.map((label) => ({ label, query: label.split(' ').slice(0, 2).join(' ') })) }
}

function winterLooks(count = DEFAULT_BATCH) {
  return Array.from({ length: count }, (_, index) =>
    look(`Winter look ${index + 1}`, [`wool coat ${index + 1}`, `merino knit ${index + 1}`, `wool trousers ${index + 1}`, `leather boots ${index + 1}`]),
  )
}

test('season detection covers the vibes that change the whole batch', () => {
  assert.equal(outfitSeason('relaxed Scandinavian winter'), 'winter')
  assert.equal(outfitSeason('kold vinterdag i Aarhus'), 'winter')
  assert.equal(outfitSeason('breezy sommer linen'), 'summer')
  assert.equal(outfitSeason('bold 90s streetwear'), 'mild')
})

test('winter specs are weather-ready and carry the photo palette as optional guidance', () => {
  const specs = buildInitialSpecs('cold winter walks', PALETTE, 'Aarhus')
  assert.equal(specs.length, DEFAULT_BATCH)
  assert.match(specs[0].prompt, new RegExp(`Create look 1 of ${DEFAULT_BATCH}`))
  for (const spec of specs) {
    const labels = spec.parts.map((part) => part.label.toLowerCase()).join(' ')
    assert.match(labels, /coat|jacket|parka|puffer/)
    assert.match(labels, /boot/)
    assert.doesNotMatch(labels, /shorts|sandals/)
    assert.match(spec.prompt, /never override colours, fabrics or styling requested in the user vibe/)
    assert.match(spec.prompt, /Deep navy \(#24365a\)/)
  }
})

test('style constraints stay neutral when no palette was produced', () => {
  const text = styleConstraints('mild', 'Copenhagen')
  assert.match(text, /everyday Copenhagen outfit/)
  assert.doesNotMatch(text, /Suggested clothing colours/)
})

test('edit prompt limits changes to clothing and preserves the person', () => {
  const prompt = buildEditPrompt('charcoal blazer, cream shirt')
  assert.match(prompt, /Only change clothing and requested accessories/)
  assert.match(prompt, /facial expression/)
  assert.match(prompt, /Do not restyle hair, beautify, change age or identity/)
})

function cottonLooks(count: number) {
  return Array.from({ length: count }, (_, index) =>
    look(`Look ${index + 1}`, [`cotton overshirt ${index + 1}`, `cotton tee ${index + 1}`, `cotton trousers ${index + 1}`]),
  )
}

test('a vibe plan is accepted only when complete and self-consistent', () => {
  const specs = parseStylePlan(plan(cottonLooks(DEFAULT_BATCH)), 'summer cotton in Aarhus', null, 'Aarhus')
  assert.equal(specs.length, DEFAULT_BATCH)
  assert.equal(specs[0].stage, 'initial')
  assert.equal(specs[0].parent, null)
  assert.match(specs[3].prompt, /governing design brief is: summer cotton in Aarhus/)
})

test('plans that break the brief are rejected rather than silently patched', () => {
  const repeated = Array.from({ length: DEFAULT_BATCH }, () => look('Same look', ['grey knit', 'grey trousers']))
  assert.throws(() => parseStylePlan(plan(repeated), 'quiet minimal', null, 'Aarhus'), /did not honour the requested vibe/)

  const summerWithWool = Array.from({ length: DEFAULT_BATCH }, (_, index) => look(`Look ${index + 1}`, [`wool coat ${index + 1}`, `linen tee ${index + 1}`]))
  assert.throws(() => parseStylePlan(plan(summerWithWool), 'hot weather sommer', null, 'Aarhus'), /did not honour/)

  const winterWithoutBoots = Array.from({ length: DEFAULT_BATCH }, (_, index) => look(`Look ${index + 1}`, [`wool coat ${index + 1}`, `knit ${index + 1}`]))
  assert.throws(() => parseStylePlan(plan(winterWithoutBoots), 'cold winter', null, 'Aarhus'), /did not honour/)

  const cottonMissing = Array.from({ length: DEFAULT_BATCH }, (_, index) => look(`Look ${index + 1}`, [`linen shirt ${index + 1}`, `linen trousers ${index + 1}`]))
  assert.throws(() => parseStylePlan(plan(cottonMissing), 'soft cotton layers', null, 'Aarhus'), /did not honour/)

  assert.throws(() => parseStylePlan(plan(winterLooks(DEFAULT_BATCH - 1)), 'cold winter', null, 'Aarhus'), /did not honour/)
  assert.throws(() => parseStylePlan('not json', 'anything', null, 'Aarhus'), /did not honour/)
})

test('winter plans with outerwear and boots pass', () => {
  const specs = parseStylePlan(plan(winterLooks()), 'cold winter in Aarhus', PALETTE, 'Aarhus')
  assert.equal(specs.length, DEFAULT_BATCH)
})

test('the batch size is honoured exactly, in both directions', () => {
  for (const count of BATCH_SIZES) {
    assert.equal(buildInitialSpecs('calm layers', null, 'Aarhus', count).length, count)
    assert.equal(parseStylePlan(plan(cottonLooks(count)), 'cotton summer', null, 'Aarhus', count).length, count)
    // Too many looks is trimmed to the batch size: the extras cost nothing to drop, and
    // failing the whole batch over them left the owner with no looks at all.
    assert.equal(parseStylePlan(plan(cottonLooks(count + 1)), 'cotton summer', null, 'Aarhus', count).length, count)
    // Too few is still rejected: the job's progress accounting expects exactly `count`.
    assert.throws(() => parseStylePlan(plan(cottonLooks(count - 1)), 'cotton summer', null, 'Aarhus', count), /did not honour/)
  }
})

test('variations keep the multi-sentence vibe and add chosen accessories', () => {
  const base = buildInitialSpecs('Calm layers. Soft colours only.', null, 'Aarhus')
  const variations = buildVariationSpecs(base, [0, 2], {
    accessories: ['scarf', 'bag'],
    season: 'mild',
    city: 'Aarhus',
    vibe: 'Calm layers. Soft colours only.',
  })
  assert.equal(variations.length, 4)
  assert.equal(variations[0].id, 10)
  assert.equal(variations[0].parent, 0)
  assert.equal(variations[3].parent, 2)
  for (const variation of variations) {
    assert.match(variation.prompt, /The desired vibe remains: Calm layers\. Soft colours only\./)
    const labels = variation.parts.map((part) => part.label)
    assert.ok(labels.some((label) => label.includes('scarf')))
    assert.ok(labels.some((label) => label.includes('crossbody bag')))
  }
  assert.match(variations[0].parts[0].label, /^lighter-textured /)
  assert.match(variations[1].parts[0].label, /^deeper-toned /)
})

test('expansions continue the grid numbering and edit their own source image', () => {
  const base = buildInitialSpecs('calm layers', null, 'Aarhus')
  const expansion = buildVariationSpecs(base, [2], {
    startId: 6,
    source: 'data:image/jpeg;base64,AAAA',
    sourceGalleryId: 'b'.repeat(32),
    vibe: 'calm layers',
  })
  assert.deepEqual(expansion.map((spec) => spec.id), [6, 7])
  assert.ok(expansion.every((spec) => spec.parent === 2))
  assert.ok(expansion.every((spec) => spec.source === 'data:image/jpeg;base64,AAAA'))
  assert.ok(expansion.every((spec) => spec.sourceGalleryId === 'b'.repeat(32)))
  // A second expansion keeps climbing instead of colliding with the first.
  const next = buildVariationSpecs(base, [0], { startId: 8, vibe: 'calm layers' })
  assert.deepEqual(next.map((spec) => spec.id), [8, 9])
})

test('winter variations replace summer garments instead of layering them', () => {
  const summer: Spec[] = [
    {
      id: 3,
      stage: 'initial',
      parent: null,
      title: 'Easy summer',
      parts: [
        { label: 'linen overshirt', query: 'hørskjorte' },
        { label: 'relaxed shorts', query: 'shorts' },
        { label: 'summer sandals', query: 'sandaler' },
      ],
      prompt: 'desired vibe: easy summer. ',
    },
  ]
  const variations = buildVariationSpecs(summer, [3], { season: 'winter', city: 'Aarhus', vibe: 'cold winter' })
  for (const variation of variations) {
    const labels = variation.parts.map((part) => part.label.toLowerCase()).join(' ')
    assert.doesNotMatch(labels, /shorts|sandals/)
    assert.match(labels, /boot/)
  }
})

test('palette parser rejects bad provider data', () => {
  const good = parsePalette('{"colours":[{"name":"Navy","hex":"24365A"},{"name":"Cream","hex":"#f4ead4"},{"name":"Olive","hex":"808000"}],"reason":"Medium contrast; lighting is uncertain."}')
  assert.deepEqual(good.colours[0], { name: 'Navy', hex: '#24365a' })
  for (const bad of [
    '{"colours":[],"reason":"too few"}',
    '{"colours":[{"name":"Navy","hex":"#zzzzzz"},{"name":"A","hex":"#000000"},{"name":"B","hex":"#111111"}],"reason":"bad hex"}',
    '{"colours":[{"name":"Navy","hex":"#000000"},{"name":"A","hex":"#000000"},{"name":"B","hex":"#111111"}]}',
    'nonsense',
  ]) {
    assert.throws(() => parsePalette(bad), /usable palette/)
  }
})

test('colour scan parser rejects misaligned or invented results', () => {
  const parts = [{ label: 'charcoal blazer', query: 'blazer' }, { label: 'cream shirt', query: 'skjorte' }]
  const good = parseLookScan('{"items":[{"index":0,"visible":true,"name":"Charcoal","hex":"#36454F"},{"index":1,"visible":false,"name":null,"hex":null}]}', parts)
  assert.deepEqual(good, [
    { index: 0, name: 'Charcoal', hex: '#36454f', status: 'estimated' },
    { index: 1, name: null, hex: null, status: 'unknown' },
  ])
  for (const bad of [
    '{"items":[{"index":0,"visible":true,"name":"Charcoal","hex":"#36454f"}]}',
    '{"items":[{"index":1,"visible":true,"name":"Charcoal","hex":"#36454f"},{"index":0,"visible":false,"name":null,"hex":null}]}',
    '{"items":[{"index":0,"visible":true,"name":"Charcoal","hex":"nope"},{"index":1,"visible":false,"name":null,"hex":null}]}',
    '{"items":[{"index":0,"visible":false,"name":"Charcoal","hex":"#36454f"},{"index":1,"visible":false,"name":null,"hex":null}]}',
  ]) {
    assert.throws(() => parseLookScan(bad, parts), /unusable garment colours/)
  }
})

test('recovered looks discover their own garment labels', () => {
  const rows = parseLookScan('{"items":[{"index":0,"label":"denim jacket","visible":true,"name":"Indigo","hex":"#2a3a5a"}]}', [])
  assert.equal(rows[0].label, 'denim jacket')
  assert.throws(() => parseLookScan('{"items":[{"index":0,"visible":true,"name":"Indigo","hex":"#2a3a5a"}]}', []), /unusable/)
})

test('description parser keeps visible details and rejects bad data', () => {
  const parsed = parseLookDescription('{"summary":"A calm layered look.","style":"Quiet minimal","items":[{"type":"overshirt","colour":"olive","material":"cotton","fit":"relaxed","details":null}]}')
  assert.equal(parsed.style, 'Quiet minimal')
  assert.equal(parsed.items[0].details, null)
  for (const bad of [
    '{"summary":"A look.","style":"Minimal","items":[]}',
    '{"summary":"A look.","items":[{"type":"shirt"}]}',
    '{"summary":"A look.","style":"Minimal","items":[{"colour":"olive"}]}',
    'not json',
  ]) {
    assert.throws(() => parseLookDescription(bad))
  }
})

test('fenced JSON from a chatty model is unwrapped before validation', () => {
  assert.equal(unwrapJson('```json\n{"a":1}\n```'), '{"a":1}')
  assert.equal(unwrapJson('  {"a":1}  '), '{"a":1}')
})

test('retailer parser uses listed prices, real links and department metadata', () => {
  const tile = (name: string, price: string, category: string, extra = '') => `
    <product-tile data-x="1">
      ${extra}
      &quot;item_category&quot;:&quot;${category}&quot;
      <a class="b-productcard__name-link" href="/herre/${name.toLowerCase().replace(/ /g, '-')}">${name}</a>
      <span class="b-price__value value">${price}</span>
    </product-tile>`
  const document =
    tile('Wool Coat', '1.299,50 kr.', 'mens') +
    tile('Summer Dress', '499 kr.', 'womens') +
    tile('Cheap Coat', '5 kr.', 'mens')
  const result = parseMagasin(document, 'uldfrakke', 'mens')
  assert.equal(result.status, 'listed')
  assert.equal(result.products.length, 1)
  assert.equal(result.products[0].name, 'Wool Coat')
  assert.equal(result.products[0].price_kr, 1300)
  assert.equal(result.products[0].url, 'https://www.magasin.dk/herre/wool-coat')
  assert.deepEqual(result.range_kr, [1300, 1300])

  // No parsable markup must say so rather than invent a price.
  const empty = parseMagasin('', 'uldfrakke', 'mens')
  assert.equal(empty.status, 'unavailable')
  assert.equal(empty.range_kr, null)
  assert.match(empty.search_url, /soeg\/\?q=herre%20uldfrakke/)
})

test('denim jackets must match jacket wording, not just denim', () => {
  const tile = (name: string) => `
    <product-tile>
      &quot;item_category&quot;:&quot;mens&quot;
      <a class="b-productcard__name-link" href="/p/${name}">${name}</a>
      <span class="b-price__value value">899 kr.</span>
    </product-tile>`
  const jeans = parseMagasin(tile('Denim Trousers'), 'denimjakke', 'mens')
  assert.equal(jeans.status, 'unavailable')
  const jacket = parseMagasin(tile('Denim Jacket'), 'denimjakke', 'mens')
  assert.equal(jacket.products[0].name, 'Denim Jacket')
})

test('a member-only price never displaces the normal listed price', () => {
  const document = `
    <product-tile>
      &quot;item_category&quot;:&quot;mens&quot;
      <a class="b-productcard__name-link" href="/p/knit">Merino Knit</a>
      <span data-label="Goodie"><span class="b-price__value value">399 kr.</span></span>
      <span data-label="Normalpris"><span class="b-price__value value">699 kr.</span></span>
    </product-tile>`
  const result = parseMagasin(document, 'striktrøje', 'mens')
  assert.equal(result.products[0].price_kr, 699)
  assert.equal(result.products[0].price_basis, 'standard listed price')
})

test('shopping queries carry the chosen department', () => {
  assert.equal(shoppingQuery('uldfrakke', 'mens'), 'herre uldfrakke')
  assert.equal(shoppingQuery('uldfrakke', 'womens'), 'dame uldfrakke')
  assert.equal(shoppingQuery('uldfrakke', null), 'uldfrakke')
})

test('entity decoding keeps Danish product names and links intact', () => {
  assert.equal(decodeEntities('Str&aelig;kbar skjorte &amp; bukser'), 'Strækbar skjorte & bukser')
  assert.equal(decodeEntities('/herre/t&#45;shirt'), '/herre/t-shirt')
})

test('saved-look search matches recipe, scan and description text locally', () => {
  const saved = {
    id: 'a'.repeat(32),
    created: 0,
    title: 'Quiet monochrome',
    stage: 'initial',
    parent_id: null,
    vibe: 'calm winter layers',
    city: 'Aarhus',
    parts: [{ label: 'grey overcoat', query: 'frakke' }],
    prompt: '',
    colour_scan: [{ index: 0, label: 'overcoat', name: 'Slate', hex: '#708090', status: 'estimated' as const }],
    description: {
      summary: 'A tonal grey outfit.',
      style: 'Quiet minimal',
      items: [{ type: 'overcoat', colour: 'grey', material: 'wool', fit: 'long', details: null }],
    },
    description_status: 'ready',
    figure_verdict: null,
    figure_note: null,
    image: '/gallery/' + 'a'.repeat(32) + '.png',
  }
  assert.ok(matchesSavedLook(saved, ''))
  assert.ok(matchesSavedLook(saved, 'grey wool'))
  assert.ok(matchesSavedLook(saved, 'slate'))
  assert.ok(matchesSavedLook(saved, 'AARHUS minimal'))
  assert.ok(!matchesSavedLook(saved, 'grey sandals'))
})

test('profile input validation guards the stored key and models', () => {
  assert.equal(validateKey('  sk-or-v1-0123456789abcdef0123456789abcdef  '), 'sk-or-v1-0123456789abcdef0123456789abcdef')
  assert.throws(() => validateKey('sk-ant-123'), /OpenRouter key/)
  assert.throws(() => validateKey('sk-or-short'), /OpenRouter key/)
  assert.equal(validateModel(' google/gemini-nano-banana-3 ', 'image model'), 'google/gemini-nano-banana-3')
  assert.throws(() => validateModel('gemini', 'image model'), /provider\/model/)
  assert.throws(() => validateModel('a/b c', 'vision model'), /provider\/model/)
})
