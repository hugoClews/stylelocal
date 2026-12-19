import { chmodSync, mkdirSync } from 'node:fs'
import path from 'node:path'

export const ROOT = process.cwd()
export const GENERATED = path.join(ROOT, 'generated')
export const GALLERY = path.join(ROOT, 'gallery')
export const THUMBS = path.join(GALLERY, 'thumbs')
/** Isolated garment cut-outs, one per recipe item of a saved look. */
export const ITEMS = path.join(ROOT, 'items')
export const ITEM_THUMBS = path.join(ITEMS, 'thumbs')
export const DB_FILE = path.join(ROOT, 'gallery.sqlite3')
export const CONFIG_FILE = path.join(ROOT, 'config.json')
/** Structured error log, readable from Profile. 0600: it can quote provider responses. */
export const ERROR_LOG = path.join(ROOT, 'errors.log')
/** One line per provider call, so every request can be inspected after the fact. */
export const REQUEST_LOG = path.join(ROOT, 'requests.log')

export const ID_PATTERN = /^[a-f0-9]{32}$/

/** Owner-only directory, matching the original 0700 gallery/generated permissions. */
export function ensurePrivateDir(dir: string) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  try {
    chmodSync(dir, 0o700)
  } catch {
    // A directory owned by another user cannot be re-chmodded; leave it as found.
  }
}
