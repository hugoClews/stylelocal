export type Part = { label: string; query: string; colour_hex?: string }
export type Recipe = [string, [string, string][]]

export const ACCESSORIES: Record<string, [string, string]> = {
  scarf: ['soft scarf', 'halstørklæde'],
  bag: ['crossbody bag', 'skuldertaske'],
  jewelry: ['subtle jewelry', 'smykker'],
  belt: ['leather belt', 'læderbælte'],
  sunglasses: ['sunglasses', 'solbriller'],
}

// Garments are broad visual directions, not claims that a specific product appears in an AI image.
export const RECIPES: Recipe[] = [
  ['Tailored city', [['charcoal blazer', 'blazer'], ['cream shirt', 'skjorte'], ['dark trousers', 'bukser'], ['leather loafers', 'loafers']]],
  ['Weekend layers', [['olive overshirt', 'overshirt'], ['white tee', 't-shirt'], ['straight jeans', 'jeans'], ['minimal trainers', 'sneakers']]],
  ['Soft minimal', [['camel wool coat', 'uldfrakke'], ['fine-knit sweater', 'striktrøje'], ['navy trousers', 'bukser'], ['Chelsea boots', 'chelsea støvler']]],
  ['Modern denim', [['denim jacket', 'denimjakke'], ['striped shirt', 'stribet skjorte'], ['beige chinos', 'chinos'], ['clean trainers', 'sneakers']]],
  ['Evening ease', [['black tailored jacket', 'blazer'], ['fine-knit top', 'striktrøje'], ['relaxed trousers', 'bukser'], ['ankle boots', 'ankelstøvler']]],
  ['Urban outdoors', [['utility jacket', 'utility jakke'], ['soft hoodie', 'hoodie'], ['cargo trousers', 'cargo bukser'], ['lace-up boots', 'støvler']]],
  ['Quiet monochrome', [['grey overcoat', 'frakke'], ['grey knit', 'striktrøje'], ['tonal trousers', 'bukser'], ['polished loafers', 'loafers']]],
  ['Easy summer', [['linen overshirt', 'hørskjorte'], ['lightweight tee', 't-shirt'], ['relaxed shorts', 'shorts'], ['summer sandals', 'sandaler']]],
  ['Smart casual', [['navy cardigan', 'cardigan'], ['Oxford shirt', 'oxford skjorte'], ['dark denim', 'jeans'], ['brown loafers', 'loafers']]],
  ['Creative colour', [['burgundy bomber', 'bomberjakke'], ['cream tee', 't-shirt'], ['olive trousers', 'bukser'], ['retro trainers', 'sneakers']]],
]

// Cold-weather garment recipes replace the whole default batch, rather than asking
// the image model to turn summer shorts into a winter look after the fact.
export const WINTER_RECIPES: Recipe[] = [
  ['Statement tailoring', [['structured wool coat', 'uldfrakke'], ['ribbed turtleneck', 'rullekrave'], ['tailored wool trousers', 'uldbukser'], ['weatherproof ankle boots', 'ankelstøvler']]],
  ['Layered weekend', [['insulated puffer jacket', 'dunjakke'], ['chunky wool jumper', 'striktrøje'], ['dark straight jeans', 'jeans'], ['weatherproof lace-up boots', 'støvler']]],
  ['Sculptural minimal', [['long wool overcoat', 'uldfrakke'], ['cashmere turtleneck', 'rullekrave'], ['wide-leg wool trousers', 'uldbukser'], ['lined Chelsea boots', 'chelsea støvler']]],
  ['Winter denim', [['lined denim jacket', 'denimjakke'], ['warm overcoat', 'uldfrakke'], ['merino sweater', 'striktrøje'], ['straight dark denim', 'jeans'], ['insulated leather boots', 'støvler']]],
  ['Evening layers', [['tailored winter coat', 'vinterfrakke'], ['fine-knit turtleneck', 'rullekrave'], ['pressed wool trousers', 'uldbukser'], ['sleek winter boots', 'støvler']]],
  ['City utility', [['technical winter parka', 'vinterjakke'], ['heavyweight hoodie', 'hoodie'], ['winter-weight cargo trousers', 'cargo bukser'], ['waterproof lace-up boots', 'støvler']]],
  ['Tonal warmth', [['textured grey wool coat', 'uldfrakke'], ['grey cable-knit jumper', 'striktrøje'], ['tonal wool trousers', 'uldbukser'], ['polished winter boots', 'støvler']]],
  ['Colour-block winter', [['colour-block insulated coat', 'vinterfrakke'], ['contrasting thick knit', 'striktrøje'], ['dark wool trousers', 'uldbukser'], ['weatherproof boots', 'støvler']]],
  ['Winter smart casual', [['double-breasted wool coat', 'uldfrakke'], ['thick cardigan over a shirt', 'cardigan'], ['dark winter-weight denim', 'jeans'], ['lined Chelsea boots', 'chelsea støvler']]],
  ['Bold knit & coat', [['bright wool overcoat', 'uldfrakke'], ['patterned merino knit', 'striktrøje'], ['tailored winter trousers', 'uldbukser'], ['insulated ankle boots', 'ankelstøvler']]],
]

export const MILD_RECIPE: Recipe = [
  'Artful layers',
  [['textured overshirt', 'overshirt'], ['fine-knit top', 'striktrøje'], ['straight trousers', 'bukser'], ['ankle boots', 'ankelstøvler']],
]
