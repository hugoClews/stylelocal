'use client'

import Link from 'next/link'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ConfirmDialog, type ConfirmRequest } from '@/components/ConfirmDialog'
import { ExpandDialog } from '@/components/ExpandDialog'
import { Header } from '@/components/Header'
import { ItemsDialog } from '@/components/ItemsDialog'
import { ItemsPanel } from '@/components/ItemsPanel'
import type { CardLook } from '@/components/LookCard'
import { LooksGrid } from '@/components/LooksGrid'
import { SavedPanel } from '@/components/SavedPanel'
import { ShopDialog } from '@/components/ShopDialog'
import { StartPanel, type StartValues } from '@/components/StartPanel'
import { StatusBar, type Notice } from '@/components/StatusBar'
import { DANGER_BUTTON, FINEPRINT } from '@/components/ui'
import { get, post } from '@/lib/client/api'
import type { DialogLook, GarmentItem, JobData, Phase, SavedLook, StatusInfo } from '@/lib/client/types'
import { ApprovalDialog, type ApprovalRequest } from '@/components/ApprovalDialog'

const ACTIVE: Phase[] = ['analyzing', 'generating']
const ID_PATTERN = /^[a-f0-9]{32}$/

export default function StudioPage() {
  const [status, setStatus] = useState<StatusInfo | null>(null)
  const [phase, setPhase] = useState<Phase>('start')
  const [data, setData] = useState<JobData | null>(null)
  const [notice, setNotice] = useState<Notice>(null)
  const [busy, setBusy] = useState(false)
  const [approval, setApproval] = useState<ApprovalRequest | null>(null)
  const [galleryLooks, setGalleryLooks] = useState<SavedLook[]>([])
  const [galleryError, setGalleryError] = useState(false)
  const [dialogLook, setDialogLook] = useState<DialogLook | null>(null)
  const [expandLook, setExpandLook] = useState<CardLook | null>(null)
  const [shopLook, setShopLook] = useState<CardLook | null>(null)
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null)
  const [items, setItems] = useState<GarmentItem[]>([])
  const [picked, setPicked] = useState<string[]>([])

  const jobRef = useRef<string | null>(null)
  // Held while the owner decides on a rewritten brief, so the batch can be re-sent as-is.
  const pendingStartRef = useRef<StartValues | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const galleryRefreshRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const phaseRef = useRef<Phase>('start')
  const doneRef = useRef(-1)
  const itemsRefreshRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const loadItemsRef = useRef<() => Promise<void>>(async () => undefined)
  const loadGalleryRef = useRef<() => Promise<void>>(async () => undefined)
  const refreshRef = useRef<() => Promise<void>>(async () => undefined)

  const announce = useCallback((text: string, error = false) => {
    setNotice(text ? { text, error } : null)
  }, [])

  const loadGallery = useCallback(async () => {
    try {
      const result = await get<{ looks: SavedLook[] }>('/api/gallery', 'Gallery unavailable.')
      setGalleryLooks(result.looks)
      setGalleryError(false)
      if (galleryRefreshRef.current) clearTimeout(galleryRefreshRef.current)
      galleryRefreshRef.current = result.looks.some((look) => look.description_status === 'pending')
        ? setTimeout(() => {
            galleryRefreshRef.current = null
            void loadGalleryRef.current()
          }, 8000)
        : null
    } catch (error) {
      setGalleryError(true)
      announce(error instanceof Error ? error.message : 'Gallery unavailable.', true)
    }
  }, [announce])

  const loadItems = useCallback(async () => {
    try {
      const result = await get<{ items: GarmentItem[]; pending: number }>('/api/items', 'Items unavailable.')
      setItems(result.items)
      if (itemsRefreshRef.current) clearTimeout(itemsRefreshRef.current)
      itemsRefreshRef.current = result.pending
        ? setTimeout(() => {
            itemsRefreshRef.current = null
            void loadItemsRef.current()
          }, 6000)
        : null
    } catch {
      // The panel simply stays as it was; the studio does not depend on cut-outs.
    }
  }, [])

  /** Poll the session until it settles in `ready`, then stop. */
  const refresh = useCallback(async () => {
    const current = jobRef.current
    if (!current) return
    if (timerRef.current) clearTimeout(timerRef.current)
    try {
      const response = await fetch('/api/studio/' + current)
      const result = (await response.json()) as JobData & { error?: string }
      if (jobRef.current !== current) return
      if (!response.ok) throw new Error(result.error || 'Session unavailable.')

      const previous = phaseRef.current
      const previousDone = doneRef.current
      phaseRef.current = result.phase
      doneRef.current = result.done
      setPhase(result.phase)
      setData(result)
      if (result.error) announce(result.error, true)
      else announce('')
      // Finished images are saved immediately, so refresh the gallery as they land.
      if (previous !== result.phase || previousDone !== result.done) {
        void loadGallery()
        void loadItems()
      }
      if (ACTIVE.includes(result.phase)) {
        timerRef.current = setTimeout(() => void refreshRef.current(), 2000)
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Session unavailable.'
      announce(message, true)
      if (/expired|restarted|unavailable/.test(message)) {
        jobRef.current = null
        sessionStorage.removeItem('stylelocal.job')
        phaseRef.current = 'start'
        setPhase('start')
        setData(null)
      } else if (jobRef.current === current) {
        timerRef.current = setTimeout(() => void refreshRef.current(), 4000)
      }
    }
  }, [announce, loadGallery, loadItems])

  useEffect(() => {
    loadGalleryRef.current = loadGallery
    loadItemsRef.current = loadItems
    refreshRef.current = refresh
  }, [loadGallery, loadItems, refresh])

  useEffect(() => {
    void (async () => {
      try {
        const info = await get<StatusInfo>('/api/status', 'Cannot reach the private app server.')
        setStatus(info)
        if (!info.ready) {
          announce('No OpenRouter API key is configured yet. Add one in Profile to start generating.', true)
        }
      } catch {
        announce('Cannot reach the private app server.', true)
      }
    })()

    const remembered = sessionStorage.getItem('stylelocal.job')
    if (remembered && ID_PATTERN.test(remembered)) {
      jobRef.current = remembered
      void refresh()
    }
    void loadGallery()
    void loadItems()
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
      if (galleryRefreshRef.current) clearTimeout(galleryRefreshRef.current)
      if (itemsRefreshRef.current) clearTimeout(itemsRefreshRef.current)
    }
    // Bootstrapping runs once per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /**
   * The server may answer with a rewrite instead of a job when the brief cannot be generated
   * as written. Nothing starts until the owner approves it, so this keeps the values aside
   * and re-posts them with the approved brief.
   */
  const startBatch = async (values: StartValues) => {
    setBusy(true)
    announce(`Starting ${values.count} outfit images…`)
    try {
      const result = await post<{ job?: string } & Partial<ApprovalRequest> & { needs_approval?: boolean }>(
        '/api/studio/start',
        { ...values, consent: true },
      )
      if (result.needs_approval && result.proposed) {
        pendingStartRef.current = values
        setApproval({
          original: result.original ?? values.vibe,
          proposed: result.proposed,
          reason: result.reason ?? 'This brief needs a change before it can be generated.',
        })
        announce('That brief needs a change before it can be generated.')
        return
      }
      if (!result.job) throw new Error('The server did not start a batch.')
      jobRef.current = result.job
      sessionStorage.setItem('stylelocal.job', result.job)
      phaseRef.current = 'start'
      doneRef.current = -1
      await refresh()
    } catch (error) {
      announce(error instanceof Error ? error.message : 'Could not start this batch.', true)
    } finally {
      setBusy(false)
    }
  }

  const approveRewrite = async (vibe: string) => {
    const values = pendingStartRef.current
    if (!values) return
    setApproval(null)
    pendingStartRef.current = null
    await startBatch({ ...values, vibe })
  }

  /** Expand into the open session when there is one, otherwise as its own small batch. */
  const expand = async (galleryId: string, vibe: string, accessories: string[]) => {
    const body = { vibe, accessories, consent: true }
    try {
      if (jobRef.current) {
        await post(`/api/studio/${jobRef.current}/expand`, { ...body, gallery_id: galleryId })
      } else {
        const result = await post<{ job: string }>(`/api/gallery/${galleryId}/expand`, body)
        jobRef.current = result.job
        sessionStorage.setItem('stylelocal.job', result.job)
        doneRef.current = -1
      }
      await refresh()
    } catch (error) {
      announce(error instanceof Error ? error.message : 'Could not start this expansion.', true)
    }
  }

  const tryCombination = async () => {
    const chosen = items.filter((item) => picked.includes(item.id))
    const baseId = chosen[0]?.look_id
    if (!baseId) return
    try {
      const result = await post<{ job: string }>(`/api/gallery/${baseId}/combine`, {
        item_ids: picked,
        consent: true,
      })
      jobRef.current = result.job
      sessionStorage.setItem('stylelocal.job', result.job)
      doneRef.current = -1
      setPicked([])
      await refresh()
    } catch (error) {
      announce(error instanceof Error ? error.message : 'Could not try this combination.', true)
    }
  }

  const retryBatch = async () => {
    if (!jobRef.current) return
    try {
      await post(`/api/studio/${jobRef.current}/retry`, {})
      await refresh()
    } catch (error) {
      announce(error instanceof Error ? error.message : 'Retry failed.', true)
    }
  }

  const endSession = async (): Promise<boolean> => {
    const current = jobRef.current
    if (!current) return false
    try {
      await post(`/api/studio/${current}/delete`, {})
      if (timerRef.current) clearTimeout(timerRef.current)
      jobRef.current = null
      sessionStorage.removeItem('stylelocal.job')
      setData(null)
      phaseRef.current = 'start'
      doneRef.current = -1
      setPhase('start')
      announce('Ready for a new batch. Your finished looks remain in Saved looks.')
      await loadGallery()
      return true
    } catch (error) {
      announce(error instanceof Error ? error.message : 'Could not end this session.', true)
      if (jobRef.current === current) timerRef.current = setTimeout(() => void refreshRef.current(), 4000)
      return false
    }
  }

  const finishStartOver = async () => {
    if (await endSession()) window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const startOver = async () => {
    // Only worth a confirmation while images are still in flight; otherwise just go.
    if (!ACTIVE.includes(phase)) return finishStartOver()
    setConfirmRequest({
      label: 'Start over',
      title: 'Stop the images still generating?',
      body: `${(data?.total ?? 0) - (data?.done ?? 0)} of ${data?.total ?? 0} images have not finished yet. Starting over ends this session and stops them.`,
      note: 'Edits already sent to the provider may still finish and be billed.',
      confirmLabel: 'Stop and start over',
      cancelLabel: 'Keep generating',
      footnote: 'Finished looks are already saved',
      run: finishStartOver,
    })
  }

  const deleteSavedLook = async (lookId: string) => {
    // Errors propagate so the confirmation sheet can show a refusal (an active scan or
    // expansion) in place, rather than closing and dropping it into the status bar.
    await post(`/api/gallery/${lookId}/delete`, {})
    await loadGallery()
    await loadItems()
    announce('Look deleted. Any expansions of it remain in Saved looks.')
  }


  const working = ACTIVE.includes(phase)

  return (
    <>
      <Header
        onNewBatch={startOver}
        showNewBatch={phase !== 'start'}
        below={
          <StatusBar
            phase={phase}
            done={data?.done ?? 0}
            total={data?.total ?? 0}
            notice={notice}
            canRetry={phase === 'error' && data?.retryable !== false}
            onRetry={retryBatch}
          />
        }
      />
      <main className="mx-auto max-w-[1540px] px-3 pt-5 pb-20 sm:px-7">
        {notice?.error && status && !status.ready ? (
          <p className="mb-4 text-xs text-muted">
            <Link href="/profile" className="underline underline-offset-2">
              Open Profile
            </Link>{' '}
            to add your OpenRouter key.
          </p>
        ) : null}

        {phase === 'start' ? (
          <StartPanel
            busy={busy}
            batchSizes={status?.batch_sizes ?? [4, 6, 8]}
            defaultBatch={status?.default_batch ?? 6}
            costUsd={status?.image_cost_usd ?? null}
            onNotice={announce}
            onStart={startBatch}
          />
        ) : null}

        {data && phase !== 'start' ? (
          <LooksGrid data={data} busy={working} onExpand={setExpandLook} onShop={setShopLook} onItems={setDialogLook} />
        ) : null}

        <ItemsPanel
          items={items}
          looks={galleryLooks}
          selected={picked}
          busy={working}
          onToggle={(id) =>
            setPicked((current) =>
              current.includes(id) ? current.filter((value) => value !== id) : [...current, id].slice(0, 6),
            )
          }
          onClear={() => setPicked([])}
          onTryOn={tryCombination}
          onRetryFailed={async () => {
            try {
              const result = await post<{ queued: number }>('/api/items/retry', {})
              announce(`Re-queued ${result.queued} cut-out${result.queued === 1 ? '' : 's'}.`)
              await loadItems()
            } catch (error) {
              announce(error instanceof Error ? error.message : 'Could not retry those cut-outs.', true)
            }
          }}
        />

        <SavedPanel
          looks={galleryLooks}
          loadError={galleryError}
          busy={working}
          onExpand={setExpandLook}
          onShop={setShopLook}
          onItems={setDialogLook}
          onDelete={(look) =>
            setConfirmRequest({
              label: 'Delete saved look',
              title: look.title,
              image: look.thumbnail || look.image,
              body: 'This permanently removes the image from this server, along with its thumbnail, visual description and any colour scan. It cannot be undone.',
              note: 'Looks you already expanded from it are separate images and will stay in your gallery.',
              confirmLabel: 'Delete this look',
              cancelLabel: 'Keep it',
              footnote: 'Expansions are unaffected',
              run: async () => {
                if (look.galleryId) await deleteSavedLook(look.galleryId)
              },
            })
          }
        />

        {phase !== 'start' ? (
          <button type="button" className={DANGER_BUTTON} onClick={endSession}>
            End current session (saved looks stay)
          </button>
        ) : null}

        <p className={FINEPRINT + ' mt-4'}>
          The original upload lives only in the current in-memory session, which expires after roughly two hours.
          Completed images are saved on this private server until you delete them individually from Saved looks.
          Ending a session does not erase the saved gallery. An edit already in progress may finish at the provider
          before deletion takes effect.
        </p>
      </main>

      <ExpandDialog
        look={expandLook}
        defaultVibe={expandLook?.vibe ?? ''}
        costUsd={status?.image_cost_usd ?? null}
        onClose={() => setExpandLook(null)}
        onExpand={expand}
      />

      <ConfirmDialog request={confirmRequest} onClose={() => setConfirmRequest(null)} />
      <ApprovalDialog
        request={approval}
        busy={busy}
        onApprove={(vibe) => void approveRewrite(vibe)}
        onClose={() => {
          setApproval(null)
          pendingStartRef.current = null
        }}
      />

      <ShopDialog
        look={shopLook}
        department={data?.department ?? 'mens'}
        city={data?.city ?? 'Aarhus'}
        onClose={() => setShopLook(null)}
      />

      <ItemsDialog
        look={dialogLook}
        savedLooks={galleryLooks}
        costUsd={status?.image_cost_usd ?? null}
        onItemsQueued={loadItems}
        onClose={() => setDialogLook(null)}
      />
    </>
  )
}
