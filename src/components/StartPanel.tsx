'use client'

import { useRef, useState, type ChangeEvent } from 'react'
import { CHIP, CHIP_ON, CONSENT, FIELD_INPUT, FIELD_LABEL, FIELD_SELECT, FINEPRINT, MUTED, PRIMARY_BUTTON } from './ui'

export type StartValues = {
  photo: string
  vibe: string
  city: string
  department: string
  count: number
}

export function StartPanel({
  busy,
  batchSizes,
  defaultBatch,
  costUsd,
  onNotice,
  onStart,
}: {
  busy: boolean
  batchSizes: number[]
  defaultBatch: number
  /** Estimated OpenRouter cost per image, or null when the model has no known rate. */
  costUsd: number | null
  onNotice: (text: string, error?: boolean) => void
  onStart: (values: StartValues) => Promise<void>
}) {
  const [photo, setPhoto] = useState<string | null>(null)
  const [photoName, setPhotoName] = useState<string | null>(null)
  const [vibe, setVibe] = useState('')
  const [city, setCity] = useState('Aarhus')
  const [department, setDepartment] = useState('mens')
  const [consent, setConsent] = useState(false)
  const [count, setCount] = useState(defaultBatch)
  const fileRef = useRef<HTMLInputElement>(null)
  const readToken = useRef(0)

  const chooseFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    const token = ++readToken.current
    setPhoto(null)
    setPhotoName(null)
    setConsent(false)
    if (!file) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 7_000_000) {
      onNotice('Choose a JPG, PNG or WebP under 7 MB.', true)
      event.target.value = ''
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      if (token !== readToken.current) return
      setPhoto(reader.result as string)
      setPhotoName(file.name + ' · click to change')
      onNotice('Photo ready. Describe your vibe and confirm consent.')
    }
    reader.onerror = () => onNotice('Could not read the photo.', true)
    reader.readAsDataURL(file)
  }

  const submit = async () => {
    if (busy) return
    if (!photo) return onNotice('Upload your photo first.', true)
    if (vibe.trim().length < 2) return onNotice('Describe your vibe in a few words.', true)
    if (!consent) return onNotice('Please confirm photo consent first.', true)
    await onStart({ photo, vibe: vibe.trim(), city, department, count })
    setPhoto(null)
    setPhotoName(null)
    if (fileRef.current) fileRef.current.value = ''
  }

  return (
    <section className="panel mb-5 grid min-h-[600px] grid-cols-1 overflow-hidden lg:grid-cols-[minmax(0,1.08fr)_minmax(330px,0.92fr)]">
      <label className="relative order-1 flex min-h-[320px] cursor-pointer items-center justify-center overflow-hidden border-b border-line bg-image text-ink lg:order-none lg:col-start-1 lg:row-span-3 lg:min-h-[600px] lg:border-r lg:border-b-0">
        <input
          ref={fileRef}
          id="file"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={chooseFile}
          className="absolute h-px w-px overflow-hidden opacity-0"
        />
        {photo ? (
          <img src={photo} alt="Your uploaded photo" className="h-full max-h-[600px] w-full object-contain" />
        ) : (
          <div className="px-6 text-center">
            <div className="mb-3 text-4xl font-light text-muted">＋</div>
            <strong className="block text-base font-semibold">Choose your photo</strong>
            <small className="mt-1 block text-xs text-muted">JPG, PNG or WebP · under 7 MB</small>
          </div>
        )}
        {photoName ? (
          <span className="absolute inset-x-0 bottom-0 bg-surface/90 px-4 py-2 text-center text-[11px] text-muted">
            {photoName}
          </span>
        ) : null}
      </label>

      <div className="order-2 p-6 lg:order-none lg:col-start-2 lg:row-start-1 lg:pb-0">
        <h1 className={'mb-3 text-3xl leading-tight font-normal tracking-[-0.04em] text-ink sm:text-[31px]'}>
          Find a look.
          <br />
          See it on you.
        </h1>
        <p className={MUTED}>
          A clear full-body photo works best. When you start, your original is held in this private server’s memory
          and sent to your configured OpenRouter model. It is not saved to disk.
        </p>
      </div>

      <div className="order-3 px-6 pt-4 pb-6 lg:order-none lg:col-start-2 lg:row-start-2">
        <label className={FIELD_LABEL}>
          What vibe are you going for?
          <input
            maxLength={160}
            value={vibe}
            onChange={(event) => setVibe(event.target.value)}
            placeholder="e.g. relaxed Scandinavian winter, bold 90s streetwear"
            autoComplete="off"
            className={FIELD_INPUT}
          />
        </label>
        <label className={FIELD_LABEL}>
          Where would you shop?
          <select value={city} onChange={(event) => setCity(event.target.value)} className={FIELD_SELECT}>
            <option>Aarhus</option>
            <option>Copenhagen</option>
          </select>
        </label>
        <label className={FIELD_LABEL}>
          Shop which clothing department?
          <select
            value={department}
            onChange={(event) => setDepartment(event.target.value)}
            className={FIELD_SELECT}
          >
            <option value="mens">Men&apos;s</option>
            <option value="womens">Women&apos;s</option>
            <option value="unisex">Unisex</option>
          </select>
        </label>
        <fieldset className="mb-4 border-0 p-0">
          <legend className="mb-2 text-sm font-medium text-ink">How many looks to start with?</legend>
          <div className="flex flex-wrap items-center gap-2">
            {batchSizes.map((size) => (
              <label key={size} className="relative cursor-pointer">
                <input
                  type="radio"
                  name="count"
                  value={size}
                  checked={count === size}
                  onChange={() => setCount(size)}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                />
                <span className={(count === size ? CHIP_ON : CHIP) + ' justify-center px-5 font-semibold'}>
                  {size}
                </span>
              </label>
            ))}
            {costUsd ? (
              <span className="text-[11px] text-muted">
                ≈ ${(costUsd * count).toFixed(2)} of OpenRouter credit · ${costUsd.toFixed(3)} per image
              </span>
            ) : null}
          </div>
        </fieldset>

        <label className={CONSENT}>
          <input
            type="checkbox"
            checked={consent}
            onChange={(event) => setConsent(event.target.checked)}
            className="mt-0.5 accent-[var(--ink)]"
          />
          I agree to send my photo to the configured OpenRouter models for a tentative colour assessment and outfit
          image edits, then to analyse each newly generated look for searchable clothing descriptions. Colour and
          fabric descriptions are visual estimates affected by lighting.
        </label>
        <button type="button" className={PRIMARY_BUTTON + ' w-full sm:w-auto'} disabled={busy} onClick={submit}>
          Generate {count} looks →
        </button>
        <p className={FINEPRINT + ' mt-4'}>
          Images are generated individually, two at a time, so a batch takes a few minutes. Afterwards you can expand
          any look you like into two more. Every edit consumes OpenRouter credit.
        </p>
      </div>
    </section>
  )
}
