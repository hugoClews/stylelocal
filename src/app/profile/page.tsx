'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { ConfirmDialog, type ConfirmRequest } from '@/components/ConfirmDialog'
import { Header } from '@/components/Header'
import { FIELD_INPUT, FIELD_LABEL, FINEPRINT, MUTED, PRIMARY_BUTTON, SECONDARY_BUTTON } from '@/components/ui'
import { get, post } from '@/lib/client/api'
import { ErrorLog } from '@/components/ErrorLog'

type SettingsInfo = {
  key_set: boolean
  key_preview: string | null
  key_source: 'profile' | 'environment' | 'none'
  image_model: string
  vision_model: string
  image_provider: 'openrouter' | 'fal'
  fal_key_set: boolean
  fal_key_preview: string | null
  fal_key_source: 'profile' | 'environment' | 'none'
  fal_model: string
  figure_check: boolean
  fal_models: { id: string; label: string; usd: number | null; note: string }[]
  defaults: { image_model: string; vision_model: string; fal_model: string }
}

/** Sentinel for the picker's free-text escape hatch; never a real endpoint id. */
const CUSTOM_MODEL = '__custom__'

const SOURCE_LABEL: Record<SettingsInfo['key_source'], string> = {
  profile: 'Stored in this profile (config.json, owner-only).',
  environment: 'Coming from the OPENROUTER_API_KEY environment variable. Saving a key here overrides it.',
  none: 'No key configured yet.',
}

export default function ProfilePage() {
  const [settings, setSettings] = useState<SettingsInfo | null>(null)
  const [key, setKey] = useState('')
  const [imageModel, setImageModel] = useState('')
  const [provider, setProvider] = useState<'openrouter' | 'fal'>('openrouter')
  const [falKey, setFalKey] = useState('')
  const [falModel, setFalModel] = useState('')
  const [figureCheck, setFigureCheck] = useState(false)
  const [customModel, setCustomModel] = useState(false)
  const [visionModel, setVisionModel] = useState('')
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null)

  const load = async () => {
    try {
      const info = await get<SettingsInfo>('/api/settings', 'Could not read your profile.')
      setSettings(info)
      setImageModel(info.image_model)
      setVisionModel(info.vision_model)
      setProvider(info.image_provider)
      setFalModel(info.fal_model)
      setFigureCheck(info.figure_check)
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : 'Could not read your profile.', error: true })
    }
  }

  useEffect(() => {
    void load()
  }, [])

  const known = settings?.fal_models ?? []
  const chosenNote = known.find((option) => option.id === falModel)?.note ?? ''

  const save = async () => {
    setBusy(true)
    setMessage(null)
    try {
      const body: Record<string, string | boolean> = { imageModel, visionModel, imageProvider: provider, falModel, figureCheck }
      if (key.trim()) body.openrouterKey = key.trim()
      if (falKey.trim()) body.falKey = falKey.trim()
      const result = await post<SettingsInfo>('/api/settings', body)
      setKey('')
      setFalKey('')
      setSettings((current) => (current ? { ...current, ...result } : current))
      await load()
      setMessage({ text: 'Profile saved. New generations use these settings immediately.', error: false })
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : 'Could not save your profile.', error: true })
    } finally {
      setBusy(false)
    }
  }

  const test = async () => {
    setBusy(true)
    setMessage(null)
    try {
      const result = await post<{ label: string | null; limit_remaining: number | null }>('/api/settings/test', {
        provider,
        ...(key.trim() ? { openrouterKey: key.trim() } : {}),
        ...(falKey.trim() ? { falKey: falKey.trim() } : {}),
      })
      const remaining =
        result.limit_remaining === null ? 'no spend limit reported' : `${result.limit_remaining} credit remaining`
      setMessage({
        text: `OpenRouter accepted this key${result.label ? ` (${result.label})` : ''} · ${remaining}.`,
        error: false,
      })
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : 'Key check failed.', error: true })
    } finally {
      setBusy(false)
    }
  }

  const clearKey = () =>
    setConfirmRequest({
      label: 'Remove stored key',
      title: 'Remove the OpenRouter key?',
      body: 'The key is deleted from config.json on this server. Generating anything will fail until you add a key again.',
      note: 'Saved looks and settings are untouched. An OPENROUTER_API_KEY environment variable, if set, takes over.',
      confirmLabel: 'Remove the key',
      cancelLabel: 'Keep it',
      run: async () => {
        await post('/api/settings', { openrouterKey: null })
        setKey('')
        await load()
        setMessage({ text: 'Stored key removed.', error: false })
      },
    })

  return (
    <>
      <Header />
      <main className="mx-auto max-w-[760px] px-4 pt-6 pb-20 sm:px-7">
        <h1 className="mb-2 text-3xl font-normal tracking-[-0.04em] text-ink">Profile</h1>
        <p className={MUTED}>
          StyleLocal calls OpenRouter with your own API key. The key is stored on this server in{' '}
          <code className="text-xs">config.json</code> with owner-only permissions and is never sent to the browser
          again — only a masked preview is shown.
        </p>

        <section className="panel mt-6 p-6">
          <h2 className="mb-1 text-xl font-normal tracking-[-0.03em]">OpenRouter API key</h2>
          <p className={FINEPRINT + ' mb-4'}>
            {settings ? SOURCE_LABEL[settings.key_source] : 'Loading…'}
            {settings?.key_preview ? ` Current key: ${settings.key_preview}` : ''}
          </p>
          <label className={FIELD_LABEL}>
            {settings?.key_set ? 'Replace key' : 'API key'}
            <input
              type="password"
              value={key}
              onChange={(event) => setKey(event.target.value)}
              placeholder="sk-or-v1-…"
              autoComplete="off"
              spellCheck={false}
              className={FIELD_INPUT}
            />
          </label>
          <p className={FINEPRINT}>
            Create one at{' '}
            <a
              href="https://openrouter.ai/settings/keys"
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-2"
            >
              openrouter.ai/settings/keys
            </a>
            . Image edits and vision analyses both bill to this key.
          </p>
        </section>

        <section className="panel mt-5 p-6">
          <h2 className="mb-1 text-xl font-normal tracking-[-0.03em]">Models</h2>
          <p className={FINEPRINT + ' mb-4'}>
            The image model must accept an input image and return an edited image; the vision model handles outfit
            planning, photo palettes, colour scans and look descriptions.
          </p>
          <fieldset className="mb-5 border-0 p-0">
            <legend className="mb-2 text-sm font-medium text-ink">Who generates the images?</legend>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ['openrouter', 'OpenRouter', '≈ $0.041 / image'],
                  ['fal', 'fal.ai', '≈ $0.010 / image'],
                ] as const
              ).map(([value, label, price]) => (
                <label key={value} className="relative cursor-pointer">
                  <input
                    type="radio"
                    name="imageProvider"
                    checked={provider === value}
                    onChange={() => setProvider(value)}
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  />
                  <span
                    className={
                      'block rounded-field border px-4 py-2.5 text-xs font-semibold transition ' +
                      (provider === value
                        ? 'border-action bg-action text-action-ink'
                        : 'border-line text-muted hover:border-ink')
                    }
                  >
                    {label} <span className="font-normal opacity-75">· {price}</span>
                  </span>
                </label>
              ))}
            </div>
            <p className={FINEPRINT + ' mt-2'}>
              Outfit planning, palettes and descriptions always use OpenRouter — fal hosts image models only, so
              an OpenRouter key is required either way.
            </p>
          </fieldset>

          {provider === 'openrouter' ? (
            <label className={FIELD_LABEL}>
              OpenRouter image-edit model
              <input
                value={imageModel}
                onChange={(event) => setImageModel(event.target.value)}
                autoComplete="off"
                spellCheck={false}
                className={FIELD_INPUT}
              />
            </label>
          ) : (
            <>
              <p className={FINEPRINT + ' mb-4'}>
                {settings ? SOURCE_LABEL[settings.fal_key_source] : ''}
                {settings?.fal_key_preview ? ` Current fal key: ${settings.fal_key_preview}` : ''}
              </p>
              <label className={FIELD_LABEL}>
                {settings?.fal_key_set ? 'Replace fal key' : 'fal API key'}
                <input
                  type="password"
                  value={falKey}
                  onChange={(event) => setFalKey(event.target.value)}
                  placeholder="fal_sk_…"
                  autoComplete="off"
                  spellCheck={false}
                  className={FIELD_INPUT}
                />
              </label>
              <label className={FIELD_LABEL}>
                fal image-edit model
                <select
                  value={known.some((option) => option.id === falModel) ? falModel : CUSTOM_MODEL}
                  onChange={(event) => {
                    const chosen = event.target.value
                    // Switching to Other keeps the current id in the box to edit from.
                    setFalModel(chosen === CUSTOM_MODEL ? falModel : chosen)
                    setCustomModel(chosen === CUSTOM_MODEL)
                  }}
                  className={FIELD_INPUT}
                >
                  {known.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                      {option.usd === null ? ' — price varies' : ` — ≈ $${option.usd.toFixed(3)} per image`}
                    </option>
                  ))}
                  <option value={CUSTOM_MODEL}>Other — enter any fal endpoint id</option>
                </select>
              </label>
              {chosenNote ? <p className={FINEPRINT + ' -mt-2'}>{chosenNote}</p> : null}
              {customModel || !known.some((option) => option.id === falModel) ? (
                <label className={FIELD_LABEL}>
                  fal endpoint id
                  <input
                    value={falModel}
                    onChange={(event) => setFalModel(event.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="fal-ai/…/edit"
                    className={FIELD_INPUT}
                  />
                </label>
              ) : null}
              <p className={FINEPRINT + ' mb-4'}>
                Create a key at{' '}
                <a
                  href="https://fal.ai/dashboard/keys"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline underline-offset-2"
                >
                  fal.ai/dashboard/keys
                </a>
                . Prices shown are approximate: fal bills several of these per megapixel, so the figure is
                what a roughly 1 MP edit costs. Dedicated virtual try-on endpoints are not listed because they
                need a photograph of each garment rather than a written brief.
              </p>
            </>
          )}
          <div className="mt-5 mb-4 rounded-card border border-line p-4">
            <label className="flex items-start gap-2.5 text-sm">
              <input
                type="checkbox"
                checked={figureCheck}
                onChange={(event) => setFigureCheck(event.target.checked)}
                className="mt-0.5"
              />
              <span>
                <strong className="font-semibold">Check each look against your photo</strong>
                <span className={FINEPRINT + ' mt-1 block'}>
                  After each look is generated, ask the vision model whether your build was preserved, and mark
                  the ones that drifted. Loose garments are the usual cause. This adds one vision call per look
                  on top of the image edit, so it costs a little more per batch. Off by default.
                </span>
              </span>
            </label>
          </div>
          <label className={FIELD_LABEL}>
            Vision &amp; planning model
            <input
              value={visionModel}
              onChange={(event) => setVisionModel(event.target.value)}
              autoComplete="off"
              spellCheck={false}
              className={FIELD_INPUT}
            />
          </label>
          {settings ? (
            <p className={FINEPRINT}>
              Defaults: {settings.defaults.image_model} · {settings.defaults.vision_model}
            </p>
          ) : null}
        </section>

        <div className="mt-5 flex flex-wrap gap-3">
          <button type="button" className={PRIMARY_BUTTON} disabled={busy} onClick={save}>
            Save profile
          </button>
          <button type="button" className={SECONDARY_BUTTON} disabled={busy} onClick={test}>
            Test connection
          </button>
          {settings?.key_source === 'profile' ? (
            <button type="button" className={SECONDARY_BUTTON} disabled={busy} onClick={clearKey}>
              Remove stored key
            </button>
          ) : null}
          <Link href="/" className={SECONDARY_BUTTON + ' no-underline'}>
            Back to studio
          </Link>
        </div>

        <ConfirmDialog request={confirmRequest} onClose={() => setConfirmRequest(null)} />

        {message ? (
          <p
            role="status"
            aria-live="polite"
            className={
              'mt-5 rounded-field border px-4 py-3 text-sm ' +
              (message.error ? 'border-danger text-danger' : 'border-line text-muted')
            }
          >
            {message.text}
          </p>
        ) : null}

        <p className={FINEPRINT + ' mt-6'}>
          This server is loopback-only and single-owner. Anyone who can reach it can read and change these settings,
          so keep the SSH tunnel private.
        </p>
        <ErrorLog />
      </main>
    </>
  )
}
