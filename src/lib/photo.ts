import { chmodSync } from 'node:fs'
import { unlink } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import { THUMBS, ensurePrivateDir } from './paths'
import { recordError } from './log'

const DATA_URL = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/

export class InputError extends Error {}

/**
 * Normalise a consented upload in memory: strip EXIF orientation, cap the pixel
 * budget and re-encode as JPEG. Originals are never written to disk.
 */
export async function preparePhoto(dataUrl: unknown): Promise<string> {
  if (typeof dataUrl !== 'string') throw new InputError('Choose a JPG, PNG or WebP photo.')
  const match = DATA_URL.exec(dataUrl.trim())
  if (!match) throw new InputError('Choose a JPG, PNG or WebP photo.')
  let raw: Buffer
  try {
    raw = Buffer.from(match[2], 'base64')
  } catch {
    throw new InputError('Photo encoding is invalid.')
  }
  if (!raw.length) throw new InputError('Photo encoding is invalid.')
  if (raw.length > 7_000_000) throw new InputError('Photo must be under 7 MB.')

  try {
    const image = sharp(raw, { limitInputPixels: 20_000_000, failOn: 'error' })
    const meta = await image.metadata()
    if (!meta.format || !['jpeg', 'png', 'webp'].includes(meta.format)) {
      throw new InputError('Only JPG, PNG and WebP photos are supported.')
    }
    const width = meta.width ?? 0
    const height = meta.height ?? 0
    if (width * height > 20_000_000) throw new InputError('Photo dimensions are too large.')
    // EXIF rotation can swap the visible edges before the minimum-size check.
    const rotated = (meta.orientation ?? 1) >= 5
    const visibleWidth = rotated ? height : width
    const visibleHeight = rotated ? width : height
    if (visibleWidth < 200 || visibleHeight < 300) throw new InputError('Use a photo at least 200 × 300 pixels.')
    const output = await image
      .rotate()
      .resize({ width: 1024, height: 1536, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 88 })
      .toBuffer()
    return 'data:image/jpeg;base64,' + output.toString('base64')
  } catch (error) {
    if (error instanceof InputError) throw error
    throw new InputError('The photo could not be opened safely.')
  }
}

/** Lightweight gallery thumbnail; a failure here never blocks saving the look. */
export async function makeThumbnail(imageFile: string): Promise<void> {
  ensurePrivateDir(THUMBS)
  const target = path.join(THUMBS, path.basename(imageFile, '.png') + '.webp')
  try {
    await sharp(imageFile)
      .rotate()
      .resize({ width: 320, height: 480, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 76 })
      .toFile(target)
    chmodSync(target, 0o600)
  } catch {
    await unlink(target).catch(() => undefined)
    recordError('Thumbnail', 'Could not thumbnail saved look', path.basename(imageFile))
  }
}
