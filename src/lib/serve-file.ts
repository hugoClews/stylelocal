import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { assertLocal, errorResponse, json } from './guard'
import { ID_PATTERN } from './paths'

/**
 * Serve one owner-only image by its 32-hex name. Everything is read from a fixed
 * directory with a validated stem, so no caller-supplied path ever reaches the disk.
 */
export async function serveHexFile(
  request: Request,
  directory: string,
  file: string,
  extension: '.png' | '.webp',
  mime: string,
  requireSaved?: (id: string) => boolean,
) {
  try {
    assertLocal(request)
    const stem = path.basename(file, extension)
    if (!file.endsWith(extension) || !ID_PATTERN.test(stem)) {
      return json({ error: 'Not found' }, 404)
    }
    if (requireSaved && !requireSaved(stem)) {
      return json({ error: 'Not found' }, 404)
    }
    const target = path.join(directory, stem + extension)
    if (!existsSync(target)) {
      return json({ error: 'Not found' }, 404)
    }
    const data = await readFile(target)
    return new Response(new Uint8Array(data), {
      headers: {
        'Content-Type': mime,
        'Content-Length': String(data.length),
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      },
    })
  } catch (error) {
    return errorResponse(error)
  }
}
