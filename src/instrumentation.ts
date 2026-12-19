/** Runs once when the Node server boots: prepare private storage and start maintenance. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  const { ensurePrivateDir, GENERATED, GALLERY, THUMBS, ITEMS, ITEM_THUMBS } = await import('./lib/paths')
  const { db } = await import('./lib/db')
  const { cleanup } = await import('./lib/jobs')

  ensurePrivateDir(GENERATED)
  ensurePrivateDir(GALLERY)
  ensurePrivateDir(THUMBS)
  ensurePrivateDir(ITEMS)
  ensurePrivateDir(ITEM_THUMBS)
  db() // Creates/migrates gallery.sqlite3 and backfills thumbnails.

  await cleanup()
  const timer = setInterval(() => {
    void cleanup()
  }, 3_600_000)
  timer.unref()
}
