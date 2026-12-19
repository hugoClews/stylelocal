/**
 * Minimal async mutex. The Python app guarded the job table and colour scans with
 * threading locks; async route handlers need the same ordering
 * around their awaits.
 */
export class Mutex {
  private tail: Promise<void> = Promise.resolve()

  async run<T>(task: () => Promise<T> | T): Promise<T> {
    const previous = this.tail
    let release!: () => void
    this.tail = new Promise<void>((resolve) => {
      release = resolve
    })
    await previous
    try {
      return await task()
    } finally {
      release()
    }
  }
}

const globalForLocks = globalThis as unknown as {
  stylelocalLocks?: { scan: Mutex; jobs: Mutex }
}

export function locks() {
  if (!globalForLocks.stylelocalLocks) {
    globalForLocks.stylelocalLocks = { scan: new Mutex(), jobs: new Mutex() }
  }
  return globalForLocks.stylelocalLocks
}
