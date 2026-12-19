"""Private photo-first StyleLocal studio; image edits use the installed Codex provider."""
import base64
import binascii
import html
import importlib.util
import io
import json
import os
import re
import sqlite3
import sys
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor, as_completed
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote, urlparse

from PIL import Image, ImageChops, ImageFilter, ImageOps, UnidentifiedImageError

ROOT = Path(__file__).resolve().parent
GENERATED = ROOT / 'generated'
GALLERY = ROOT / 'gallery'
THUMBS = GALLERY / 'thumbs'
DB = ROOT / 'gallery.sqlite3'
HERMES = Path('/usr/local/lib/hermes-agent')
sys.path.insert(0, str(HERMES))
from agent.auxiliary_client import _read_codex_access_token, _codex_cloudflare_headers  # noqa: E402
import httpx  # noqa: E402
spec = importlib.util.spec_from_file_location('codex_image_backend', HERMES / 'plugins/image_gen/openai-codex/__init__.py')
backend = importlib.util.module_from_spec(spec)
spec.loader.exec_module(backend)

JOBS = {}
JOBS_LOCK = threading.RLock()
SCANNING = set()
SCAN_LOCK = threading.Lock()
SEGMENT_LOCK = threading.RLock()
MODEL_PATH = ROOT / 'models/segformer_b2_clothes_quantized.onnx'
MODEL_SESSION = None
DESCRIPTION_POOL = ThreadPoolExecutor(max_workers=1)
PRICE_CACHE = {}
ACCESSORIES = {'scarf': ('soft scarf', 'halstørklæde'), 'bag': ('crossbody bag', 'skuldertaske'),
               'jewelry': ('subtle jewelry', 'smykker'), 'belt': ('leather belt', 'læderbælte'),
               'sunglasses': ('sunglasses', 'solbriller')}
# Garments are broad visual directions, not claims that a specific product appears in an AI image.
RECIPES = [
    ('Tailored city', [('charcoal blazer','blazer'),('cream shirt','skjorte'),('dark trousers','bukser'),('leather loafers','loafers')]),
    ('Weekend layers', [('olive overshirt','overshirt'),('white tee','t-shirt'),('straight jeans','jeans'),('minimal trainers','sneakers')]),
    ('Soft minimal', [('camel wool coat','uldfrakke'),('fine-knit sweater','striktrøje'),('navy trousers','bukser'),('Chelsea boots','chelsea støvler')]),
    ('Modern denim', [('denim jacket','denimjakke'),('striped shirt','stribet skjorte'),('beige chinos','chinos'),('clean trainers','sneakers')]),
    ('Evening ease', [('black tailored jacket','blazer'),('fine-knit top','striktrøje'),('relaxed trousers','bukser'),('ankle boots','ankelstøvler')]),
    ('Urban outdoors', [('utility jacket','utility jakke'),('soft hoodie','hoodie'),('cargo trousers','cargo bukser'),('lace-up boots','støvler')]),
    ('Quiet monochrome', [('grey overcoat','frakke'),('grey knit','striktrøje'),('tonal trousers','bukser'),('polished loafers','loafers')]),
    ('Easy summer', [('linen overshirt','hørskjorte'),('lightweight tee','t-shirt'),('relaxed shorts','shorts'),('summer sandals','sandaler')]),
    ('Smart casual', [('navy cardigan','cardigan'),('Oxford shirt','oxford skjorte'),('dark denim','jeans'),('brown loafers','loafers')]),
    ('Creative colour', [('burgundy bomber','bomberjakke'),('cream tee','t-shirt'),('olive trousers','bukser'),('retro trainers','sneakers')]),
]


def prepare_photo(data_url):
    if not isinstance(data_url, str) or not re.match(r'^data:image/(?:jpeg|png|webp);base64,', data_url):
        raise ValueError('Choose a JPG, PNG or WebP photo.')
    try:
        raw = base64.b64decode(data_url.split(',', 1)[1], validate=True)
    except binascii.Error as exc:
        raise ValueError('Photo encoding is invalid.') from exc
    if len(raw) > 7_000_000:
        raise ValueError('Photo must be under 7 MB.')
    Image.MAX_IMAGE_PIXELS = 20_000_000
    try:
        with Image.open(io.BytesIO(raw)) as original:
            if original.format not in ('JPEG', 'PNG', 'WEBP'):
                raise ValueError('Only JPG, PNG and WebP photos are supported.')
            if original.width * original.height > 20_000_000:
                raise ValueError('Photo dimensions are too large.')
            image = ImageOps.exif_transpose(original).convert('RGB')
            if image.width < 200 or image.height < 300:
                raise ValueError('Use a photo at least 200 × 300 pixels.')
            image.thumbnail((1024, 1536))
            output = io.BytesIO()
            image.save(output, 'JPEG', quality=88)
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise ValueError('The photo could not be opened safely.') from exc
    return 'data:image/jpeg;base64,' + base64.b64encode(output.getvalue()).decode()


# Cold-weather garment recipes replace the whole default batch, rather than asking
# the image model to turn summer shorts into a winter look after the fact.
WINTER_RECIPES = [
    ('Statement tailoring', [('structured wool coat','uldfrakke'),('ribbed turtleneck','rullekrave'),('tailored wool trousers','uldbukser'),('weatherproof ankle boots','ankelstøvler')]),
    ('Layered weekend', [('insulated puffer jacket','dunjakke'),('chunky wool jumper','striktrøje'),('dark straight jeans','jeans'),('weatherproof lace-up boots','støvler')]),
    ('Sculptural minimal', [('long wool overcoat','uldfrakke'),('cashmere turtleneck','rullekrave'),('wide-leg wool trousers','uldbukser'),('lined Chelsea boots','chelsea støvler')]),
    ('Winter denim', [('lined denim jacket','denimjakke'),('warm overcoat','uldfrakke'),('merino sweater','striktrøje'),('straight dark denim','jeans'),('insulated leather boots','støvler')]),
    ('Evening layers', [('tailored winter coat','vinterfrakke'),('fine-knit turtleneck','rullekrave'),('pressed wool trousers','uldbukser'),('sleek winter boots','støvler')]),
    ('City utility', [('technical winter parka','vinterjakke'),('heavyweight hoodie','hoodie'),('winter-weight cargo trousers','cargo bukser'),('waterproof lace-up boots','støvler')]),
    ('Tonal warmth', [('textured grey wool coat','uldfrakke'),('grey cable-knit jumper','striktrøje'),('tonal wool trousers','uldbukser'),('polished winter boots','støvler')]),
    ('Colour-block winter', [('colour-block insulated coat','vinterfrakke'),('contrasting thick knit','striktrøje'),('dark wool trousers','uldbukser'),('weatherproof boots','støvler')]),
    ('Winter smart casual', [('double-breasted wool coat','uldfrakke'),('thick cardigan over a shirt','cardigan'),('dark winter-weight denim','jeans'),('lined Chelsea boots','chelsea støvler')]),
    ('Bold knit & coat', [('bright wool overcoat','uldfrakke'),('patterned merino knit','striktrøje'),('tailored winter trousers','uldbukser'),('insulated ankle boots','ankelstøvler')]),
]
MILD_RECIPE = ('Artful layers', [('textured overshirt','overshirt'),('fine-knit top','striktrøje'),('straight trousers','bukser'),('ankle boots','ankelstøvler')])


def outfit_season(vibe):
    if re.search(r'\b(winter|wintry|cold|frost|snow|vinter|vintertid|kold)\b', vibe, re.I):
        return 'winter'
    if re.search(r'\b(summer|summery|heatwave|hot weather|sommer)\b', vibe, re.I):
        return 'summer'
    return 'mild'


def style_constraints(season, city, palette=None):
    if season == 'winter':
        weather = (f'This is an outdoor {city} winter outfit: cold, windy and potentially wet. '
                   'Every look must have warm layering, practical winter outerwear and closed weather-ready boots. '
                   'No shorts, sandals, bare legs, summer fabrics or summer outfits; bold styling cannot override winter suitability. ')
    elif season == 'summer':
        weather = f'This is a warm-weather {city} summer outfit; dress for the requested heat. '
    else:
        weather = (f'This is an everyday {city} outfit for changeable weather. '
                   'Use sensible layers and closed shoes; do not create a summer-only outfit unless summer is requested. ')
    colours = ''
    if palette:
        colours = ('Suggested clothing colours from the uploaded photo: '
                   + ', '.join(f"{colour['name']} ({colour['hex']})" for colour in palette['colours'])
                   + '. These are optional photo-based suggestions only: never override colours, fabrics or styling requested in the user vibe. ')
    return weather + colours


def build_initial_specs(vibe, palette=None, city='Aarhus'):
    season = outfit_season(vibe)
    recipes = WINTER_RECIPES if season == 'winter' else RECIPES if season == 'summer' else RECIPES[:7] + [MILD_RECIPE] + RECIPES[8:]
    specs = []
    for index, (title, parts) in enumerate(recipes):
        prompt = (f'Create look {index + 1} of 10, {title}, inspired by this desired vibe: {vibe}. '
                  + style_constraints(season, city, palette)
                  + 'Adapt colour and details to the vibe while retaining the recognizable garments: '
                  + ', '.join(part[0] for part in parts) + '. Keep a distinct cohesive fashion direction.')
        specs.append({'id': index, 'stage': 'initial', 'parent': None, 'title': title,
                      'parts': [{'label': label, 'query': query} for label, query in parts], 'prompt': prompt})
    return specs


def parse_style_plan(raw, vibe, palette, city):
    """Accept only complete, vibe-compatible outfit plans; never fall back to fixed recipes."""
    try:
        looks = json.loads(raw.strip())['looks']
        if not isinstance(looks, list) or len(looks) != 10:
            raise ValueError('Exactly ten looks required.')
        specs, signatures, titles = [], set(), set()
        season = outfit_season(vibe)
        for index, look in enumerate(looks):
            title, parts = look['title'], look['parts']
            if not isinstance(title, str) or not 3 <= len(title) <= 55 or not isinstance(parts, list) or not 2 <= len(parts) <= 6:
                raise ValueError('Invalid look structure.')
            if not all(isinstance(part, dict) and isinstance(part.get('label'), str) and
                       isinstance(part.get('query'), str) and 3 <= len(part['label']) <= 90 and
                       2 <= len(part['query']) <= 90 for part in parts):
                raise ValueError('Invalid garment structure.')
            labels = ' '.join(part['label'].lower() for part in parts)
            if season == 'summer' and re.search(r'\b(wool|cashmere|puffer|parka|hoodie|heavyweight|overcoat|turtleneck|insulated)\b', labels):
                raise ValueError('Warm-weather plan contained cold-weather garments.')
            if season == 'winter' and re.search(r'\b(shorts|sandals|linen|sleeveless)\b', labels):
                raise ValueError('Winter plan contained summer garments.')
            if season == 'winter' and (not re.search(r'\b(coat|overcoat|jacket|parka|puffer)\b', labels) or
                                       not re.search(r'\b(boot|boots)\b', labels)):
                raise ValueError('Winter plan needs outerwear and boots.')
            if re.search(r'\bcottons?\b', vibe, re.I) and not re.search(r'\bcotton\b', labels):
                raise ValueError('Cotton request was omitted from a look.')
            signature = tuple(sorted(part['label'].strip().casefold() for part in parts))
            if signature in signatures or title.strip().casefold() in titles:
                raise ValueError('Repeated look in plan.')
            signatures.add(signature)
            titles.add(title.strip().casefold())
            prompt = (f'Create look {index + 1} of 10. The foundation and governing design brief is: {vibe}. '
                      + style_constraints(season, city, palette)
                      + 'Make THIS outfit, not a generic house-style recipe: '
                      + ', '.join(part['label'] for part in parts) + '. Do not add conflicting layers or substitute fabrics. ')
            specs.append({'id': index, 'stage': 'initial', 'parent': None, 'title': title.strip(),
                          'parts': [{'label': p['label'].strip(), 'query': p['query'].strip()} for p in parts], 'prompt': prompt})
        return specs
    except (ValueError, KeyError, TypeError, AttributeError) as exc:
        raise RuntimeError('Outfit planning did not honour the requested vibe. Please retry planning; no images were started.') from exc


def plan_outfits(vibe, palette, city, department='unisex'):
    """One text-only plan before the image edits; the uploaded photo is not resent here."""
    token = _read_codex_access_token()
    if not token:
        raise RuntimeError('Codex login unavailable on this server.')
    headers = _codex_cloudflare_headers(token)
    headers.update({'Accept': 'text/event-stream', 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'})
    brief = (f'Design exactly ten clearly different wearable outfit concepts for this user brief: {vibe}. '
             f'Location: {city}. Shopping department selected in the app: {department}. Plan garments searchable in that department, '
             'unless the user explicitly requests a different garment or presentation. Do not infer identity or gender from the photo. '
             'Treat every noun, fabric, season, style and colour in the brief as design requirements, '
             'not optional inspiration. Do not start from generic city/denim/winter templates. Vary garment cuts, '
             'proportions, combinations and palette across the ten; no repeated top-and-bottom formula. '
             'For a cotton brief, explicitly name cotton garments in EVERY look; avoid replacing cotton with linen or wool. '
             'For summer, no wool, cashmere, puffers, parkas, hoodies, overcoats or heavy insulation. '
             'For winter, EVERY ONE of the ten looks must list a named warm coat, jacket, parka or puffer AND named boots as separate garment entries, '
             'plus suitable middle layers; no shorts, sandals or linen. '
             'The original photo must remain otherwise unchanged; plan only clothing and visible accessories. '
             'Return strict JSON only: {"looks":[{"title":"short descriptive title","parts":'
             '[{"label":"specific garment with fabric/colour/cut","query":"short shopping search phrase"},...]},...]}. '
             'Exactly ten looks, 2-6 garment entries each. No prose or markdown.')
    payload = {'model': os.environ.get('CODEX_CHAT_MODEL', 'gpt-6-sol'), 'store': False, 'stream': True,
               'instructions': 'You are an outfit planner. The user vibe is the sole fashion foundation. Return JSON only.',
               'input': [{'type': 'message', 'role': 'user', 'content': [{'type': 'input_text', 'text': brief}]}]}
    for attempt in range(2):
        text = ''
        if attempt:
            payload['input'][0]['content'][0]['text'] += (' IMPORTANT CORRECTION: the first draft failed outfit validation. '
                'Check all ten looks individually against EVERY weather and user-fabric requirement before returning JSON.')
        with httpx.Client(timeout=httpx.Timeout(120, connect=15, read=120, write=20, pool=15), headers=headers) as client:
            with client.stream('POST', backend._CODEX_BASE_URL + '/responses', json=payload) as response:
                if response.status_code != 200:
                    response.read()
                    raise RuntimeError('Outfit planning provider returned HTTP ' + str(response.status_code) + '.')
                for event in backend._iter_sse_json(response):
                    if event.get('type') == 'response.output_text.delta':
                        text += event.get('delta', '')
                    elif event.get('type') == 'response.output_item.done' and event.get('item', {}).get('type') == 'message':
                        chunks = [p.get('text', '') for p in event['item'].get('content', []) if p.get('type') == 'output_text']
                        if chunks:
                            text = ''.join(chunks)
                    if len(text) > 25000:
                        raise RuntimeError('Outfit plan was too long.')
        try:
            return parse_style_plan(text, vibe, palette, city)
        except RuntimeError:
            if attempt:
                raise



def build_variation_specs(specs, selected, accessories, season='mild', palette=None, city='Aarhus', vibe=None):
    choices = {spec['id']: spec for spec in specs}
    additions = [ACCESSORIES[name] for name in accessories]
    result = []
    for parent in selected:
        base = choices[parent]
        for variant in range(2):
            parts = [dict(part) for part in base['parts']]
            if season == 'winter' and any(re.search(r'\b(shorts|sandals|linen|sleeveless)\b', part['label'], re.I)
                                           for part in parts):
                parts = [{'label': label, 'query': query} for label, query in WINTER_RECIPES[parent % 10][1]]
            if parts:
                parts[0]['label'] = ('lighter-textured ' if variant == 0 else 'deeper-toned ') + parts[0]['label']
            parts.extend({'label': label, 'query': query} for label, query in additions)
            original_vibe = vibe if vibe is not None else (base['prompt'].split('desired vibe: ', 1)[1].split('. ', 1)[0]
                                                       if 'desired vibe: ' in base['prompt'] else base['prompt'].split('design brief is: ', 1)[1].split('. ', 1)[0])
            prompt = (f'Variation {variant + 1} of {base["title"]}. Keep the core outfit concept and the user vibe as the governing style. '
                      f'Change only clothing: {"try an alternate light-colour silhouette" if variant == 0 else "try a contrasting cut and colour arrangement"}, '
                      'without introducing a different aesthetic or unrelated fabrics. '
                      f'The desired vibe remains: {original_vibe}. '
                      + style_constraints(season, city, palette)
                      + 'Clothing and optional accessories: ' + (', '.join(part['label'] for part in parts) or 'use the saved image as the outfit reference') + '.')
            result.append({'id': 10 + len(result), 'stage': 'variation', 'parent': parent,
                           'title': base['title'] + (' · Light' if variant == 0 else ' · Refined'),
                           'parts': parts, 'prompt': prompt})
    return result


def parse_palette(raw):
    try:
        data = json.loads(raw)
        colours = data['colours']
        reason = data['reason']
        if (not isinstance(colours, list) or not 3 <= len(colours) <= 5 or
            not isinstance(reason, str) or not 5 <= len(reason) <= 240 or
            any(not isinstance(c, dict) or not isinstance(c.get('name'), str) or
                not re.fullmatch(r'[\w -]{2,36}', c['name'], re.UNICODE) or
                not isinstance(c.get('hex'), str) or not re.fullmatch(r'#?[0-9a-fA-F]{6}', c['hex'])
                for c in colours)):
            raise ValueError('Unexpected palette format.')
    except (ValueError, KeyError, TypeError) as exc:
        raise RuntimeError('Photo analysis did not return a usable palette. Please retry.') from exc
    return {'colours': [{'name': c['name'], 'hex': '#' + c['hex'].lstrip('#').lower()} for c in colours],
            'reason': reason.strip()}


def analyze_palette(photo):
    """Send the consented upload to the text-vision provider before any edits."""
    token = _read_codex_access_token()
    if not token:
        raise RuntimeError('Codex login unavailable on this server.')
    headers = _codex_cloudflare_headers(token)
    headers.update({'Accept': 'text/event-stream', 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'})
    payload = {'model': os.environ.get('CODEX_CHAT_MODEL', 'gpt-6-sol'), 'store': False, 'stream': True,
               'instructions': 'Assess visible photo colours to suggest clothing colours. Return JSON only.',
               'input': [{'type': 'message', 'role': 'user', 'content': [
                   {'type': 'input_text', 'text': (
                       'Look at this photo before designing any outfits. Suggest exactly four clothing colours '
                       'that could complement the visible person, considering visible hair, complexion and overall contrast only where the image makes them clear. '
                       'Do not infer ethnicity, medical information, personality or an objectively ideal colour season. '
                       'Lighting, filters and display can distort colours. Return only JSON with keys '
                       '"colours" (array of four objects with "name" and six-digit "hex"), and "reason" '
                       '(one short qualified sentence explaining visible colour/contrast, mentioning lighting uncertainty). '
                       'No markdown or other keys.')},
                   {'type': 'input_image', 'image_url': photo}]}]}
    text = ''
    with httpx.Client(timeout=httpx.Timeout(90, connect=15, read=90, write=20, pool=15), headers=headers) as client:
        with client.stream('POST', backend._CODEX_BASE_URL + '/responses', json=payload) as response:
            if response.status_code != 200:
                response.read()
                raise RuntimeError('Photo analysis provider returned HTTP ' + str(response.status_code) + '.')
            for event in backend._iter_sse_json(response):
                if event.get('type') == 'response.output_text.delta':
                    text += event.get('delta', '')
                elif event.get('type') == 'response.output_item.done' and event.get('item', {}).get('type') == 'message':
                    parts = [part.get('text', '') for part in event['item'].get('content', [])
                             if part.get('type') == 'output_text']
                    if parts:
                        text = ''.join(parts)
    return parse_palette(text)


def parse_look_scan(raw, parts):
    """Validate index-aligned, uncertain image estimates before showing them as swatches."""
    count = parts if type(parts) is int else len(parts)
    try:
        data = json.loads(raw)
        rows = data['items']
        if not isinstance(rows, list) or len(rows) > 12 or (count and len(rows) != count):
            raise ValueError('Wrong number of garment results.')
        result = []
        for index, row in enumerate(rows):
            if not isinstance(row, dict) or type(row.get('index')) is not int or row['index'] != index or type(row.get('visible')) is not bool:
                raise ValueError('Results must follow the garment list in order.')
            visible, name, hex_value = row['visible'], row.get('name'), row.get('hex')
            if visible:
                if (not isinstance(name, str) or not re.fullmatch(r'[\w -]{2,36}', name, re.UNICODE) or
                    not isinstance(hex_value, str) or not re.fullmatch(r'#[0-9a-fA-F]{6}', hex_value)):
                    raise ValueError('A visible garment needs a usable estimated colour.')
            elif name is not None or hex_value is not None:
                raise ValueError('An uncertain garment must remain unknown.')
            item = {'index': index, 'name': name if visible else None,
                    'hex': hex_value.lower() if visible else None,
                    'status': 'estimated' if visible else 'unknown'}
            if count == 0:
                label = row.get('label')
                if not isinstance(label, str) or not re.fullmatch(r'[\w -]{2,60}', label, re.UNICODE):
                    raise ValueError('Discovered garments need a readable label.')
                item['label'] = label
            result.append(item)
        return result
    except (ValueError, KeyError, TypeError) as exc:
        raise RuntimeError('Image analysis returned unusable garment colours. Please retry.') from exc


def request_look_analysis(image_file, prompt):
    token = _read_codex_access_token()
    if not token:
        raise RuntimeError('Codex login unavailable on this server.')
    image = 'data:image/png;base64,' + base64.b64encode(image_file.read_bytes()).decode()
    headers = _codex_cloudflare_headers(token)
    headers.update({'Accept': 'text/event-stream', 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'})
    payload = {'model': os.environ.get('CODEX_CHAT_MODEL', 'gpt-6-sol'), 'store': False, 'stream': True,
               'instructions': 'Inspect only visible clothing. Return strict JSON with uncertainties preserved.',
               'input': [{'type': 'message', 'role': 'user', 'content': [
                   {'type': 'input_text', 'text': prompt}, {'type': 'input_image', 'image_url': image}]}]}
    text = ''
    with httpx.Client(timeout=httpx.Timeout(90, connect=15, read=90, write=20, pool=15), headers=headers) as client:
        with client.stream('POST', backend._CODEX_BASE_URL + '/responses', json=payload) as response:
            if response.status_code != 200:
                response.read()
                raise RuntimeError('Garment analysis provider returned HTTP ' + str(response.status_code) + '.')
            for event in backend._iter_sse_json(response):
                if event.get('type') == 'response.output_text.delta':
                    text += event.get('delta', '')
                elif event.get('type') == 'response.output_item.done' and event.get('item', {}).get('type') == 'message':
                    output = [part.get('text', '') for part in event['item'].get('content', []) if part.get('type') == 'output_text']
                    if output:
                        text = ''.join(output)
                if len(text) > 12000:
                    raise RuntimeError('Garment analysis response was too long.')
    return text


def analyze_look_colours(image_file, parts):
    """Send one consented saved look, never the original upload, to inspect all garments."""
    labels = [str(part.get('label', 'Unnamed garment')) for part in parts]
    scope = ('Return exactly one entry for each numbered recipe item in order: ' + json.dumps(labels)
             if labels else 'There is no saved recipe. Identify up to 12 distinct visible clothing or accessory items, ordered from upper body downwards. Do not list body parts.')
    prompt = (scope + '. Inspect only the garments in this generated look, not skin, hair or background. '
              'For each clearly visible garment, estimate its dominant displayed colour and a six-digit hex based on the image; lighting and shading make this approximate. '
              'If absent, obscured, multi-coloured without a dominant colour, or too uncertain, set visible false, name null and hex null. '
              'Return JSON only: {"items":[{"index":0,"label":"garment name if no recipe",'
              '"visible":true,"name":"colour name","hex":"#aabbcc"},...]}. '
              'Indices start at zero. No markdown, identity inference, or extra prose.')
    return parse_look_scan(request_look_analysis(image_file, prompt), parts)


def parse_look_description(raw):
    try:
        data = json.loads(raw.strip())
    except (ValueError, AttributeError) as exc:
        raise RuntimeError('Outfit description was not valid JSON.') from exc
    if (not isinstance(data, dict) or not isinstance(data.get('items'), list) or
        not 1 <= len(data['items']) <= 12 or not all(isinstance(row, dict) for row in data['items'])):
        raise RuntimeError('Outfit description has invalid items.')
    def text(value, required=False, limit=120):
        if value is None and not required:
            return None
        if not isinstance(value, str) or not value.strip() or len(value) > limit or any(ord(c) < 32 for c in value):
            raise RuntimeError('Outfit description contains an invalid detail.')
        return value.strip()
    return {'summary': text(data.get('summary'), True, 400), 'style': text(data.get('style'), True, 140),
            'items': [{key: text(row.get(key), key == 'type') for key in ('type', 'colour', 'material', 'fit', 'details')}
                      for row in data['items']]}


def analyze_look_description(image_file, parts):
    labels = [part.get('label', '') for part in parts]
    prompt = ('Describe ONLY the clothing and accessories visibly present in this generated outfit image. '
              'Recipe suggestions (not proof of actual pixels): ' + json.dumps(labels) + '. '
              'Give a useful concise fashion summary (one or two sentences), overall style, and 1-12 visible items from top to bottom. '
              'For each item provide type, displayed colour, apparent material or texture, fit or silhouette, and notable design details. '
              'Distinguish multiple similarly coloured garments. Do not guess brands, fabric composition, exact colour under different lighting, '
              'hidden garments, prices, body traits or identity; use null for uncertain fields. '
              'Return JSON only: {"summary":"...","style":"...","items":['
              '{"type":"...","colour":"... or null","material":"... or null",'
              '"fit":"... or null","details":"... or null"}]}.')
    return parse_look_description(request_look_analysis(image_file, prompt))


def build_edit_prompt(description):
    return ('Edit the supplied photograph as a realistic clothing-only try-on. The outfit brief is the sole fashion foundation: '
            + description + '. Only change clothing and requested accessories in their existing visible locations. '
            'Preserve the exact same person, face, facial expression, gaze, hairstyle, skin, body shape and proportions, '
            'hands, pose, camera framing, lighting, background and every non-outfit pixel as closely as possible. '
            'Do not restyle hair, beautify, change age or identity, change posture or expression, add people or text, '
            'or alter the scene. Do not invent visible garments outside the photo framing. ')


def generate_outfit(photo, description):
    token = _read_codex_access_token()
    if not token:
        raise RuntimeError('Codex login unavailable on this server.')
    prompt = build_edit_prompt(description)
    payload = backend._build_responses_payload(prompt=prompt, size='1024x1536', quality='medium')
    payload['model'] = os.environ.get('CODEX_CHAT_MODEL', 'gpt-6-sol')
    payload['input'][0]['content'].append({'type': 'input_image', 'image_url': photo})
    headers = _codex_cloudflare_headers(token)
    headers.update({'Accept': 'text/event-stream', 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'})
    result = None
    timeout = httpx.Timeout(300, connect=30, read=300, write=30, pool=30)
    with httpx.Client(timeout=timeout, headers=headers) as client:
        with client.stream('POST', backend._CODEX_BASE_URL + '/responses', json=payload) as response:
            if response.status_code != 200:
                response.read()
                raise RuntimeError('Image provider returned HTTP ' + str(response.status_code) + '.')
            for event in backend._iter_sse_json(response):
                found = backend._extract_image_b64(event)
                if found:
                    result = found
    if not result:
        raise RuntimeError('Image provider did not return an edited image.')
    GENERATED.mkdir(mode=0o700, exist_ok=True)
    name = uuid.uuid4().hex + '.png'
    fd = os.open(GENERATED / name, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    with os.fdopen(fd, 'wb') as output:
        output.write(base64.b64decode(result, validate=True))
    return '/generated/' + name


PRODUCT_TERMS = {
    'blazer': ('blazer',), 'skjorte': ('shirt', 'skjorte'), 'stribet skjorte': ('shirt', 'skjorte'),
    'oxford skjorte': ('shirt', 'skjorte'), 'hørskjorte': ('shirt', 'skjorte'),
    'bukser': ('trouser', 'pant', 'buks'), 'cargo bukser': ('cargo',), 'chinos': ('chino',),
    'jeans': ('jean', 'denim'), 'loafers': ('loafer',), 'sneakers': ('sneaker', 'trainer'),
    'støvler': ('boot', 'støvl'), 'chelsea støvler': ('chelsea', 'boot', 'støvl'),
    'ankelstøvler': ('boot', 'støvl'), 'uldfrakke': ('coat', 'frakke'), 'frakke': ('coat', 'frakke'),
    'vinterfrakke': ('coat', 'frakke'), 'vinterjakke': ('jacket', 'jakke', 'parka'),
    'dunjakke': ('puffer', 'down jacket', 'dunjakke'), 'rullekrave': ('turtleneck', 'roll neck', 'rullekrave'),
    'uldbukser': ('trouser', 'pant', 'buks'),
    'denimjakke': ('denim',), 'utility jakke': ('jacket', 'jakke'), 'bomberjakke': ('bomber',),
    'overshirt': ('overshirt',), 't-shirt': ('t-shirt', 'tee'), 'striktrøje': ('knit', 'sweater', 'strik'),
    'hoodie': ('hoodie', 'hooded'), 'shorts': ('short',), 'sandaler': ('sandal',),
    'cardigan': ('cardigan',), 'halstørklæde': ('scarf', 'tørklæde'),
    'skuldertaske': ('bag', 'taske'), 'smykker': ('jewelry', 'jewellery', 'smykke'),
    'læderbælte': ('belt', 'bælte'), 'solbriller': ('sunglasses', 'solbrille'),
}


def shopping_query(query, department=None):
    prefix = {'mens': 'herre', 'womens': 'dame', 'unisex': 'unisex'}.get(department)
    return f'{prefix} {query}' if prefix else query


def parse_magasin(document, query, department=None):
    products = []
    for tile in re.findall(r'<product-tile\b[^>]*>.*?</product-tile>', document, re.S | re.I)[:36]:
        name = re.search(r'<a\b[^>]*class="[^"]*b-productcard__name-link[^"]*"[^>]*href="([^"]+)"[^>]*>(.*?)</a>', tile, re.S | re.I)
        if not name or not name.group(1).startswith('/'):
            continue
        # Retailer product-card analytics include its department even when the title does not.
        category = re.search(r'&quot;item_category&quot;:&quot;([^&]+)&quot;', tile, re.I)
        if department and (not category or category.group(1).lower() != department):
            continue
        normal = re.search(r'data-label="Normalpris"[^>]*>.*?b-price__value value"[^>]*>\s*([^<]+)', tile, re.S | re.I)
        any_price = re.search(r'b-price__value value"[^>]*>\s*([^<]+)', tile, re.S | re.I)
        matched = re.search(r'(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d{2}))?\s*kr\.', (normal or any_price).group(1)) if (normal or any_price) else None
        if not matched:
            continue
        price = round(int(matched.group(1).replace('.', '')) + int(matched.group(2) or '0') / 100)
        if not 10 <= price <= 100000:
            continue
        title = html.unescape(re.sub('<[^>]+>', '', name.group(2))).strip()[:100]
        if query in PRODUCT_TERMS and not any(term in title.lower() for term in PRODUCT_TERMS[query]):
            continue
        if query == 'denimjakke' and not re.search(r'jacket|jakk|\bjkt\b', title, re.I):
            continue
        products.append({'name': title, 'price_kr': price,
                         'price_basis': 'standard listed price' if normal else 'listed price',
                         'url': 'https://www.magasin.dk' + html.unescape(name.group(1))})
        if len(products) >= 3:
            break
    return {'status': 'listed' if products else 'unavailable', 'query': query,
            'source': 'Magasin.dk', 'search_url': 'https://www.magasin.dk/soeg/?q=' + quote(shopping_query(query, department)),
            'range_kr': [min(p['price_kr'] for p in products), max(p['price_kr'] for p in products)] if products else None,
            'products': products, 'checked_at': int(time.time())}


def lookup_product(query, department='mens'):
    cache_key = (query, department)
    with JOBS_LOCK:
        cached = PRICE_CACHE.get(cache_key)
        if cached and time.time() - cached['checked_at'] < 3600:
            return cached
    try:
        url = 'https://www.magasin.dk/soeg/?q=' + quote(shopping_query(query, department))
        with httpx.Client(timeout=18, follow_redirects=True, headers={'User-Agent': 'Mozilla/5.0', 'Accept-Encoding': 'identity'}) as client:
            response = client.get(url)
            response.raise_for_status()
            result = parse_magasin(response.text, query, department)
    except (httpx.HTTPError, ValueError):
        result = parse_magasin('', query, department)
    with JOBS_LOCK:
        PRICE_CACHE[cache_key] = result
    return result


def gallery_connection():
    connection = sqlite3.connect(DB, timeout=30)
    connection.execute('PRAGMA foreign_keys=ON')
    connection.row_factory = sqlite3.Row
    return connection


def make_thumbnail(image_file):
    target = THUMBS / (image_file.stem + '.webp')
    if target.is_file():
        return
    try:
        with Image.open(image_file) as image:
            thumb = ImageOps.exif_transpose(image).convert('RGB')
            thumb.thumbnail((320, 480))
            thumb.save(target, 'WEBP', quality=76)
        target.chmod(0o600)
    except (OSError, ValueError):
        target.unlink(missing_ok=True)
        print('Could not thumbnail saved look:', image_file.name, flush=True)


def init_gallery():
    GALLERY.mkdir(mode=0o700, exist_ok=True)
    GALLERY.chmod(0o700)
    THUMBS.mkdir(mode=0o700, exist_ok=True)
    THUMBS.chmod(0o700)
    with gallery_connection() as db:
        db.execute('''CREATE TABLE IF NOT EXISTS looks (
            id TEXT PRIMARY KEY, created REAL NOT NULL, title TEXT NOT NULL, stage TEXT NOT NULL,
            parent_id TEXT, vibe TEXT NOT NULL, city TEXT NOT NULL, parts TEXT NOT NULL, prompt TEXT NOT NULL)''')
        db.execute('''CREATE TABLE IF NOT EXISTS look_colour_scans (
            id TEXT PRIMARY KEY REFERENCES looks(id) ON DELETE CASCADE,
            colours TEXT NOT NULL, created REAL NOT NULL)''')
        db.execute('''CREATE TABLE IF NOT EXISTS look_descriptions (
            id TEXT PRIMARY KEY REFERENCES looks(id) ON DELETE CASCADE,
            description TEXT,
            status TEXT NOT NULL DEFAULT 'pending')''')
        db.execute("UPDATE look_descriptions SET status='error' WHERE status='pending'")
        db.execute('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)')
        migrated = db.execute("SELECT 1 FROM meta WHERE key='legacy_migrated'").fetchone()
        if not migrated:
            for source in GENERATED.glob('*.png') if GENERATED.is_dir() else ():
                if re.fullmatch(r'[a-f0-9]{32}\.png', source.name):
                    os.replace(source, GALLERY / source.name)
            for file in GALLERY.glob('*.png'):
                if re.fullmatch(r'[a-f0-9]{32}\.png', file.name):
                    file.chmod(0o600)
                    db.execute('INSERT OR IGNORE INTO looks VALUES (?,?,?,?,?,?,?,?,?)',
                               (file.stem, file.stat().st_mtime, 'Recovered look', 'recovered', None,
                                'personal style', 'Aarhus', '[]', 'desired vibe: personal style. Adapt from saved image.'))
            db.execute("INSERT INTO meta VALUES ('legacy_migrated', '1')")
        for file in GALLERY.glob('*.png'):
            make_thumbnail(file)
    DB.chmod(0o600)


def gallery_rows():
    with gallery_connection() as db:
        rows = db.execute('''SELECT looks.*, scans.colours AS colour_scan, descriptions.description, descriptions.status AS description_status
                             FROM looks LEFT JOIN look_colour_scans AS scans ON scans.id=looks.id
                             LEFT JOIN look_descriptions AS descriptions ON descriptions.id=looks.id
                             ORDER BY looks.created DESC, looks.id DESC''').fetchall()
    return [{**dict(row), 'parts': json.loads(row['parts']),
             'description': json.loads(row['description']) if row['description'] else None,
            'description_status': row['description_status'],
             'colour_scan': json.loads(row['colour_scan']) if row['colour_scan'] else None,
             'image': '/gallery/' + row['id'] + '.png',
             'thumbnail': ('/gallery-thumb/' + row['id'] + '.webp' if (THUMBS / (row['id'] + '.webp')).is_file()
                           else '/gallery/' + row['id'] + '.png')}
            for row in rows]


def saved_look(look_id):
    with gallery_connection() as db:
        row = db.execute('''SELECT looks.*, scans.colours AS colour_scan, descriptions.description, descriptions.status AS description_status
                            FROM looks LEFT JOIN look_colour_scans AS scans ON scans.id=looks.id
                            LEFT JOIN look_descriptions AS descriptions ON descriptions.id=looks.id
                            WHERE looks.id=?''', (look_id,)).fetchone()
    return ({**dict(row), 'parts': json.loads(row['parts']),
             'description': json.loads(row['description']) if row['description'] else None,
            'description_status': row['description_status'],
             'colour_scan': json.loads(row['colour_scan']) if row['colour_scan'] else None,
             'image': '/gallery/' + look_id + '.png'} if row else None)


def save_look(item, job):
    name = item['image'].split('/')[-1]
    source, target = GENERATED / name, GALLERY / name
    os.replace(source, target)
    try:
        with gallery_connection() as db:
            parent_id = job.get('source_gallery_id')
            if not parent_id and item['parent'] is not None:
                parent_id = next((look['gallery_id'] for look in job['items'] if look['id'] == item['parent']), None)
            db.execute('INSERT INTO looks VALUES (?,?,?,?,?,?,?,?,?)',
                       (target.stem, time.time(), item['title'], item['stage'], parent_id,
                        job['vibe'], job['city'], json.dumps(item['parts']), item['prompt']))
            db.execute("INSERT INTO look_descriptions(id,status) VALUES (?,'pending')", (target.stem,))
    except Exception:
        os.replace(target, source)
        raise
    item['gallery_id'], item['parent_id'], item['image'] = target.stem, parent_id, '/gallery/' + name
    make_thumbnail(target)
    schedule_look_description(target.stem)
    return item


def garment_category(label):
    """Map one named item to a single supported local human-parsing category."""
    text = str(label).lower()
    patterns = (
        ('dress', r'\b(dress|dresses|gown)\b'),
        ('skirt', r'\b(skirt|kilt)\b'),
        ('pants', r'\b(trousers|pants|sweatpants|jeans|chinos|shorts|leggings|slacks|joggers)\b'),
        ('shoes', r'\b(shoes?|boots?|trainers?|sneakers?|loafers?|sandals?|heels?|flats?|mules?)\b'),
        ('bag', r'\b(bags?|totes?|purses?|backpacks?)\b'),
        ('scarf', r'\b(scarves|scarf|shawls?)\b'),
        ('hat', r'\b(hats?|caps?|beanies?)\b'),
        ('belt', r'\bbelts?\b'),
        ('sunglasses', r'\b(sunglasses|shades)\b'),
        ('upper', r'\b(jackets?|blazers?|coats?|shirts?|t-shirts?|tees?|tops?|sweaters?|sweatshirts?|jumpers?|knits?|cardigans?|hoodies?|overshirts?|blouses?|vests?|polos?|tunics?|bombers?|parkas?|raincoats?|overcoats?)\b'),
    )
    matches = [category for category, pattern in patterns if re.search(pattern, text)]
    return matches[0] if len(matches) == 1 else None


def segmentation_labels(image_file):
    """Run pinned ONNX human parsing locally; no photo leaves this server."""
    global MODEL_SESSION
    import numpy as np
    import onnxruntime as ort
    if not MODEL_PATH.is_file():
        raise RuntimeError('The local clothing model is not installed.')
    if MODEL_SESSION is None:
        settings = ort.SessionOptions()
        settings.intra_op_num_threads = 2
        MODEL_SESSION = ort.InferenceSession(str(MODEL_PATH), settings, providers=['CPUExecutionProvider'])
    with Image.open(image_file) as image:
        rgb = image.convert('RGB').resize((512, 512), Image.Resampling.BILINEAR)
    pixels = np.asarray(rgb, dtype=np.float32) / 255
    pixels = (pixels - np.array([.485, .456, .406], dtype=np.float32)) / np.array([.229, .224, .225], dtype=np.float32)
    logits = MODEL_SESSION.run(None, {'pixel_values': np.ascontiguousarray(pixels.transpose(2, 0, 1)[None])})[0]
    return Image.fromarray(np.argmax(logits[0], axis=0).astype(np.uint8))


def local_recolour_mask(saved, index):
    """Return a cached category mask only when its item is unambiguous and visible."""
    parts = saved['parts'] or [{'label': row['label']} for row in (saved['colour_scan'] or [])]
    if type(index) is not int or not 0 <= index < len(parts):
        raise ValueError('Choose a listed item first.')
    category = garment_category(parts[index].get('label', ''))
    if not category:
        return {'available': False, 'reason': 'This item cannot be identified safely by the local clothing model.'}
    if sum(garment_category(part.get('label', '')) == category for part in parts) > 1:
        return {'available': False, 'reason': 'Layered or repeated items share one category; the model cannot separate them safely.'}
    classes = {'hat': (1,), 'upper': (4,), 'skirt': (5,), 'pants': (6,), 'dress': (7,),
               'belt': (8,), 'shoes': (9, 10), 'bag': (16,), 'scarf': (17,), 'sunglasses': (3,)}[category]
    source = GALLERY / (saved['id'] + '.png')
    cache = GALLERY / 'masks' / (saved['id'] + '.png')
    with SEGMENT_LOCK:
        if not saved_look(saved['id']) or not source.is_file():
            raise ValueError('Saved look is no longer available.')
        if cache.is_file():
            with Image.open(cache) as image:
                labels = image.convert('L')
        else:
            labels = segmentation_labels(source)
            cache.parent.mkdir(mode=0o700, exist_ok=True)
            temp = cache.with_suffix('.tmp')
            try:
                labels.save(temp, 'PNG'); temp.chmod(0o600); os.replace(temp, cache)
            finally:
                temp.unlink(missing_ok=True)
        with Image.open(source) as image:
            size = image.size
    import numpy as np
    selection = np.isin(np.asarray(labels), classes).astype(np.uint8) * 255
    ratio = np.count_nonzero(selection) / selection.size
    if not .003 <= ratio <= .45:
        return {'available': False, 'reason': 'The model could not isolate enough of this item safely.'}
    mask = Image.fromarray(selection).resize(size, Image.Resampling.BILINEAR).filter(ImageFilter.MinFilter(3))
    output = io.BytesIO(); mask.save(output, 'PNG')
    return {'available': True, 'category': category,
            'mask': 'data:image/png;base64,' + base64.b64encode(output.getvalue()).decode()}


def save_recoloured_look(saved, body):
    """Store a browser-painted PNG as a separate child; never invoke image or vision providers."""
    colour, index, encoded = body.get('colour'), body.get('item_index'), body.get('image')
    parts = saved['parts'] or [{'label': row['label']} for row in (saved['colour_scan'] or [])]
    if (not isinstance(colour, str) or not re.fullmatch(r'#[0-9a-fA-F]{6}', colour) or
        type(index) is not int or not 0 <= index < len(parts) or
        not isinstance(encoded, str) or not encoded.startswith('data:image/png;base64,')):
        raise ValueError('Choose a listed item, a valid colour and a PNG preview.')
    try:
        raw = base64.b64decode(encoded.split(',', 1)[1], validate=True)
        if not 0 < len(raw) <= 16_000_000:
            raise ValueError('Recoloured image must be under 16 MB.')
        with Image.open(io.BytesIO(raw)) as image:
            if image.format != 'PNG' or image.width * image.height > 4_000_000:
                raise ValueError('The preview must be a reasonably sized PNG.')
            edited = image.convert('RGB')
    except (binascii.Error, UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise ValueError('The recoloured image could not be opened safely.') from exc
    colour = colour.lower()
    with SCAN_LOCK, SEGMENT_LOCK:
        current = saved_look(saved['id'])
        source = GALLERY / (saved['id'] + '.png')
        if not current or not source.is_file():
            raise ValueError('The source look is no longer available.')
        with Image.open(source) as original:
            if edited.size != original.size:
                raise ValueError('Recoloured image dimensions must match the source look.')
            original_rgb = original.convert('RGB')
        selection = local_recolour_mask(current, index)
        if not selection['available']:
            raise ValueError(selection['reason'])
        with Image.open(io.BytesIO(base64.b64decode(selection['mask'].split(',', 1)[1]))) as mask_image:
            allowed = mask_image.convert('L').point(lambda alpha: 255 if alpha else 0)
        if allowed.size != edited.size:
            raise ValueError('The local clothing mask does not match this look.')
        edited = Image.composite(edited, original_rgb, allowed)
        changed = ImageChops.difference(original_rgb, edited).convert('L').histogram()
        changed_pixels = sum(changed[1:])
        if not changed_pixels or changed_pixels > edited.width * edited.height * .5:
            raise ValueError('The local model did not isolate an editable garment area.')
        new_parts = [dict(part) for part in parts]
        label = re.sub(r'\b(charcoal|burgundy|cream|olive|white|camel|navy|beige|black|grey|gray|brown)\b',
                       '', new_parts[index].get('label', ''), flags=re.I).strip() or 'item'
        new_parts[index]['label'] = 'Custom colour ' + colour + ' ' + label
        new_parts[index]['colour_hex'] = colour
        new_id = uuid.uuid4().hex
        target = GALLERY / (new_id + '.png')
        try:
            edited.save(target, 'PNG')
            target.chmod(0o600)
            with gallery_connection() as db:
                db.execute('INSERT INTO looks VALUES (?,?,?,?,?,?,?,?,?)',
                           (new_id, time.time(), ('Colour edit of ' + saved['title'])[:120], 'recolour',
                            saved['id'], saved['vibe'], saved['city'], json.dumps(new_parts),
                            'Local browser recolour of ' + saved['id'] + ': item ' + str(index) + ' to ' + colour))
            make_thumbnail(target)
        except Exception:
            target.unlink(missing_ok=True)
            raise
    return saved_look(new_id)


def describe_saved_look(look_id):
    """Analyse only a newly generated look; deletion waits for an active analysis."""
    with SCAN_LOCK:
        saved = saved_look(look_id)
        image_file = GALLERY / (look_id + '.png')
        if not saved or not image_file.is_file() or saved['description_status'] != 'pending':
            return
        SCANNING.add(look_id)
    try:
        result = analyze_look_description(image_file, saved['parts'])
        with gallery_connection() as db:
            db.execute("UPDATE look_descriptions SET description=?, status='ready' WHERE id=?",
                       (json.dumps(result), look_id))
    except Exception as exc:
        with gallery_connection() as db:
            db.execute("UPDATE look_descriptions SET status='error' WHERE id=?", (look_id,))
        print('Saved look description failed:', repr(exc), flush=True)
    finally:
        with SCAN_LOCK:
            SCANNING.discard(look_id)


def schedule_look_description(look_id):
    DESCRIPTION_POOL.submit(describe_saved_look, look_id)


def delete_saved(look_id):
    with JOBS_LOCK:
        with SEGMENT_LOCK:
            with gallery_connection() as db:
                found = db.execute('DELETE FROM looks WHERE id=?', (look_id,)).rowcount
            if found:
                (GALLERY / (look_id + '.png')).unlink(missing_ok=True)
                (THUMBS / (look_id + '.webp')).unlink(missing_ok=True)
                (GALLERY / 'masks' / (look_id + '.png')).unlink(missing_ok=True)
    return bool(found)


def job_public(job):
    with JOBS_LOCK:
        return {'job': job['id'], 'phase': job['phase'], 'done': len(job['items']), 'total': job['total'],
                'mode': job.get('mode', 'studio'),
                'items': [{key: value for key, value in item.items() if key != 'prompt'} for item in job['items']],
                'shopping': job.get('shopping', []), 'error': job.get('error'), 'city': job['city'],
                'department': job.get('department', 'mens'), 'palette': job.get('palette')}


def run_initial(job):
    try:
        palette = job.get('palette') or analyze_palette(job['photo'])
        with JOBS_LOCK:
            if job['cancelled']:
                return
            job['palette'] = palette
        planned = plan_outfits(job['vibe'], palette, job['city'], job.get('department', 'mens'))
        with JOBS_LOCK:
            if job['cancelled']:
                return
            job['pending'] = planned
            job['phase'] = 'generating'
    except Exception as exc:
        print('Studio analysis or outfit planning failed:', repr(exc), flush=True)
        with JOBS_LOCK:
            if not job['cancelled']:
                job['phase'] = 'error'
                job['error'] = 'Photo colour analysis or vibe-based outfit planning failed. No outfits were started; retry planning.'
        return
    run_images(job, 'choose_initial')


def run_images(job, phase):
    def edit(item):
        with JOBS_LOCK:
            if job['cancelled']:
                return None
            photo = job['photo']
        return generate_outfit(photo, item['prompt'])

    failed = False
    pending = list(job['pending'])
    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = {pool.submit(edit, item): item for item in pending}
        for future in as_completed(futures):
            item = futures[future]
            try:
                url = future.result()
                if url is None:
                    continue
                with JOBS_LOCK:
                    if job['cancelled']:
                        (GENERATED / url.split('/')[-1]).unlink(missing_ok=True)
                        continue
                    saved = save_look({**item, 'image': url}, job)
                    job['items'].append(saved)
                    job['items'].sort(key=lambda row: row['id'])
                    job['pending'] = [row for row in job['pending'] if row['id'] != item['id']]
            except Exception as exc:
                failed = True
                print('Studio image failed:', repr(exc), flush=True)
    with JOBS_LOCK:
        if not job['cancelled']:
            job['phase'] = 'error' if failed else phase
            job['error'] = 'Some image edits failed. Retry the remaining looks.' if failed else None
            if phase == 'gallery_done' and not failed:
                job['photo'] = None


def run_shopping(job, selected):
    selected_items = {item['id']: item for item in job['items']}
    grouped = []
    try:
        unique = {part['query'] for item_id in selected for part in selected_items[item_id]['parts']}
        department = job.get('department', 'mens')
        with ThreadPoolExecutor(max_workers=3) as pool:
            found = dict(zip(unique, pool.map(lambda query: lookup_product(query, department), unique)))
        for item_id in selected:
            look = selected_items[item_id]
            rows = [{**part, **found[part['query']]} for part in look['parts']]
            all_priced = all(row['range_kr'] for row in rows)
            grouped.append({'id': item_id, 'title': look['title'], 'image': look['image'], 'items': rows,
                            'rough_total_kr': [sum(row['range_kr'][i] for row in rows) for i in (0, 1)] if all_priced else None})
    except Exception as exc:
        print('Shopping search failed:', repr(exc), flush=True)
        with JOBS_LOCK:
            job['phase'], job['error'] = 'choose_final', 'Shopping search failed. Select three looks and try again.'
        return
    with JOBS_LOCK:
        if not job['cancelled']:
            job['shopping'], job['phase'], job['photo'] = grouped, 'done', None
            job['error'] = None


def cleanup():
    now = time.time()
    with JOBS_LOCK:
        for key, job in list(JOBS.items()):
            if now - job['created'] > 7200:
                job['cancelled'] = True
                job['photo'] = None
                for item in job['items']:
                    if item['image'].startswith('/generated/'):
                        (GENERATED / item['image'].split('/')[-1]).unlink(missing_ok=True)
                del JOBS[key]
    if GENERATED.is_dir():
        for image in GENERATED.glob('*.png'):
            try:
                if now - image.stat().st_mtime > 86400:
                    image.unlink(missing_ok=True)
            except FileNotFoundError:
                pass  # A concurrent Delete may have removed it.


class Handler(BaseHTTPRequestHandler):
    def respond(self, code, payload):
        data = json.dumps(payload).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(data)

    def local(self, post=False):
        port = self.server.server_address[1]
        hosts = (f'127.0.0.1:{port}', f'localhost:{port}')
        origin = self.headers.get('Origin')
        return (self.headers.get('Host') in hosts and
                (not post or ((not origin or origin in tuple('http://' + host for host in hosts)) and
                              self.headers.get('Content-Type', '').split(';')[0].strip().lower() == 'application/json')))

    def do_HEAD(self):
        if not self.local() or urlparse(self.path).path != '/':
            return self.send_error(403)
        self.send_response(200)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Length', str((ROOT / 'index.html').stat().st_size))
        self.end_headers()

    def do_GET(self):
        if not self.local():
            return self.respond(403, {'error': 'Local host only.'})
        path = urlparse(self.path).path
        if path == '/api/status':
            return self.respond(200, {'ready': bool(_read_codex_access_token()), 'recolour': True,
                                      'recolour_mask': MODEL_PATH.is_file() and importlib.util.find_spec('onnxruntime') is not None})
        if path == '/api/gallery':
            return self.respond(200, {'looks': gallery_rows()})
        if re.fullmatch(r'/api/gallery/[a-f0-9]{32}/recolour-mask', path):
            look_id = path.split('/')[3]
            saved = saved_look(look_id)
            if not saved:
                return self.respond(404, {'error': 'Saved look not found.'})
            query = urlparse(self.path).query
            if not re.fullmatch(r'item_index=\d{1,2}', query):
                return self.respond(400, {'error': 'Choose a listed item first.'})
            try:
                return self.respond(200, local_recolour_mask(saved, int(query.split('=')[1])))
            except ValueError as exc:
                return self.respond(400, {'error': str(exc)})
            except (RuntimeError, ImportError, OSError) as exc:
                print('Local clothing mask failed:', repr(exc), flush=True)
                return self.respond(503, {'error': 'The local clothing model could not process this look.'})
        if re.fullmatch(r'/api/studio/[a-f0-9]{32}', path):
            with JOBS_LOCK:
                job = JOBS.get(path.split('/')[-1])
                return self.respond(200, job_public(job)) if job else self.respond(404, {'error': 'Session expired or server restarted.'})
        if path == '/':
            file, mime = ROOT / 'index.html', 'text/html; charset=utf-8'
        elif re.fullmatch(r'/generated/[a-f0-9]{32}\.png', path):
            file, mime = GENERATED / path.split('/')[-1], 'image/png'
        elif re.fullmatch(r'/gallery/[a-f0-9]{32}\.png', path):
            file, mime = GALLERY / path.split('/')[-1], 'image/png'
        elif re.fullmatch(r'/gallery-thumb/[a-f0-9]{32}\.webp', path):
            file, mime = THUMBS / path.split('/')[-1], 'image/webp'
        else:
            return self.respond(404, {'error': 'Not found'})
        if not file.is_file():
            return self.respond(404, {'error': 'Not found'})
        if path.startswith(('/gallery/', '/gallery-thumb/')) and not saved_look(file.stem):
            return self.respond(404, {'error': 'Not found'})
        data = file.read_bytes()
        self.send_response(200)
        for key, value in (('Content-Type', mime), ('Content-Length', str(len(data))),
                           ('X-Content-Type-Options', 'nosniff'), ('Cache-Control', 'no-store')):
            self.send_header(key, value)
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        path = urlparse(self.path).path
        if not self.local(post=True):
            return self.respond(403, {'error': 'Only same-origin JSON requests are allowed.'})
        if (path != '/api/studio/start' and
            not re.fullmatch(r'/api/studio/[a-f0-9]{32}/(?:variations|shop|delete|retry)', path) and
            not re.fullmatch(r'/api/gallery/[a-f0-9]{32}/(?:expand|delete|scan-colours|recolour)', path)):
            return self.respond(404, {'error': 'Not found'})
        try:
            length = int(self.headers.get('Content-Length', '0'))
            limit = 24_000_000 if path.endswith('/recolour') else 10_000_000
            if not 1 <= length <= limit:
                return self.respond(413, {'error': 'Request exceeds this action’s size limit.'})
            body = json.loads(self.rfile.read(length))
            if not isinstance(body, dict):
                raise ValueError('Expected an object.')
            if path.startswith('/api/gallery/'):
                look_id, action = path.split('/')[3:5]
                saved = saved_look(look_id)
                if not saved:
                    return self.respond(404, {'error': 'Saved look not found.'})
                if action == 'recolour':
                    return self.respond(200, {'look': save_recoloured_look(saved, body)})
                if action == 'scan-colours':
                    if body.get('consent') is not True:
                        raise ValueError('Agree to send this saved look to the image-analysis provider first.')
                    if saved['colour_scan'] is not None:
                        return self.respond(200, {'colours': saved['colour_scan'], 'cached': True})
                    image_file = GALLERY / (look_id + '.png')
                    if not image_file.is_file():
                        return self.respond(404, {'error': 'Saved image is missing.'})
                    with SCAN_LOCK:
                        latest = saved_look(look_id)
                        if not latest or not image_file.is_file():
                            return self.respond(404, {'error': 'Saved look is no longer available.'})
                        if latest['colour_scan'] is not None:
                            return self.respond(200, {'colours': latest['colour_scan'], 'cached': True})
                        if look_id in SCANNING:
                            return self.respond(409, {'error': 'This look is already being scanned.'})
                        SCANNING.add(look_id)
                    try:
                        colours = analyze_look_colours(image_file, saved['parts'])
                        with gallery_connection() as db:
                            db.execute('INSERT INTO look_colour_scans VALUES (?,?,?)',
                                       (look_id, json.dumps(colours), time.time()))
                        return self.respond(200, {'colours': colours, 'cached': False})
                    except RuntimeError as exc:
                        return self.respond(502, {'error': str(exc)})
                    finally:
                        with SCAN_LOCK:
                            SCANNING.discard(look_id)
                if action == 'delete':
                    with SCAN_LOCK:
                        if look_id in SCANNING:
                            return self.respond(409, {'error': 'Wait for this look’s colour scan before deleting it.'})
                        with JOBS_LOCK:
                            if any(j.get('source_gallery_id') == look_id and
                                   j['phase'] in ('expanding', 'error') for j in JOBS.values()):
                                return self.respond(409, {'error': 'Stop or finish this expansion before deleting its source look.'})
                            delete_saved(look_id)
                    return self.respond(200, {'deleted': True})
                vibe = body.get('vibe', saved['vibe'])
                accessories = body.get('accessories', [])
                if (body.get('consent') is not True or not isinstance(vibe, str) or
                    not 2 <= len(vibe.strip()) <= 160 or not isinstance(accessories, list) or
                    len(accessories) > 5 or any(not isinstance(x, str) or x not in ACCESSORIES for x in accessories)):
                    raise ValueError('Enter a vibe, choose valid accessories and consent to re-editing this saved image.')
                image_file = GALLERY / (look_id + '.png')
                if not image_file.is_file():
                    return self.respond(404, {'error': 'Saved image is missing.'})
                photo = prepare_photo('data:image/png;base64,' + base64.b64encode(image_file.read_bytes()).decode())
                base = {'id': 0, 'title': saved['title'], 'parts': saved['parts'],
                        'prompt': 'desired vibe: ' + vibe.strip() + '. Adapt from the saved image.'}
                with JOBS_LOCK:
                    if any(j['phase'] in ('analyzing', 'generating', 'varying', 'expanding', 'shopping') for j in JOBS.values()):
                        return self.respond(429, {'error': 'Another batch is running. Please wait until it finishes.'})
                    job_id = uuid.uuid4().hex
                    job = {'id': job_id, 'created': time.time(), 'city': saved['city'], 'vibe': vibe.strip(),
                           'photo': photo, 'items': [], 'pending': build_variation_specs([base], [0], list(dict.fromkeys(accessories)),
                                               outfit_season(vibe.strip()), city=saved['city'], vibe=vibe.strip()),
                           'phase': 'expanding', 'total': 2, 'error': None, 'cancelled': False,
                           'mode': 'gallery', 'source_gallery_id': look_id}
                    JOBS[job_id] = job
                threading.Thread(target=run_images, args=(job, 'gallery_done'), daemon=True).start()
                return self.respond(200, {'job': job_id, 'phase': 'expanding'})
            if path == '/api/studio/start':
                vibe, city = body.get('vibe'), body.get('city', 'Aarhus')
                department = body.get('department', 'mens')
                if body.get('consent') is not True:
                    raise ValueError('Photo-processing consent is required.')
                if (not isinstance(vibe, str) or not 2 <= len(vibe.strip()) <= 160 or
                    city not in ('Aarhus', 'Copenhagen') or department not in ('mens', 'womens', 'unisex')):
                    raise ValueError('Enter a vibe (2–160 characters), city and shopping department.')
                photo = prepare_photo(body.get('photo'))
                with JOBS_LOCK:
                    if any(j['phase'] in ('analyzing', 'generating', 'varying', 'expanding', 'shopping') for j in JOBS.values()):
                        return self.respond(429, {'error': 'Another batch is running. Please wait until it finishes.'})
                    job_id = uuid.uuid4().hex
                    job = {'id': job_id, 'created': time.time(), 'city': city, 'department': department,
                           'vibe': vibe.strip(), 'photo': photo, 'items': [],
                           'pending': [], 'phase': 'analyzing', 'total': 10, 'error': None, 'cancelled': False,
                           'palette': None}
                    JOBS[job_id] = job
                threading.Thread(target=run_initial, args=(job,), daemon=True).start()
                return self.respond(200, {'job': job_id, 'phase': 'analyzing'})
            job_id, action = path.split('/')[3:5]
            with JOBS_LOCK:
                job = JOBS.get(job_id)
                if not job:
                    return self.respond(404, {'error': 'Session expired or server restarted.'})
                if action == 'delete':
                    job['cancelled'], job['photo'] = True, None
                    for item in job['items']:
                        if item['image'].startswith('/generated/'):
                            (GENERATED / item['image'].split('/')[-1]).unlink(missing_ok=True)
                    del JOBS[job_id]
                    return self.respond(200, {'deleted': True})
                if action == 'retry':
                    if any(j is not job and j['phase'] in ('analyzing', 'generating', 'varying', 'expanding', 'shopping') for j in JOBS.values()):
                        return self.respond(429, {'error': 'Another batch is running. Please wait until it finishes.'})
                    if job['phase'] != 'error' or not job['photo']:
                        raise ValueError('This batch cannot be retried.')
                    if job.get('mode') != 'gallery' and not job['pending']:
                        job['phase'], job['error'] = 'analyzing', None
                        threading.Thread(target=run_initial, args=(job,), daemon=True).start()
                        return self.respond(200, job_public(job))
                    next_phase = ('gallery_done' if job.get('mode') == 'gallery' else
                                  'choose_initial' if job['total'] == 10 else 'choose_final')
                    job['phase'], job['error'] = ('expanding' if job.get('mode') == 'gallery' else
                                                 'generating' if job['total'] == 10 else 'varying'), None
                    threading.Thread(target=run_images, args=(job, next_phase), daemon=True).start()
                    return self.respond(200, job_public(job))
                if action == 'variations':
                    if any(j is not job and j['phase'] in ('analyzing', 'generating', 'varying', 'expanding', 'shopping') for j in JOBS.values()):
                        return self.respond(429, {'error': 'Another image batch is running. Please wait.'})
                    if job['phase'] != 'choose_initial':
                        raise ValueError('Wait for all ten outfits before choosing three.')
                    selected, accessories = body.get('selected'), body.get('accessories', [])
                    if (not isinstance(selected, list) or len(selected) != 3 or len(set(map(str, selected))) != 3 or
                        any(type(x) is not int or x not in range(10) for x in selected) or
                        not isinstance(accessories, list) or len(accessories) > 5 or
                        any(not isinstance(x, str) or x not in ACCESSORIES for x in accessories)):
                        raise ValueError('Select exactly three initial looks and optional accessories.')
                    job['pending'] = build_variation_specs(job['items'], selected, list(dict.fromkeys(accessories)),
                                                           outfit_season(job['vibe']), job.get('palette'), job['city'], vibe=job['vibe'])
                    job['phase'], job['total'] = 'varying', 16
                    threading.Thread(target=run_images, args=(job, 'choose_final'), daemon=True).start()
                    return self.respond(200, job_public(job))
                if action == 'shop':
                    selected = body.get('selected')
                    ids = {item['id'] for item in job['items']}
                    if (job['phase'] != 'choose_final' or not isinstance(selected, list) or len(selected) != 3 or
                        len(set(map(str, selected))) != 3 or any(type(x) is not int or x not in ids for x in selected)):
                        raise ValueError('Select exactly three completed outfits.')
                    job['phase'] = 'shopping'
                    threading.Thread(target=run_shopping, args=(job, selected), daemon=True).start()
                    return self.respond(200, job_public(job))
            return self.respond(404, {'error': 'Not found'})
        except (ValueError, KeyError, TypeError, json.JSONDecodeError) as exc:
            return self.respond(400, {'error': str(exc)})
        except Exception as exc:
            print('Studio error:', repr(exc), flush=True)
            return self.respond(500, {'error': 'Studio request failed. Check the server log.'})


def maintenance():
    while True:
        cleanup()
        time.sleep(3600)


if __name__ == '__main__':
    os.umask(0o077)
    GENERATED.mkdir(mode=0o700, exist_ok=True)
    GENERATED.chmod(0o700)
    for image in GENERATED.glob('*.png'):
        image.chmod(0o600)
    init_gallery()
    threading.Thread(target=maintenance, daemon=True).start()
    port = int(os.environ.get('PORT', '8765'))
    print(f'StyleLocal listening on 127.0.0.1:{port}', flush=True)
    ThreadingHTTPServer(('127.0.0.1', port), Handler).serve_forever()
