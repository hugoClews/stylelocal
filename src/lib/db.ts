import Database from 'better-sqlite3'
import { chmodSync, existsSync, readdirSync, renameSync } from 'node:fs'
import path from 'node:path'
import { DB_FILE, GALLERY, GENERATED, ID_PATTERN, ITEM_THUMBS, THUMBS, ensurePrivateDir } from './paths'
import { makeThumbnail } from './photo'
import type { Part } from './recipes'
import type { LookDescription, ScanRow } from './vision'

export type SavedLook = {
  id: string
  created: number
  title: string
  stage: string
  parent_id: string | null
  vibe: string
  city: string
  parts: Part[]
  prompt: string
  colour_scan: ScanRow[] | null
  description: LookDescription | null
  description_status: string | null
  /** 'match' | 'drift', or null when the optional body-match check was off. */
  figure_verdict: string | null
  figure_note: string | null
  image: string
  thumbnail?: string
}

type LookRow = {
  id: string
  created: number
  title: string
  stage: string
  parent_id: string | null
  vibe: string
  city: string
  parts: string
  prompt: string
  colour_scan: string | null
  description: string | null
  description_status: string | null
  figure_verdict: string | null
  figure_note: string | null
}

const SELECT_LOOKS = `SELECT looks.*, scans.colours AS colour_scan, descriptions.description,
       descriptions.status AS description_status,
       figures.verdict AS figure_verdict, figures.note AS figure_note
  FROM looks
  LEFT JOIN look_colour_scans AS scans ON scans.id = looks.id
  LEFT JOIN look_descriptions AS descriptions ON descriptions.id = looks.id
  LEFT JOIN look_figure_checks AS figures ON figures.id = looks.id`

// Next.js reloads modules in development; keep one connection per process.
const globalForDb = globalThis as unknown as { stylelocalDb?: Database.Database }

export function db(): Database.Database {
  if (!globalForDb.stylelocalDb) {
    ensurePrivateDir(GALLERY)
    const connection = new Database(DB_FILE, { timeout: 30_000 })
    connection.pragma('foreign_keys = ON')
    connection.pragma('journal_mode = WAL')
    globalForDb.stylelocalDb = connection
    initGallery(connection)
  }
  return globalForDb.stylelocalDb
}

function initGallery(connection: Database.Database) {
  ensurePrivateDir(GALLERY)
  ensurePrivateDir(THUMBS)
  connection.exec(`
    CREATE TABLE IF NOT EXISTS looks (
      id TEXT PRIMARY KEY, created REAL NOT NULL, title TEXT NOT NULL, stage TEXT NOT NULL,
      parent_id TEXT, vibe TEXT NOT NULL, city TEXT NOT NULL, parts TEXT NOT NULL, prompt TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS look_colour_scans (
      id TEXT PRIMARY KEY REFERENCES looks(id) ON DELETE CASCADE,
      colours TEXT NOT NULL, created REAL NOT NULL);
    CREATE TABLE IF NOT EXISTS look_descriptions (
      id TEXT PRIMARY KEY REFERENCES looks(id) ON DELETE CASCADE,
      description TEXT, status TEXT NOT NULL DEFAULT 'pending');
    CREATE TABLE IF NOT EXISTS look_figure_checks (
      id TEXT PRIMARY KEY REFERENCES looks(id) ON DELETE CASCADE,
      verdict TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created REAL NOT NULL);
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS look_items (
      id TEXT PRIMARY KEY,
      look_id TEXT NOT NULL REFERENCES looks(id) ON DELETE CASCADE,
      part_index INTEGER NOT NULL,
      label TEXT NOT NULL,
      query TEXT NOT NULL DEFAULT '',
      created REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending');
    CREATE INDEX IF NOT EXISTS look_items_by_look ON look_items(look_id);
  `)
  // An interrupted analysis is marked unavailable at startup rather than silently retried.
  connection.prepare("UPDATE look_descriptions SET status='error' WHERE status='pending'").run()
  connection.prepare("UPDATE look_items SET status='error' WHERE status='pending'").run()

  const migrated = connection.prepare("SELECT 1 FROM meta WHERE key='legacy_migrated'").get()
  if (!migrated) {
    if (existsSync(GENERATED)) {
      for (const name of readdirSync(GENERATED)) {
        if (ID_PATTERN.test(path.basename(name, '.png')) && name.endsWith('.png')) {
          renameSync(path.join(GENERATED, name), path.join(GALLERY, name))
        }
      }
    }
    const insert = connection.prepare('INSERT OR IGNORE INTO looks VALUES (?,?,?,?,?,?,?,?,?)')
    for (const name of readdirSync(GALLERY)) {
      if (!name.endsWith('.png') || !ID_PATTERN.test(path.basename(name, '.png'))) continue
      const file = path.join(GALLERY, name)
      chmodSync(file, 0o600)
      insert.run(
        path.basename(name, '.png'),
        Date.now() / 1000,
        'Recovered look',
        'recovered',
        null,
        'personal style',
        'Aarhus',
        '[]',
        'desired vibe: personal style. Adapt from saved image.',
      )
    }
    connection.prepare("INSERT INTO meta VALUES ('legacy_migrated', '1')").run()
  }

  // Backfill thumbnails for anything saved before this ran; failures are logged, not fatal.
  for (const name of readdirSync(GALLERY)) {
    if (!name.endsWith('.png') || !ID_PATTERN.test(path.basename(name, '.png'))) continue
    if (existsSync(path.join(THUMBS, path.basename(name, '.png') + '.webp'))) continue
    void makeThumbnail(path.join(GALLERY, name))
  }
  try {
    chmodSync(DB_FILE, 0o600)
  } catch {
    // Permissions are already as tight as this process can set them.
  }
}

function hydrate(row: LookRow): SavedLook {
  return {
    ...row,
    parts: JSON.parse(row.parts) as Part[],
    description: row.description ? (JSON.parse(row.description) as LookDescription) : null,
    description_status: row.description_status,
    colour_scan: row.colour_scan ? (JSON.parse(row.colour_scan) as ScanRow[]) : null,
    image: '/gallery/' + row.id + '.png',
  }
}

export function galleryRows(): SavedLook[] {
  const rows = db()
    .prepare(`${SELECT_LOOKS} ORDER BY looks.created DESC, looks.id DESC`)
    .all() as LookRow[]
  return rows.map((row) => {
    const look = hydrate(row)
    const thumb = path.join(THUMBS, row.id + '.webp')
    return { ...look, thumbnail: existsSync(thumb) ? '/gallery-thumb/' + row.id + '.webp' : look.image }
  })
}

export function savedLook(lookId: string): SavedLook | null {
  if (!ID_PATTERN.test(lookId)) return null
  const row = db().prepare(`${SELECT_LOOKS} WHERE looks.id = ?`).get(lookId) as LookRow | undefined
  return row ? hydrate(row) : null
}

export function insertLook(look: {
  id: string
  created: number
  title: string
  stage: string
  parentId: string | null
  vibe: string
  city: string
  parts: Part[]
  prompt: string
}) {
  db()
    .prepare('INSERT INTO looks VALUES (?,?,?,?,?,?,?,?,?)')
    .run(look.id, look.created, look.title, look.stage, look.parentId, look.vibe, look.city, JSON.stringify(look.parts), look.prompt)
}

export function markDescriptionPending(lookId: string) {
  db().prepare("INSERT INTO look_descriptions(id,status) VALUES (?,'pending')").run(lookId)
}

export function storeDescription(lookId: string, description: LookDescription) {
  db()
    .prepare("UPDATE look_descriptions SET description=?, status='ready' WHERE id=?")
    .run(JSON.stringify(description), lookId)
}

export function markDescriptionFailed(lookId: string) {
  db().prepare("UPDATE look_descriptions SET status='error' WHERE id=?").run(lookId)
}

export function storeColourScan(lookId: string, colours: ScanRow[]) {
  db().prepare('INSERT INTO look_colour_scans VALUES (?,?,?)').run(lookId, JSON.stringify(colours), Date.now() / 1000)
}

export type ItemRow = {
  id: string
  look_id: string
  part_index: number
  label: string
  query: string
  created: number
  status: string
  look_title: string
  vibe: string
  city: string
}

/** Every cut-out, newest look first, with enough of its parent look to label it. */
export function itemRows(): (ItemRow & { image: string; thumbnail: string })[] {
  const rows = db()
    .prepare(
      `SELECT look_items.*, looks.title AS look_title, looks.vibe, looks.city
         FROM look_items JOIN looks ON looks.id = look_items.look_id
        ORDER BY looks.created DESC, look_items.part_index ASC`,
    )
    .all() as ItemRow[]
  return rows.map((row) => ({
    ...row,
    image: '/items/' + row.id + '.png',
    thumbnail: existsSync(path.join(ITEM_THUMBS, row.id + '.webp'))
      ? '/item-thumb/' + row.id + '.webp'
      : '/items/' + row.id + '.png',
  }))
}

export function itemsForLook(lookId: string): ItemRow[] {
  return db()
    .prepare(
      `SELECT look_items.*, looks.title AS look_title, looks.vibe, looks.city
         FROM look_items JOIN looks ON looks.id = look_items.look_id
        WHERE look_id = ? ORDER BY part_index ASC`,
    )
    .all(lookId) as ItemRow[]
}

export function itemsByIds(ids: string[]): ItemRow[] {
  if (!ids.length) return []
  const slots = ids.map(() => '?').join(',')
  return db()
    .prepare(
      `SELECT look_items.*, looks.title AS look_title, looks.vibe, looks.city
         FROM look_items JOIN looks ON looks.id = look_items.look_id
        WHERE look_items.id IN (${slots})`,
    )
    .all(...ids) as ItemRow[]
}

export function insertItem(row: { id: string; lookId: string; index: number; label: string; query: string }) {
  db()
    .prepare("INSERT INTO look_items VALUES (?,?,?,?,?,?,'pending')")
    .run(row.id, row.lookId, row.index, row.label, row.query, Date.now() / 1000)
}

export function markItemReady(id: string) {
  db().prepare("UPDATE look_items SET status='ready' WHERE id=?").run(id)
}

export function markItemFailed(id: string) {
  db().prepare("UPDATE look_items SET status='error' WHERE id=?").run(id)
}

export function failedItems(): { id: string; look_id: string; label: string; part_index: number }[] {
  return db()
    .prepare("SELECT id, look_id, label, part_index FROM look_items WHERE status='error'")
    .all() as { id: string; look_id: string; label: string; part_index: number }[]
}

export function resetItemToPending(id: string) {
  db().prepare("UPDATE look_items SET status='pending' WHERE id=?").run(id)
}

export function pendingItemIds(): string[] {
  return (db().prepare("SELECT id FROM look_items WHERE status='pending'").all() as { id: string }[]).map((r) => r.id)
}

export function deleteLookRow(lookId: string): boolean {
  return db().prepare('DELETE FROM looks WHERE id=?').run(lookId).changes > 0
}

/** Record the optional body-match verdict for one saved look. */
export function saveFigureCheck(lookId: string, verdict: 'match' | 'drift', note: string) {
  db()
    .prepare('INSERT OR REPLACE INTO look_figure_checks(id,verdict,note,created) VALUES (?,?,?,?)')
    .run(lookId, verdict, note.slice(0, 300), Date.now() / 1000)
}
