import base64
import io
import json
import tempfile
import threading
from pathlib import Path
import time
import unittest
from http.server import ThreadingHTTPServer
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from PIL import Image
import app


class StyleLocalTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(('127.0.0.1', 0), app.Handler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.base = f'http://127.0.0.1:{cls.server.server_address[1]}'

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def setUp(self):
        app.JOBS.clear()
        self.tmp = tempfile.TemporaryDirectory()
        self.patches = [patch.object(app, name, Path(self.tmp.name) / path)
                        for name, path in [('GENERATED', 'generated'), ('GALLERY', 'gallery'),
                                           ('THUMBS', 'gallery/thumbs'), ('DB', 'gallery.sqlite3')]]
        for item in self.patches:
            item.start()
        self.palette_patch = patch.object(app, 'analyze_palette', return_value={
            'colours': [{'name': 'navy', 'hex': '#192b43'}, {'name': 'cream', 'hex': '#eee0c7'},
                        {'name': 'sage', 'hex': '#8c9b81'}, {'name': 'plum', 'hex': '#54304b'}],
            'reason': 'Tentative colours suggested by the photo; lighting may alter their appearance.'})
        self.palette_patch.start()
        self.plan_patch = patch.object(app, 'plan_outfits', side_effect=lambda vibe, palette, city, department='mens': app.build_initial_specs(vibe, palette, city))
        self.plan_patch.start()
        self.description_patch = patch.object(app, 'schedule_look_description', create=True)
        self.description_mock = self.description_patch.start()
        app.GENERATED.mkdir(mode=0o700)
        app.init_gallery()

    def tearDown(self):
        app.JOBS.clear()
        self.description_patch.stop()
        self.plan_patch.stop()
        self.palette_patch.stop()
        for item in reversed(self.patches):
            item.stop()
        self.tmp.cleanup()

    def photo(self):
        image = Image.new('RGB', (300, 450), 'gray')
        output = io.BytesIO()
        image.save(output, 'PNG')
        return 'data:image/png;base64,' + base64.b64encode(output.getvalue()).decode()

    def request(self, path, body=None, origin=None):
        headers = {'Content-Type': 'application/json'}
        if origin:
            headers['Origin'] = origin
        req = Request(self.base + path, json.dumps(body).encode() if body is not None else None, headers,
                      method='POST' if body is not None else 'GET')
        try:
            with urlopen(req, timeout=5) as response:
                return response.status, json.load(response)
        except HTTPError as exc:
            return exc.code, json.load(exc)

    def wait(self, job, phase):
        end = time.monotonic() + 4
        while time.monotonic() < end:
            code, result = self.request('/api/studio/' + job)
            if code == 200 and result['phase'] == phase:
                return result
            time.sleep(.02)
        self.fail(f'Job did not reach {phase}: {result}')

    def test_new_batch_action_is_visible_in_header_and_uses_session_end(self):
        with urlopen(self.base + '/', timeout=5) as response:
            page = response.read().decode()
        header = page.split('</header>', 1)[0]
        self.assertIn('id="newBatch"', header)
        self.assertIn('New 10 looks', header)
        self.assertIn("$('#newBatch').addEventListener('click'", page)
        self.assertIn("await post('/api/studio/'+id+'/delete',{})", page)

    def test_winter_specs_are_weather_ready_and_use_photo_palette(self):
        palette = {'colours': [{'name': 'cobalt blue', 'hex': '#2244aa'},
                               {'name': 'wine red', 'hex': '#862b48'}],
                   'reason': 'These colours complement the visible tones in the photo.'}
        specs = app.build_initial_specs('Aarhus winter with bold style', palette, 'Aarhus')
        self.assertEqual(len(specs), 10)
        self.assertFalse(any(word in ' '.join(x['title'] + ' ' + ' '.join(p['label'] for p in x['parts'])
                                               for x in specs).lower() for word in ('shorts', 'sandals', 'summer', 'linen')))
        self.assertTrue(all('cobalt blue' in x['prompt'] and 'wine red' in x['prompt']
                            and 'winter' in x['prompt'].lower() for x in specs))
        self.assertTrue(all(any(any(outer in p['label'] for outer in ('coat', 'jacket', 'parka'))
                                for p in x['parts']) for x in specs))
        mild = app.build_initial_specs('minimal Nordic', palette, 'Aarhus')
        self.assertFalse(any('Easy summer' == x['title'] for x in mild))
        summer = app.build_initial_specs('warm summer holiday', palette, 'Aarhus')
        self.assertTrue(any('shorts' in p['label'] for x in summer for p in x['parts']))

    def test_vibe_plan_rejects_repeated_or_conflicting_summer_outfits(self):
        rows = [{'title': f'Coastal outfit {n}', 'parts': [
            {'label': f'cotton shirt {n}', 'query': 'cotton shirt'},
            {'label': f'cotton trousers {n}', 'query': 'cotton trousers'}]}
            for n in range(10)]
        vibe = 'Mediterranean summer collection with cottons'
        specs = app.parse_style_plan(json.dumps({'looks': rows}), vibe, None, 'Aarhus')
        self.assertEqual(len(specs), 10)
        self.assertTrue(all(vibe in spec['prompt'] for spec in specs))
        self.assertTrue(all('cotton' in ' '.join(p['label'] for p in spec['parts']).lower() for spec in specs))
        repeated = [dict(row) for row in rows]
        repeated[1] = dict(rows[0], title='Another label')
        with self.assertRaises(RuntimeError):
            app.parse_style_plan(json.dumps({'looks': repeated}), vibe, None, 'Aarhus')
        rows[0]['parts'][0]['label'] = 'wool coat'
        with self.assertRaises(RuntimeError):
            app.parse_style_plan(json.dumps({'looks': rows}), vibe, None, 'Aarhus')

    def test_winter_plan_requires_outerwear_and_boots(self):
        rows = [{'title': f'Winter look {i}', 'parts': [
            {'label': f'wool sweater {i}', 'query': 'wool sweater'},
            {'label': f'wool trousers {i}', 'query': 'wool trousers'}]} for i in range(10)]
        with self.assertRaises(RuntimeError):
            app.parse_style_plan(json.dumps({'looks': rows}), 'winter warm tailoring', None, 'Aarhus')
        for row in rows:
            row['parts'].extend([{'label': 'insulated wool coat', 'query': 'winter wool coat'},
                                 {'label': 'weatherproof boots', 'query': 'winter boots'}])
        self.assertEqual(len(app.parse_style_plan(json.dumps({'looks': rows}), 'winter warm tailoring', None, 'Aarhus')), 10)

    def test_variations_keep_multi_sentence_vibe(self):
        vibe = 'Winter in Aarhus. Bold cotton streetwear'
        base = app.build_initial_specs(vibe)[0]
        variants = app.build_variation_specs([base], [0], [], season='winter', vibe=vibe)
        self.assertTrue(all(vibe in variant['prompt'] for variant in variants))

    def test_edit_prompt_limits_changes_to_clothing_and_preserves_expression(self):
        prompt = app.build_edit_prompt('cotton camp-collar shirt with cotton shorts')
        for phrase in ('facial expression', 'pose', 'background', 'Only change clothing'):
            self.assertIn(phrase, prompt)
        self.assertIn('cotton camp-collar shirt', prompt)

    def test_planning_failure_starts_no_images_and_can_retry_without_resending_photo_analysis(self):
        specs = app.build_initial_specs('Mediterranean summer cotton')
        with patch.object(app, 'plan_outfits', side_effect=[RuntimeError('invalid plan'), specs]) as planner, \
             patch.object(app, 'analyze_palette', return_value={'colours': [], 'reason': 'synthetic'}) as analyze, \
             patch.object(app, 'generate_outfit', side_effect=RuntimeError('image unavailable')) as generate:
            code, started = self.request('/api/studio/start', {'consent': True, 'photo': self.photo(),
                                            'vibe': 'Mediterranean summer cotton', 'city': 'Aarhus', 'department': 'mens'})
            self.assertEqual(code, 200)
            failure = self.wait(started['job'], 'error')
            self.assertEqual(failure['done'], 0)
            generate.assert_not_called()
            app.JOBS['a' * 32] = {'phase': 'generating'}
            self.assertEqual(self.request('/api/studio/' + started['job'] + '/retry', {})[0], 429)
            del app.JOBS['a' * 32]
            self.assertEqual(self.request('/api/studio/' + started['job'] + '/retry', {})[0], 200)
            self.wait(started['job'], 'error')
            self.assertEqual(planner.call_count, 2)
            self.assertEqual(planner.call_args.args[-1], 'mens')
            analyze.assert_called_once()
            self.assertTrue(generate.called)

    def test_photo_palette_analysis_precedes_outfit_edits(self):
        events = []
        palette = {'colours': [{'name': 'deep teal', 'hex': '#134b51'},
                               {'name': 'warm cream', 'hex': '#f0e2c6'}],
                   'reason': 'Suggested from the visible photo colours.'}
        def fake_analyze(photo):
            events.append('analyze')
            self.assertTrue(photo.startswith('data:image/jpeg;base64,'))
            return palette
        def fake_generate(photo, prompt):
            events.append('edit')
            self.assertIn('deep teal', prompt)
            self.assertIn('winter', prompt.lower())
            name = __import__('uuid').uuid4().hex + '.png'
            (app.GENERATED / name).write_bytes(base64.b64decode(self.photo().split(',', 1)[1]))
            return '/generated/' + name
        with patch.object(app, 'analyze_palette', side_effect=fake_analyze), \
             patch.object(app, 'generate_outfit', side_effect=fake_generate):
            code, started = self.request('/api/studio/start', {'consent': True, 'photo': self.photo(),
                                            'vibe': 'bold Aarhus winter', 'city': 'Aarhus'})
            self.assertEqual(code, 200)
            done = self.wait(started['job'], 'choose_initial')
            self.assertEqual(events, ['analyze'] + ['edit'] * 10)
            self.assertEqual(done['palette'], palette)

    def test_analysis_failure_stops_edits_and_retry_runs_analysis_again(self):
        palette = {'colours': [{'name': 'navy', 'hex': '#192b43'}], 'reason': 'Lighting affects the estimate.'}
        with patch.object(app, 'analyze_palette', side_effect=[RuntimeError('provider unavailable'), palette]) as analyze, \
             patch.object(app, 'generate_outfit', side_effect=RuntimeError('image unavailable')) as generate:
            code, started = self.request('/api/studio/start', {'consent': True, 'photo': self.photo(),
                                                               'vibe': 'Aarhus winter', 'city': 'Aarhus'})
            self.assertEqual(code, 200)
            failure = self.wait(started['job'], 'error')
            self.assertIsNone(failure['palette'])
            generate.assert_not_called()
            self.assertEqual(self.request('/api/studio/' + started['job'] + '/retry', {})[0], 200)
            self.wait(started['job'], 'error')
            self.assertEqual(analyze.call_count, 2)
            self.assertTrue(generate.called)

    def test_analysis_phase_reserves_batch_slot(self):
        app.JOBS['f' * 32] = {'phase': 'analyzing'}
        with patch.object(app, 'generate_outfit') as generate:
            code, _ = self.request('/api/studio/start', {'consent': True, 'photo': self.photo(),
                                                        'vibe': 'Aarhus winter', 'city': 'Aarhus'})
            self.assertEqual(code, 429)
            generate.assert_not_called()

    def test_palette_parser_rejects_bad_provider_data(self):
        with self.assertRaises(RuntimeError):
            app.parse_palette('{"colours":[{"name":"red","hex":"not a hex"}],"reason":"uncertain"}')
        result = app.parse_palette('{"colours":[{"name":"Navy","hex":"#113355"},'
                                   '{"name":"Cream","hex":"f5eede"},{"name":"Plum","hex":"#512f52"}],'
                                   '"reason":"These are photo estimates; indoor lighting can skew colours."}')
        self.assertEqual(result['colours'][0]['hex'], '#113355')
        self.assertEqual(result['colours'][1]['hex'], '#f5eede')

    def test_initial_and_variation_specs(self):
        specs = app.build_initial_specs('cozy Scandinavian winter')
        self.assertEqual(len(specs), 10)
        self.assertEqual(len({s['id'] for s in specs}), 10)
        self.assertTrue(all('cozy Scandinavian winter' in s['prompt'] for s in specs))
        variations = app.build_variation_specs(specs, [0, 3, 8], ['scarf', 'bag'])
        self.assertEqual(len(variations), 6)
        self.assertEqual([v['parent'] for v in variations], [0, 0, 3, 3, 8, 8])
        self.assertTrue(all('scarf' in v['prompt'] and 'bag' in v['prompt'] for v in variations))

    def test_staged_flow_requires_three_valid_selections(self):
        index = 0
        def fake_generate(photo, prompt):
            nonlocal index
            index += 1
            self.assertTrue(photo.startswith('data:image/jpeg;base64,'))
            name = f'{index:032x}' + '.png'
            (app.GENERATED / name).write_bytes(base64.b64decode(self.photo().split(',', 1)[1]))
            return '/generated/' + name
        with patch.object(app, 'generate_outfit', side_effect=fake_generate) as generate, \
             patch.object(app, 'lookup_product', return_value={'status': 'unavailable', 'products': [], 'range_kr': None, 'source': 'Magasin'}) as lookup:
            code, start = self.request('/api/studio/start', {'consent': True, 'photo': self.photo(), 'vibe': 'minimal Nordic', 'city': 'Aarhus'})
            self.assertEqual(code, 200)
            job = start['job']
            initial = self.wait(job, 'choose_initial')
            self.assertEqual(len(initial['items']), 10)
            self.assertEqual(generate.call_count, 10)
            code, _ = self.request(f'/api/studio/{job}/variations', {'selected': [0, 1], 'accessories': []})
            self.assertEqual(code, 400)
            code, _ = self.request(f'/api/studio/{job}/variations', {'selected': [0, 1, 1], 'accessories': []})
            self.assertEqual(code, 400)
            code, _ = self.request(f'/api/studio/{job}/variations', {'selected': [0, 3, 8], 'accessories': ['scarf']})
            self.assertEqual(code, 200)
            varied = self.wait(job, 'choose_final')
            self.assertEqual(len(varied['items']), 16)
            self.assertEqual(generate.call_count, 16)
            code, _ = self.request(f'/api/studio/{job}/shop', {'selected': [0, 10]})
            self.assertEqual(code, 400)
            code, _ = self.request(f'/api/studio/{job}/shop', {'selected': [0, 10, 15]})
            self.assertEqual(code, 200)
            done = self.wait(job, 'done')
            self.assertEqual(len(done['shopping']), 3)
            self.assertTrue(lookup.called)
            self.assertTrue(all(not row['range_kr'] for look in done['shopping'] for row in look['items']))
            self.assertNotIn('photo', done)
            self.assertIsNone(app.JOBS[job]['photo'])
            code, deleted = self.request(f'/api/studio/{job}/delete', {})
            self.assertEqual(code, 200)
            self.assertTrue(deleted['deleted'])
            self.assertEqual(self.request(f'/api/studio/{job}')[0], 404)
            self.assertEqual(len(self.request('/api/gallery')[1]['looks']), 16)
            self.assertTrue(all(item['image'].startswith('/gallery/') for item in initial['items']))

    def test_bad_photo_origin_and_vibe_rejected_without_generation(self):
        with patch.object(app, 'generate_outfit') as generate:
            for body in ({'photo': 'fake', 'vibe': 'minimal', 'city': 'Aarhus'},
                         {'photo': 'data:image/png;base64,???', 'vibe': 'minimal', 'city': 'Aarhus'},
                         {'consent': True, 'photo': self.photo(), 'vibe': '  ', 'city': 'Aarhus'},
                         {'consent': True, 'photo': self.photo(), 'vibe': 'look', 'city': '<script>'}):
                self.assertEqual(self.request('/api/studio/start', body)[0], 400)
            self.assertEqual(self.request('/api/studio/start', {'photo': self.photo(), 'vibe': 'smart', 'city': 'Aarhus'})[0], 400)
            self.assertEqual(self.request('/api/studio/start', {'consent': True, 'photo': self.photo(), 'vibe': 'smart', 'city': 'Aarhus'}, 'https://evil.example')[0], 403)
            generate.assert_not_called()

    def test_gallery_survives_reload_and_expands_a_saved_look(self):
        def fake_generate(photo, prompt):
            name = __import__('uuid').uuid4().hex + '.png'
            (app.GENERATED / name).write_bytes(base64.b64decode(self.photo().split(',', 1)[1]))
            return '/generated/' + name
        with patch.object(app, 'generate_outfit', side_effect=fake_generate):
            _, start = self.request('/api/studio/start', {'consent': True, 'photo': self.photo(), 'vibe': 'Nordic', 'city': 'Aarhus'})
            self.wait(start['job'], 'choose_initial')
            _, gallery = self.request('/api/gallery')
            self.assertEqual(len(gallery['looks']), 10)
            saved = gallery['looks'][0]
            self.assertTrue((app.GALLERY / (saved['id'] + '.png')).is_file())
            app.init_gallery()  # A new DB connection still sees the saved record.
            self.assertEqual(len(self.request('/api/gallery')[1]['looks']), 10)
            code, expanded = self.request('/api/gallery/' + saved['id'] + '/expand',
                                          {'vibe': 'summer Nordic', 'accessories': ['bag'], 'consent': True})
            self.assertEqual(code, 200)
            done = self.wait(expanded['job'], 'gallery_done')
            self.assertEqual(len(done['items']), 2)
            self.assertEqual(len(self.request('/api/gallery')[1]['looks']), 12)
            self.assertTrue(all(x['parent_id'] == saved['id'] for x in self.request('/api/gallery')[1]['looks'][:2]))
            self.assertTrue(all(any(p['query'] == 'skuldertaske' for p in x['parts']) for x in done['items']))
            self.assertEqual(self.request('/api/gallery/' + saved['id'] + '/delete', {})[0], 200)
            self.assertFalse((app.GALLERY / (saved['id'] + '.png')).exists())
            self.assertEqual(self.request(saved['image'])[0], 404)
            self.assertEqual(self.request(saved['thumbnail'])[0], 404)
            self.assertEqual(len(self.request('/api/gallery')[1]['looks']), 11)

    def test_two_edits_run_concurrently_but_not_more(self):
        lock = threading.Lock()
        active, peak = 0, 0
        def fake_generate(photo, prompt):
            nonlocal active, peak
            with lock:
                active += 1
                peak = max(active, peak)
            time.sleep(.035)
            with lock:
                active -= 1
            name = __import__('uuid').uuid4().hex + '.png'
            (app.GENERATED / name).write_bytes(base64.b64decode(self.photo().split(',', 1)[1]))
            return '/generated/' + name
        with patch.object(app, 'generate_outfit', side_effect=fake_generate):
            _, started = self.request('/api/studio/start', {'consent': True, 'photo': self.photo(), 'vibe': 'minimal', 'city': 'Aarhus'})
            done = self.wait(started['job'], 'choose_initial')
        self.assertEqual(peak, 2)
        self.assertEqual([x['id'] for x in done['items']], list(range(10)))

    def test_recover_preexisting_generated_images(self):
        name = 'a' * 32 + '.png'
        (app.GENERATED / name).write_bytes(base64.b64decode(self.photo().split(',', 1)[1]))
        with app.gallery_connection() as db:
            db.execute("DELETE FROM meta WHERE key='legacy_migrated'")
        app.init_gallery()
        looks = self.request('/api/gallery')[1]['looks']
        self.assertEqual(len(looks), 1)
        self.assertEqual(looks[0]['title'], 'Recovered look')
        self.assertTrue((app.GALLERY / name).is_file())
        app.init_gallery()
        self.assertEqual(len(self.request('/api/gallery')[1]['looks']), 1)
        stray = 'b' * 32 + '.png'
        (app.GENERATED / stray).write_bytes(base64.b64decode(self.photo().split(',', 1)[1]))
        app.init_gallery()
        self.assertTrue((app.GENERATED / stray).exists())
        self.assertEqual(len(self.request('/api/gallery')[1]['looks']), 1)

    def test_expanding_source_cannot_be_deleted_until_batch_finishes(self):
        name = 'c' * 32
        (app.GALLERY / (name + '.png')).write_bytes(base64.b64decode(self.photo().split(',', 1)[1]))
        with app.gallery_connection() as db:
            db.execute('INSERT INTO looks VALUES (?,?,?,?,?,?,?,?,?)',
                       (name, time.time(), 'Saved', 'initial', None, 'calm', 'Aarhus', '[]',
                        'desired vibe: calm. Adapt from saved image.'))
        app.JOBS['d' * 32] = {'source_gallery_id': name, 'phase': 'expanding'}
        self.assertEqual(self.request('/api/gallery/' + name + '/delete', {})[0], 409)
        self.assertTrue((app.GALLERY / (name + '.png')).exists())
        app.JOBS['d' * 32]['phase'] = 'gallery_done'
        self.assertEqual(self.request('/api/gallery/' + name + '/delete', {})[0], 200)
        self.assertFalse((app.GALLERY / (name + '.png')).exists())

    def test_denim_jacket_shopping_requires_matching_department_and_garment(self):
        def tile(title, category, price):
            return (f'<product-tile data-gtm-event="{{&quot;item_category&quot;:&quot;{category}&quot;}}">'
                    f'<a class="b-productcard__name-link" href="/{title.lower().replace(" ", "-")}/ID.html">{title}</a>'
                    f'<span class="b-price__value value">{price},00 kr.</span></product-tile>')
        document = (tile('Denim jacket', 'womens', 999) + tile('Denim jeans', 'mens', 399)
                    + tile('Men denim jacket', 'mens', 799))
        men = app.parse_magasin(document, 'denimjakke', 'mens')
        self.assertEqual([x['name'] for x in men['products']], ['Men denim jacket'])
        self.assertEqual(men['range_kr'], [799, 799])
        self.assertIn('herre%20denimjakke', men['search_url'])
        women = app.parse_magasin(document, 'denimjakke', 'womens')
        self.assertEqual([x['name'] for x in women['products']], ['Denim jacket'])
        self.assertIn('dame%20denimjakke', women['search_url'])
        self.assertEqual(app.parse_magasin(tile('Denim jacket', 'womens', 999), 'denimjakke', 'mens')['status'], 'unavailable')
        priced = ('<product-tile data-gtm-event="{&quot;item_category&quot;:&quot;mens&quot;}">'
                  '<a class="b-productcard__name-link" href="/denim-utility-jacket/ID.html">Denim Utility Jacket</a>'
                  '<span class="b-price__value value" content="1699.00">1.699 kr.</span></product-tile>')
        self.assertEqual(app.parse_magasin(priced, 'denimjakke', 'mens')['range_kr'], [1699, 1699])
        winter = next(spec for spec in app.build_initial_specs('Aarhus winter') if spec['title'] == 'Winter denim')
        self.assertIn('denimjakke', [part['query'] for part in winter['parts']])
        self.assertIn('uldfrakke', [part['query'] for part in winter['parts']])

    def test_shopping_department_is_explicit_and_validated(self):
        with urlopen(self.base + '/', timeout=5) as response:
            page = response.read().decode()
        self.assertIn('id="department"', page)
        self.assertEqual(self.request('/api/studio/start', {'photo': self.photo(), 'vibe': 'winter',
                          'city': 'Aarhus', 'consent': True, 'department': 'invalid'})[0], 400)

    def test_shopping_uses_selected_department(self):
        job = {'items': [{'id': 0, 'title': 'Winter denim', 'image': '/gallery/test.png',
                          'parts': [{'label': 'denim jacket', 'query': 'denimjakke'}]}],
               'city': 'Aarhus', 'department': 'womens', 'cancelled': False,
               'phase': 'shopping', 'error': None, 'photo': 'test'}
        with patch.object(app, 'lookup_product', return_value={
            'query': 'denimjakke', 'products': [], 'range_kr': None,
            'status': 'unavailable', 'source': 'Magasin.dk'}) as lookup:
            app.run_shopping(job, [0])
        lookup.assert_called_once_with('denimjakke', 'womens')
        self.assertEqual(job['phase'], 'done')

    def test_retailer_parser_uses_listed_prices_and_real_links(self):
        html = '''<product-tile><a class="b-productcard__name-link" href="/navy-coat/ABC.html">Navy coat</a>
          <span class="price-wrapper" data-label="Goodie pris"><span class="b-price__value value">499,00 kr.</span></span>
          <span class="price-wrapper" data-label="Normalpris"><span class="b-price__value value">699,95 kr.</span></span></product-tile>
          <product-tile><a class="b-productcard__name-link" href="/wool-coat/DEF.html">Wool coat</a>
          <span class="b-price__value value">1.299,00 kr.</span></product-tile>'''
        result = app.parse_magasin(html, 'uldfrakke')
        self.assertEqual(result['range_kr'], [700, 1299])
        self.assertEqual(result['products'][0]['url'], 'https://www.magasin.dk/navy-coat/ABC.html')
        self.assertEqual(app.parse_magasin('<html>No listings</html>', 'coat')['status'], 'unavailable')
        unrelated = '<product-tile><a class="b-productcard__name-link" href="/hat/A.html">Wool hat</a><span class="b-price__value value">200,00 kr.</span></product-tile>'
        self.assertEqual(app.parse_magasin(unrelated, 'uldfrakke')['status'], 'unavailable')

    def test_shopping_failure_returns_to_final_selection(self):
        job = {'items': [{'id': 0, 'title': 'Look', 'image': '/generated/'+'a'*32+'.png',
                          'parts': [{'label': 'coat', 'query': 'uldfrakke'}]}],
               'cancelled': False, 'phase': 'shopping', 'error': None, 'photo': 'test'}
        with patch.object(app, 'lookup_product', side_effect=RuntimeError('offline')):
            app.run_shopping(job, [0])
        self.assertEqual(job['phase'], 'choose_final')
        self.assertIn('try again', job['error'])

    def test_scans_every_saved_item_only_with_explicit_consent_and_caches_result(self):
        look_id = 'e' * 32
        parts = [{'label': 'olive overshirt'}, {'label': 'denim jacket'}, {'label': 'hidden shoes'}]
        with app.gallery_connection() as db:
            db.execute('INSERT INTO looks VALUES (?,?,?,?,?,?,?,?,?)',
                       (look_id, time.time(), 'Synthetic look', 'initial', None, 'winter',
                        'Aarhus', json.dumps(parts), 'synthetic prompt'))
        (app.GALLERY / (look_id + '.png')).write_bytes(base64.b64decode(self.photo().split(',')[1]))
        path = '/api/gallery/' + look_id + '/scan-colours'
        self.assertEqual(self.request(path, {'consent': False})[0], 400)
        result = [{'index': 0, 'name': 'olive green', 'hex': '#62774a', 'status': 'estimated'},
                  {'index': 1, 'name': 'blue', 'hex': '#355174', 'status': 'estimated'},
                  {'index': 2, 'name': None, 'hex': None, 'status': 'unknown'}]
        with patch.object(app, 'analyze_look_colours', return_value=result) as provider:
            code, response = self.request(path, {'consent': True})
            self.assertEqual(code, 200)
            self.assertEqual(response['colours'], result)
            self.assertEqual(response['colours'][2]['status'], 'unknown')
            self.assertEqual(self.request(path, {'consent': True})[0], 200)
            provider.assert_called_once()
        self.assertEqual(self.request('/api/gallery')[1]['looks'][0]['colour_scan'], result)

    def test_colour_scan_parser_rejects_misaligned_or_invented_results(self):
        valid = '{"items":[{"index":0,"name":"olive","hex":"#61734a","visible":true},{"index":1,"name":null,"hex":null,"visible":false}]}'
        result = app.parse_look_scan(valid, 2)
        self.assertEqual([x['status'] for x in result], ['estimated', 'unknown'])
        for raw in ('{"items":[]}', valid.replace('"index":1', '"index":0'),
                    valid.replace('#61734a', 'not-a-hex'), valid.replace('"visible":false', '"visible":true')):
            with self.assertRaises(RuntimeError): app.parse_look_scan(raw, 2)

    def test_scan_blocks_deletion_until_result_is_stored(self):
        look_id = 'c' * 32
        with app.gallery_connection() as db:
            db.execute('INSERT INTO looks VALUES (?,?,?,?,?,?,?,?,?)',
                       (look_id, time.time(), 'Synthetic look', 'recovered', None,
                        'style', 'Aarhus', '[]', 'synthetic prompt'))
        (app.GALLERY / (look_id + '.png')).write_bytes(base64.b64decode(self.photo().split(',')[1]))
        started, release = threading.Event(), threading.Event()
        replies = []
        def slow_scan(*_):
            started.set()
            if not release.wait(3): raise RuntimeError('Test scan timed out.')
            return [{'index': 0, 'label': 'shirt', 'name': 'blue', 'hex': '#224466', 'status': 'estimated'}]
        with patch.object(app, 'analyze_look_colours', side_effect=slow_scan):
            worker = threading.Thread(target=lambda: replies.append(self.request('/api/gallery/'+look_id+'/scan-colours', {'consent': True})))
            worker.start()
            try:
                self.assertTrue(started.wait(2))
                self.assertEqual(self.request('/api/gallery/'+look_id+'/delete', {})[0], 409)
                self.assertEqual(self.request('/api/gallery/'+look_id+'/scan-colours', {'consent': True})[0], 409)
            finally:
                release.set();worker.join(4)
        self.assertEqual(replies[0][0], 200)
        self.assertEqual(self.request('/api/gallery')[1]['looks'][0]['colour_scan'][0]['label'], 'shirt')
        self.assertEqual(self.request('/api/gallery/'+look_id+'/delete', {})[0], 200)
        self.assertEqual(self.request('/api/gallery')[1]['looks'], [])

    def test_recovered_scan_parser_discovers_garments(self):
        raw = '{"items":[{"index":0,"label":"wool coat","visible":true,"name":"olive","hex":"#61734a"}]}'
        self.assertEqual(app.parse_look_scan(raw, [])[0]['label'], 'wool coat')
        with self.assertRaises(RuntimeError): app.parse_look_scan(raw.replace('wool coat', 'invalid/garment'), [])

    def test_scan_rejects_foreign_origin_and_missing_look(self):
        self.assertEqual(self.request('/api/gallery/' + 'f'*32 + '/scan-colours', {'consent': True})[0], 404)
        self.assertEqual(self.request('/api/gallery/' + 'f'*32 + '/scan-colours', {'consent': True}, origin='https://example.com')[0], 403)

    def test_description_parser_keeps_visible_details_and_rejects_bad_data(self):
        raw = json.dumps({'summary': 'Relaxed winter layering with a warm, textured finish.',
                          'style': 'casual Scandinavian winter', 'items': [
                              {'type': 'overshirt', 'colour': 'muted olive', 'material': 'wool',
                               'fit': 'relaxed', 'details': 'large patch pockets'},
                              {'type': 'trousers', 'colour': None, 'material': None,
                               'fit': 'straight', 'details': None}]})
        result = app.parse_look_description(raw)
        self.assertEqual(result['items'][0]['colour'], 'muted olive')
        self.assertIsNone(result['items'][1]['colour'])
        with self.assertRaises(RuntimeError): app.parse_look_description('{"summary":{},"items":[]}')
        with self.assertRaises(RuntimeError): app.parse_look_description('not json')

    def test_new_saved_look_described_without_blocking_image_save(self):
        look_id = 'e' * 32
        item = {'id': 0, 'title': 'Winter layers', 'stage': 'initial', 'parent': None,
                'parts': [{'label': 'olive overshirt', 'query': 'overshirt'}],
                'prompt': 'test synthetic outfit', 'image': '/generated/' + look_id + '.png'}
        (app.GENERATED / (look_id + '.png')).write_bytes(base64.b64decode(self.photo().split(',')[1]))
        saved = app.save_look(item, {'vibe': 'winter', 'city': 'Aarhus', 'items': []})
        self.description_mock.assert_called_once_with(look_id)
        self.assertIsNone(self.request('/api/gallery')[1]['looks'][0]['description'])
        self.assertEqual(self.request('/api/gallery')[1]['looks'][0]['description_status'], 'pending')
        description = {'summary': 'Layered winter outfit.', 'style': 'casual winter',
                       'items': [{'type': 'overshirt', 'colour': 'olive', 'material': 'wool',
                                  'fit': 'relaxed', 'details': 'patch pockets'}]}
        with patch.object(app, 'analyze_look_description', return_value=description) as analyze:
            app.describe_saved_look(look_id)
        analyze.assert_called_once()
        found = self.request('/api/gallery')[1]['looks'][0]
        self.assertEqual(found['description'], description)
        self.assertEqual(found['description_status'], 'ready')
        self.assertEqual(found['image'], saved['image'])
        self.assertEqual(self.request('/api/gallery/' + look_id + '/delete', {})[0], 200)
        self.assertEqual(self.request('/api/gallery')[1]['looks'], [])

    def test_local_recolour_mask_is_cached_and_refuses_layered_or_unknown_items(self):
        look_id = 'e' * 32
        source = Image.new('RGB', (300, 450), '#b7cfd5')
        source.paste('#708040', (80, 100, 220, 260))
        output = io.BytesIO(); source.save(output, 'PNG'); original_bytes = output.getvalue()
        (app.GALLERY / (look_id + '.png')).write_bytes(original_bytes)
        with app.gallery_connection() as db:
            db.execute('INSERT INTO looks VALUES (?,?,?,?,?,?,?,?,?)',
                       (look_id, time.time(), 'Olive shirt and navy trousers', 'initial', None,
                        'casual', 'Aarhus', json.dumps([{'label': 'olive shirt'}, {'label': 'navy trousers'}]), 'prompt'))
        labels = Image.new('L', (128, 128), 0)
        labels.paste(4, (35, 30, 95, 78)); labels.paste(6, (35, 78, 95, 123))
        path = '/api/gallery/' + look_id + '/recolour-mask?item_index=0'
        with patch.object(app, 'segmentation_labels', return_value=labels) as infer, \
             patch.object(app, 'request_look_analysis', side_effect=AssertionError('no provider')):
            status, first = self.request(path)
            self.assertEqual(status, 200); self.assertTrue(first['available']); self.assertEqual(first['category'], 'upper')
            mask = Image.open(io.BytesIO(base64.b64decode(first['mask'].split(',')[1]))).convert('L')
            self.assertEqual(mask.size, source.size)
            self.assertGreater(mask.getpixel((150, 150)), 0)
            self.assertEqual(mask.getpixel((150, 10)), 0)
            status, second = self.request(path)
            self.assertEqual(status, 200); self.assertTrue(second['available']); infer.assert_called_once()
            self.assertEqual((app.GALLERY / (look_id + '.png')).read_bytes(), original_bytes)
        with app.gallery_connection() as db:
            db.execute('UPDATE looks SET parts=? WHERE id=?',
                       (json.dumps([{'label': 'olive shirt'}, {'label': 'denim jacket'}]), look_id))
        with patch.object(app, 'segmentation_labels', side_effect=AssertionError('ambiguous item should not run')):
            status, result = self.request(path)
            self.assertEqual(status, 200); self.assertFalse(result['available'])
            self.assertIn('layer', result['reason'].lower())
        self.assertFalse(app.garment_category('diamond necklace'))
        self.assertEqual(self.request('/api/gallery/' + look_id + '/recolour-mask?item_index=oops')[0], 400)

    def test_browser_recolour_saves_new_gallery_look_without_provider(self):
        look_id = 'c' * 32
        source = Image.new('RGB', (300, 450), '#b7cfd5')
        source.paste('#708040', (80, 100, 220, 260))
        output = io.BytesIO(); source.save(output, 'PNG')
        original_bytes=output.getvalue()
        (app.GALLERY / (look_id + '.png')).write_bytes(original_bytes)
        with app.gallery_connection() as db:
            db.execute('INSERT INTO looks VALUES (?,?,?,?,?,?,?,?,?)',
                       (look_id, time.time(), 'Olive outfit', 'initial', None, 'cotton', 'Aarhus',
                        json.dumps([{'label': 'olive shirt', 'query': 'shirt'}]), 'original prompt'))
        changed = source.copy()
        changed.paste('#a04d67', (80, 100, 220, 260))
        output = io.BytesIO(); changed.save(output, 'PNG')
        body = {'image': 'data:image/png;base64,' + base64.b64encode(output.getvalue()).decode(),
                'item_index': 0, 'colour': '#a04d67'}
        path = '/api/gallery/' + look_id + '/recolour'
        self.assertEqual(self.request(path, body, origin='https://example.com')[0], 403)
        self.assertEqual(self.request(path, {**body, 'colour': 'red'})[0], 400)
        wrong = Image.new('RGB', (301, 450), '#a04d67'); output = io.BytesIO(); wrong.save(output, 'PNG')
        self.assertEqual(self.request(path, {**body, 'image': 'data:image/png;base64,' + base64.b64encode(output.getvalue()).decode()})[0], 400)
        all_changed=Image.new('RGB',(300,450),'#a04d67');output=io.BytesIO();all_changed.save(output,'PNG')
        untrusted={**body,'image':'data:image/png;base64,'+base64.b64encode(output.getvalue()).decode()}
        labels=Image.new('L',(128,128),0);labels.paste(4,(36,30,92,72))
        with patch.object(app, 'segmentation_labels', return_value=labels), \
             patch.object(app, 'generate_outfit', side_effect=AssertionError('provider called')), \
             patch.object(app, 'schedule_look_description', side_effect=AssertionError('vision called')):
            status, result = self.request(path, untrusted)
        self.assertEqual(status, 200, result)
        looks = self.request('/api/gallery')[1]['looks']
        self.assertEqual(len(looks), 2)
        child = looks[0]
        self.assertEqual(child['id'], result['look']['id'])
        self.assertEqual(child['parent_id'], look_id)
        self.assertEqual(child['stage'], 'recolour')
        self.assertEqual(child['parts'][0]['colour_hex'], '#a04d67')
        self.assertIsNone(child['description_status'])
        self.assertEqual((app.GALLERY / (look_id + '.png')).read_bytes(), original_bytes)
        with Image.open(app.GALLERY / (child['id'] + '.png')) as edited:
            self.assertEqual(edited.getpixel((150, 150)), (160, 77, 103))
            self.assertEqual(edited.getpixel((10, 10)), source.getpixel((10, 10)))
            self.assertEqual(edited.getpixel((150, 20)), source.getpixel((150, 20)))
        self.assertEqual(self.request('/api/gallery/' + child['id'] + '/delete', {})[0], 200)
        self.assertEqual(len(self.request('/api/gallery')[1]['looks']), 1)
        self.assertEqual(self.request('/api/gallery/' + look_id + '/delete', {})[0], 200)
        self.assertFalse((app.GALLERY / 'masks' / (look_id + '.png')).exists())

    def test_description_failure_stops_pending_refresh_and_does_not_scan_legacy(self):
        look_id = 'd' * 32
        item = {'id': 0, 'title': 'Test look', 'stage': 'initial', 'parent': None,
                'parts': [], 'prompt': 'test', 'image': '/generated/' + look_id + '.png'}
        (app.GENERATED / (look_id + '.png')).write_bytes(base64.b64decode(self.photo().split(',')[1]))
        app.save_look(item, {'vibe': 'winter', 'city': 'Aarhus', 'items': []})
        with patch.object(app, 'analyze_look_description', side_effect=RuntimeError('offline')) as analyze:
            app.describe_saved_look(look_id)
            app.describe_saved_look(look_id)
        analyze.assert_called_once()
        failed = self.request('/api/gallery')[1]['looks'][0]
        self.assertEqual(failed['description_status'], 'error')
        self.assertIsNone(failed['description'])
        with app.gallery_connection() as db:
            db.execute("INSERT INTO looks VALUES (?,?,?,?,?,?,?,?,?)",
                       ('f' * 32, time.time(), 'Legacy', 'recovered', None, 'vibe', 'Aarhus', '[]', 'old'))
        with patch.object(app, 'analyze_look_description') as legacy_analyze:
            app.describe_saved_look('f' * 32)
        legacy_analyze.assert_not_called()

    def test_legacy_gallery_migrates_without_resending_saved_photo(self):
        look_id = 'b' * 32
        with app.gallery_connection() as db:
            db.execute('INSERT INTO looks VALUES (?,?,?,?,?,?,?,?,?)',
                       (look_id, time.time(), 'Old winter look', 'recovered', None,
                        'warm olive', 'Aarhus', '[]', 'old prompt'))
        with patch.object(app, 'analyze_look_description', create=True) as analyze:
            app.init_gallery()
            row = self.request('/api/gallery')[1]['looks'][0]
        self.assertIsNone(row['description'])
        self.assertEqual(row['vibe'], 'warm olive')
        analyze.assert_not_called()

if __name__ == '__main__':
    unittest.main()
