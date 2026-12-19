# Hosting and deployment platforms for StyleLocal (stateful Next.js 16, SQLite, local files, sharp + onnxruntime-node), EU focus

Pages checked 2026-12-19 unless noted otherwise. Prices are excluding VAT. Platform prices are in USD unless shown in EUR.

Architecture recap: one long-lived `next start` process. Background jobs live in process memory. The database is SQLite (better-sqlite3, WAL) on local disk, and images are files on local disk. sharp does image processing, and onnxruntime-node runs a 29 MB ONNX segmentation model on CPU. The binding constraint is **exactly one instance with a persistent disk**, which rules out serverless and multi-replica autoscaling until the app is refactored.

## Q1. Which PaaS / hosting options support a persistent long-running Node container with a persistent volume, and what do they cost in EU regions?

### Takeaway
Fly.io (Frankfurt/Amsterdam/Stockholm), Railway (Amsterdam only), Render (Frankfurt), Northflank, and a plain EU VPS (Hetzner) with Coolify/Dokploy/Kamal can all run this architecture as-is. DigitalOcean App Platform cannot, because it has no volumes. For a 1-2 GB instance with a small volume, Fly.io (~$8-15/mo) and a Hetzner VPS (~EUR 5.5-6/mo plus IPv4) are the cheapest. Render and Northflank cost ~$24-25/mo for 1 vCPU/2 GB. Hetzner raised prices sharply in 2026 and has had capacity limits on new cloud servers.

### Cited Findings
**Fly.io**
- shared-cpu-1x with 1 GB costs $6.70/mo in iad/ewr and $7.73/mo in Frankfurt (fra). shared-cpu-2x with 2 GB costs $13.39/mo. Extra RAM costs $6/GB/mo. Volumes cost $0.15/GB/mo provisioned. Volume snapshots cost $0.08/GB/mo, with the first 10 GB free. Egress in NA/EU costs $0.02/GB. A dedicated IPv4 costs $2/mo, while shared IPv4/IPv6 is free. Support costs $29/mo (Standard) or $199/mo (Premium). The page shows no date. — [Fly.io pricing](https://docs.fly.io/about/pricing)
- EU regions: ams (Amsterdam), arn (Stockholm), cdg (Paris), fra (Frankfurt), lhr (London). Copenhagen is not listed. — [Fly.io regions](https://docs.fly.io/reference/regions)
- Free plan: $1 of credit without a card, or $5/mo of usage once a card is added (personal orgs, up to 3 Machines). — [Fly.io pricing](https://docs.fly.io/about/pricing)

**Railway**
- Plans: Hobby is $5/mo including $5 of usage. Pro is $20/mo per workspace including $20 of usage. Usage costs ~$10/GB RAM/mo and ~$20/vCPU/mo. Volumes cost ~$0.15/GB/mo. Egress costs $0.05/GB. Object storage (Railway "buckets") costs $0.015/GB-mo with free egress. — [Railway pricing](https://railway.com/pricing)
- The only EU region is "EU West Metal", Amsterdam (`europe-west4-drams3a`). A volume is created in its service's region, and moving a service with a volume to another region needs a migration with downtime. — [Railway regions](https://docs.railway.com/reference/deployment-regions)

**Render**
- Instances cost $7/mo (<1 CPU, 512 MB), $25/mo (1 CPU, 2 GB) and $85/mo (2 CPU, 4 GB). Persistent disks cost $0.25/GB/mo. The workspace fee is $0 on Hobby and $25/mo on Pro. Bandwidth includes 5 GB (Hobby) or 25 GB (Pro), then $0.15/GB. Managed Postgres starts at $6/mo (256 MB) and costs $19/mo for 1 GB or $40/mo for 1 CPU/2 GB, plus $0.30/GB storage. — [Render pricing](https://render.com/pricing)
- The pricing page did not name regions ("Global regions"). Render's Frankfurt region is known from earlier documentation but was **not re-verified** in this pass. — [Render pricing](https://render.com/pricing)

**Northflank**
- Instances cost $12/mo (nf-compute-50: 0.5 vCPU, 1 GB), $24/mo (1 vCPU, 2 GB) and $48/mo (2 vCPU, 4 GB). NVMe persistent disk costs $0.11657/GiB/mo. Egress costs $0.06/GB. There are no seat fees. The free Sandbox covers up to $20/mo of resources (2 services, 1 DB). BYOC (run on your own cloud account) is also offered. — [Northflank pricing](https://northflank.com/pricing)
- A third-party review places Northflank's EU regions in Frankfurt and others. One EU-PaaS competitor notes that Northflank is a UK-incorporated company, a GDPR transfer consideration. Both sources are biased or secondary. — [sota.io blog](https://sota.io/blog/northflank-eu-alternative-2026-gdpr-paas-devops); [Northflank EU PaaS list](https://northflank.com/blog/best-european-paas-providers)

**DigitalOcean App Platform**
- App Platform "does not currently support volumes". The local filesystem is lost on every deploy or container replacement. DO recommends Spaces or Managed Databases instead (doc last verified 22 June 2026). An NFS-share mount doc exists but is marked private, which suggests limited access. — [DO: How to store data in App Platform](https://docs.digitalocean.com/products/app-platform/how-to/store-data/); [DO App Platform limits](https://docs.digitalocean.com/products/app-platform/details/limits)
- A Droplet (plain VM) with Block Storage would work like a Hetzner VPS. DO Droplet prices were not checked in this pass.

**Koyeb / Scaleway / OVH**
- Koyeb has Frankfurt and Paris locations. Pro starts at $29/mo plus compute. A 2026 review says volume and snapshot prices are not published. — [c9group Koyeb review](https://c9group.dev/en/articles/koyeb-european-cloud-review)
- I found no current Scaleway block-volume or OVH prices for Paris/Frankfurt. — [search summary, no primary source]

**Hetzner (VPS) + Coolify / Dokploy / Kamal**
- Hetzner's cloud page shows shared vCPU plans: "Cost-Optimized" from EUR 5.99 (marked "Currently not available") and "Regular Performance" from EUR 5.49. Dedicated vCPU starts at EUR 36.99. Cloud locations are Falkenstein, Nuremberg, Helsinki, Singapore, Hillsboro and Ashburn. — [Hetzner Cloud](https://www.hetzner.com/cloud/)
- Hetzner raised prices twice in 2026. On 1 April, CX23 went from EUR 2.99 to EUR 3.99, per press reports. From 15 June (new orders and rescales), CX23 went from EUR 3.99 to EUR 5.49, CAX11 (ARM) from EUR 4.49 to EUR 5.99, CPX22 from EUR 7.99 to EUR 19.49, and CPX52 from EUR 36.49 to EUR 100.49. Existing servers keep their old price until rescaled. From 10 Nov 2026, Helsinki CPX/CCX prices were cut 15%. — [Tom's Hardware](https://www.tomshardware.com/tech-industry/hetzner-to-raise-prices-by-up-to-37-percent-from-april-1); [wz-it blog](https://wz-it.com/en/blog/hetzner-price-increase-june-2026-cpx-ccx-alternatives/); [Northflank on Hetzner increases](https://northflank.com/blog/hetzner-cloud-server-price-increases)
- Availability: Hetzner's status page has carried "Limited availability of cloud instances" since 26 June 2026. As of 1 Oct 2026, CX/CAX were listed as "Currently not available". — [Better Stack Hetzner review](https://betterstack.com/community/guides/web-servers/hetzner-cloud-review/); [wz-it blog](https://wz-it.com/en/blog/hetzner-price-increase-june-2026-cpx-ccx-alternatives/)
- Self-hosted PaaS layers, all free and open source:
  - Dokploy can back up Docker volumes to S3. As of Jan 2026, Coolify backs up only database services, not app volumes, which matters for a SQLite file in a volume.
  - Dokploy idles at ~300 MB RAM versus ~600 MB for Coolify (a third-party test).
  - Do not run either on a 1 GB VPS.
  - Kamal has no UI, deploys any Docker image over SSH, and is Rails-centric in its docs.
  - Sources: [getdeploying](https://getdeploying.com/guides/coolify-vs-dokploy); [bitdoze](https://www.bitdoze.com/coolify-vs-dokploy-vs-kamal-2/); [LogRocket](https://blog.logrocket.com/dokploy-vs-coolify-production/). Several comparison pages come from vendors.

### Inferences
- **Fit ranking for the current architecture (single process + disk):**
  1. Fly.io: Frankfurt/Amsterdam/Stockholm, cheap, volumes plus snapshots, a Dockerfile deploy. Caveat: a Fly volume is tied to one physical host, so you need your own backups (Litestream).
  2. Hetzner VPS + Dokploy or Kamal: cheapest per GB RAM, a German company, and the app already runs on a VPS. The trade-off is that you handle OS patching yourself, plus 2026 capacity limits.
  3. Render: Frankfurt, simple, $25 + $0.25/GB disk. Note that a Render service with a disk cannot scale beyond one instance or do zero-downtime deploys. This comes from earlier Render docs and was not re-verified.
  4. Railway: Amsterdam only, usage-priced. About 2 GB RAM + 0.5 vCPU ≈ $30/mo.
  5. Northflank: $24 for 1 vCPU/2 GB. UK-incorporated.
- DigitalOcean App Platform and Vercel/Netlify are not fits without a refactor.
- Copenhagen: none of the checked PaaS platforms has a Copenhagen region. Stockholm (Fly arn) or Amsterdam/Frankfurt are the closest. Latency from Denmark to any of these is low enough not to matter for an app whose work is slow AI calls.
- Downtime: every single-volume option has a few seconds of downtime on deploy, and in-flight in-memory jobs are lost on restart unless jobs are persisted or drained.

### Gaps
- Live Fly.io regional price table for ams/arn (only fra was shown).
- Exact Hetzner volume and primary-IPv4 prices after the 2026 changes. The official price-adjustment doc URL returned 404 when fetched.
- Render's region list and disk limitations, from current docs.
- Koyeb volume pricing, and Scaleway/OVH container + volume pricing.
- DigitalOcean Droplet and UpCloud prices.

## Q2. Does Vercel (or Netlify) fit, and what would need to change? Is a hybrid possible?

### Takeaway
Not as-is. Vercel Functions are ephemeral, with no persistent local disk, so in-memory jobs, the SQLite file and local images cannot live there. Function duration is capped at 300 s on Hobby, 800 s on Pro, and up to 30 min on Pro with an extended-duration beta. A hybrid with the UI and API on Vercel and a worker plus storage elsewhere is possible, but only after externalising the DB, files and job queue. At that point the app no longer needs Vercel specifically.

### Cited Findings
- Vercel Functions max duration is 300 s on Hobby. Pro defaults to 300 s with an 800 s max, and an extended 1800 s max is in beta and requires Fluid compute. A Vercel changelog says Pro/Enterprise functions can run up to 30 min. — [Vercel duration docs](https://vercel.com/docs/functions/configuring-functions/duration); [Vercel changelog](https://vercel.com/changelog/higher-defaults-and-limits-for-vercel-functions-running-fluid-compute)
- Fluid compute (the default for new projects) bills active CPU time and provisioned memory separately, and Hobby includes monthly allowances. — [Vercel Fluid compute](https://vercel.com/docs/fluid-compute.md)
- Next.js docs: when self-hosted, the cache is on each instance's local disk, which "works automatically for a single self-hosted `next start` instance with persistent local disk". On ephemeral or serverless compute, the cache is per-instance and short-lived. Callbacks registered with `after()` that are still running when the shutdown drain ends "are lost", and the docs point to a separate Background Jobs guide for work that must complete (doc lastUpdated 2026-12-03). — [Next.js self-hosting guide](https://nextjs.org/docs/app/guides/self-hosting)

### Inferences
- Moving to Vercel would require:
  - SQLite → hosted DB: Postgres such as Neon or Supabase, or Turso/libSQL.
  - Local images → object storage (R2/S3).
  - In-memory jobs → a durable queue or workflow service, since the try-on generation jobs outlive a request.
  - onnxruntime-node segmentation → moved off the function, or bundled within function size limits. Function size limits were not checked.
- A hybrid is the realistic Vercel shape: Next.js UI on Vercel (fra1) plus a small always-on worker on Fly/Hetzner that does ONNX and sharp, talks to fal/OpenRouter, and writes to Postgres and R2. It adds cost and complexity with no clear benefit at 100-10k users. Recommend it only if CDN or edge performance or preview deployments become important.
- Netlify has the same serverless model and was not separately researched. Expect the same conclusion.

### Gaps
- Vercel regional (fra1) pricing table, function bundle size limits, and Pro plan seat price (not fetched).
- Netlify specifics.

## Q3. Native module concerns: sharp and onnxruntime-node on Alpine vs Debian; memory needs

### Takeaway
Use a Debian-based (glibc) Node image such as `node:22-bookworm-slim`, not Alpine. onnxruntime-node ships prebuilt binaries only for Windows/Linux/macOS x64 and arm64, and there is no evidence of musl (Alpine) builds. sharp works on both, but Next.js warns about memory use with sharp on glibc, which a memory-allocator setting fixes.

### Cited Findings
- onnxruntime-node prebuilt binaries: Windows, Linux and macOS, each x64 and arm64. The CPU execution provider works on all six, and CUDA 12 is Linux x64 only. Node 16+ is supported and 20+ is recommended. The README does not mention musl/Alpine. — [onnxruntime js/node README](https://github.com/microsoft/onnxruntime/tree/main/js/node)
- The general pattern: normal Linux prebuilds of native Node modules target glibc and fail on Alpine (musl). tfjs-node fails because Alpine lacks `ld-linux-x86-64.so.2`. Hugging Face users report `@huggingface/transformers`, which depends on onnxruntime-node, "won't run under node-alpine". — [misskey #8961](https://github.com/misskey-dev/misskey/issues/8961); [HF forum](https://discuss.huggingface.co/t/huggingface-transformers-library-wont-run-under-node-alpine/112570)
- sharp has shipped prebuilt musl binaries since v0.30, so it works on Alpine. Next.js standalone output needs sharp installed, and Alpine users have hit "Cannot find module" for the musl variant when it was not installed for that platform. — [DEV: sharp on Alpine](https://dev.to/sendotltd/sharp-on-alpine-without-tears-a-260-mb-image-resize-api-in-hono-52ph); [Next.js discussion #40125](https://github.com/vercel/next.js/discussions/40125); [Next.js sharp-missing message](https://nextjs.org/docs/messages/sharp-missing-in-production)
- "On glibc-based Linux systems, Image Optimization may require additional configuration to prevent excessive memory usage." This links to sharp's Linux memory-allocator docs, which recommend jemalloc, for example via `LD_PRELOAD`. — [Next.js self-hosting](https://nextjs.org/docs/app/guides/self-hosting)

### Inferences
- Recommended image: `node:22-bookworm-slim` (Debian). Install with `npm ci` inside the image, so that the linux-x64 or linux-arm64 sharp and onnxruntime-node binaries are fetched for the target, not copied from a dev machine. Consider jemalloc to tame sharp fragmentation.
- ARM (Hetzner CAX, Fly arm) should work, since both libraries ship linux-arm64 binaries. Test before switching.
- Memory sizing is my estimate, not measured. Next.js server + better-sqlite3 + onnxruntime session for a 29 MB model + sharp buffers for multi-MP photos is plausibly 400-800 MB at peak with a few concurrent jobs. **2 GB RAM is the safe floor**, and 1 GB risks OOM, especially with Coolify on the same box. The user should measure RSS on the current VPS (`ps`/`/proc/<pid>/status`) under load.

### Gaps
- No official onnxruntime statement on musl. I inferred it from the platform list and community reports.
- No measured memory figures for this app.

## Q4. SQLite in production: Litestream / LiteFS / Turso; when to move to Postgres and object storage

### Takeaway
For a single instance, keep SQLite and add Litestream (v0.5.x, Oct 2025+) to stream the WAL continuously to S3-compatible storage (Hetzner Object Storage or R2 EU) for point-in-time restore. LiteFS has effectively been de-emphasised by Fly. Move user images to object storage early, because that is cheap and decouples disk from instance. Move to Postgres when you need more than one app instance, zero-downtime deploys, or a separate worker process writing to the DB.

### Cited Findings
- Litestream v0.5.0 (Oct 2025) folded LiteFS learnings, including the LTX format, back into Litestream. v0.5.1 revamped storage for better efficiency and restore times, and v0.5.2 added MinIO S3 support. — [Fly blog: Litestream v0.5.0](https://fly.io/blog/litestream-v050-is-here/); [Fly community v0.5.1](https://community.fly.io/t/litestream-v0-5-1-released/26176); [x-cmd summary](https://www.x-cmd.com/blog/251016)
- Caution: mtlynch noted that Fly paused Litestream for ~2 years in favour of LiteFS, and advised waiting for a further release after a bumpy 0.5.0 migration. That was written at 0.5.0; later point releases exist. — [mtlynch](https://mtlynch.io/notes/hold-off-on-litestream-0.5.0/)
- Fly also published "Litestream VFS" (read replicas / reading directly from object storage). — [Fly blog: Litestream VFS](https://fly.io/blog/litestream-vfs/)
- LiteFS: a Fly community thread is titled "Sunsetting LiteFS Cloud" (April 2025). I found no official statement on LiteFS itself. — [Fly community sqlite tag](https://community.fly.io/tag/sqlite)
- Object storage:
  - R2 Standard costs $0.015/GB-mo and Infrequent Access $0.01/GB-mo, with free egress.
  - R2 offers an "eu" jurisdiction that guarantees data stays in the EU, though Cloudflare is a US company (a CLOUD Act concern raised by EU-hosting competitors).
  - Hetzner Object Storage costs ~EUR 6.49/mo base including 1 TB storage and 1 TB egress, then ~EUR 1/TB egress. These figures are from third-party sources, not Hetzner's page.
  - Sources: [sota.io R2 article](https://sota.io/blog/cloudflare-r2-eu-alternative-gdpr-cloud-act-object-storage-2026); [flagbase R2 vs Hetzner](https://flagbase-dev.pages.dev/storage/cloudflare-r2-vs-hetzner-object-storage); [Filebase R2 pricing 2026](https://filebase.com/blog/cloudflare-r2-pricing-costs-savings-and-alternatives-in-2026/)
- Managed Postgres:
  - Supabase Pro is $25/org/mo plus per-project compute, and Frankfurt is an available region.
  - Neon is usage-based. One 2026 guide quotes $0.106/CU-hour on Launch, possibly stale, and third-party figures conflict.
  - Render Postgres costs $19/mo for 1 GB RAM.
  - Sources: [Supabase pricing](https://supabase.com/pricing); [Neon pricing](https://neon.com/pricing); [toolradar comparison](https://toolradar.com/guides/serverless-postgres-pricing-compared); [Render pricing](https://render.com/pricing)

### Inferences
- **Phase 1 (launch):** SQLite + WAL on a volume, with Litestream to EU object storage (Hetzner OS in Falkenstein/Nuremberg/Helsinki, or R2 with the `eu` jurisdiction), plus the platform's nightly volume snapshots. Total cost is a few EUR/mo.
- **Phase 2 (images):** write uploads and results to object storage with private buckets and signed URLs. This removes disk growth as a scaling limit and makes GDPR deletion auditable. For face/body photos, prefer an EU-owned provider (Hetzner) or R2 EU jurisdiction plus a DPA.
- **Phase 3 (horizontal scale):**
  - SQLite → Postgres (Neon/Supabase Frankfurt, or self-hosted).
  - In-memory jobs → a durable queue: a Postgres-backed queue such as pg-boss or Graphile Worker avoids new infrastructure, or BullMQ + Redis.
  - Split the web and worker processes (the worker runs ONNX + sharp), then run 2+ web instances with `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY`, `deploymentId` and a shared cache handler, as the Next.js multi-server docs require. — [Next.js self-hosting](https://nextjs.org/docs/app/guides/self-hosting)
- Turso (libSQL) is an alternative that keeps SQLite semantics with a hosted primary. I did not research its pricing or EU regions here.
- Trigger for Phase 3: realistically not before thousands of active users. One 2 vCPU box can handle a lot when the heavy generation work is outsourced to fal/OpenRouter. The real bottlenecks are concurrent ONNX segmentations (CPU) and deploy downtime.

### Gaps
- Turso pricing and EU regions; Neon's current price sheet; Hetzner Object Storage official price page.
- Whether Litestream 0.5.x is now considered production-stable (no 2026 source found).

## Q5. Domain, TLS, CDN, uptime monitoring, error tracking: a typical low-cost stack

### Takeaway
I did not fetch current pricing pages for Cloudflare, Sentry or uptime tools in this pass, so the items below come from general knowledge and are **unverified for 2026**. The typical low-cost stack is a .dk or .com domain, Cloudflare free (DNS, proxy/CDN, TLS) in front of the origin, a Caddy or platform-managed TLS reverse proxy, the free tiers of Sentry, UptimeRobot or Better Stack, and Litestream backups.

### Cited Findings
- Next.js recommends a reverse proxy such as nginx in front of `next start` to handle malformed requests, slowloris attacks, payload limits and rate limiting. Proxies must disable buffering for streaming (`X-Accel-Buffering: no`). Dynamic pages send `Cache-Control: private, no-store`, so a CDN will not cache user-specific pages, while hashed static assets are immutable and CDN-cacheable. — [Next.js self-hosting](https://nextjs.org/docs/app/guides/self-hosting)
- Fly.io includes the first 10 single-hostname TLS certificates free. — [Fly.io pricing](https://docs.fly.io/about/pricing)

### Inferences
- PaaS options (Fly, Render, Railway, Northflank) terminate TLS automatically. On a VPS, Dokploy/Coolify (Traefik) or Caddy handle Let's Encrypt automatically.
- Cloudflare proxying adds DDoS protection and hides the origin IP. Today the app is loopback-only behind an SSH tunnel, so production needs real auth and rate limiting in front of the expensive AI endpoints.
- Indicative costs, **unverified**:
  - Domain: ~EUR 10-15/yr.
  - Cloudflare Free: EUR 0.
  - Sentry Developer (free) tier: EUR 0. EU data region is selectable at org creation, which matters given the photo/PII context.
  - UptimeRobot or Better Stack free tier: EUR 0.

### Gaps
- Current Sentry, Better Stack, UptimeRobot and Cloudflare plan prices and limits for 2026 (not fetched).
- .dk domain registration price (Punktum dk).

## Q6. Estimated monthly hosting cost at ~100 users vs ~10k users (excluding AI API costs)

### Takeaway
At launch (~100 users), hosting is roughly **EUR/USD 10-35 per month** depending on platform. At ~10k users with the same single-box architecture plus object storage, it is roughly **$50-150/mo**. If refactored to multiple instances with managed Postgres, it is **$150-400/mo**. All of these are my estimates built from the prices above, not quotes. AI API spend will dwarf hosting at every stage.

### Cited Findings (price inputs)
- Fly fra: shared-cpu-1x/1 GB $7.73, shared-cpu-2x/2 GB $13.39 (likely slightly more in fra), volume $0.15/GB, egress $0.02/GB. — [Fly.io pricing](https://docs.fly.io/about/pricing)
- Hetzner CX23 EUR 5.49 / CAX11 EUR 5.99 after June 2026 (availability constrained). — [wz-it](https://wz-it.com/en/blog/hetzner-price-increase-june-2026-cpx-ccx-alternatives/)
- Render: 1 CPU/2 GB $25, disk $0.25/GB, Pro workspace $25. — [Render pricing](https://render.com/pricing)
- Railway: ~$10/GB RAM, ~$20/vCPU, volume ~$0.15/GB, plan $5 or $20. — [Railway pricing](https://railway.com/pricing)
- Northflank: 1 vCPU/2 GB $24, disk $0.117/GiB. — [Northflank pricing](https://northflank.com/pricing)
- R2: $0.015/GB-mo, free egress. Hetzner OS: ~EUR 6.49/mo for 1 TB. — [Filebase](https://filebase.com/blog/cloudflare-r2-pricing-costs-savings-and-alternatives-in-2026/); [flagbase](https://flagbase-dev.pages.dev/storage/cloudflare-r2-vs-hetzner-object-storage)
- Supabase Pro $25/mo + compute. — [Supabase pricing](https://supabase.com/pricing)

### Inferences (worked estimates, excl. VAT, excl. AI APIs)
**~100 users** (assume ~10-20 GB of images, low traffic):

| Option | Estimated cost |
|---|---|
| Hetzner 2 vCPU/4 GB-class VPS (CX23 if orderable) + Dokploy + IPv4 + Hetzner OS for Litestream/backups | ≈ EUR 6 + ~0.5 + 6.49 ≈ **EUR 13/mo** |
| Fly fra shared-cpu-2x 2 GB + 20 GB volume + snapshots + R2 for backups | ≈ $14-16 + $3 + ~$1 ≈ **$18-20/mo** |
| Render 1 CPU/2 GB + 20 GB disk on Hobby workspace | ≈ $25 + $5 ≈ **$30/mo**, or $55 on Pro |
| Railway Hobby, ~2 GB RAM + ~0.5 vCPU avg + 20 GB volume | ≈ **$30-35/mo** |

Add ~EUR 1/mo for the domain. Monitoring, CDN and errors are EUR 0 on free tiers (unverified).

**~10k registered users** (assume a few hundred DAU, maybe 0.5-2 TB of images if originals and results are kept; heavier ONNX CPU load). Two paths:

- **Same single-box architecture**, scaled up to 4 vCPU/8 GB, with images in object storage:
  - Fly performance or shared-cpu-4x 8 GB ≈ $40-60/mo, plus R2 1 TB ≈ $15/mo.
  - Hetzner dedicated-vCPU CCX-class from EUR 36.99 (post-increase prices on CPX are now high), plus Hetzner OS ≈ EUR 6.49-13/mo.
  - Render 2 CPU/4 GB $85 + Pro $25 + disk.
  - Range ≈ **$50-150/mo**.
- **Refactored for horizontal scale**: 2 web instances + 1 worker + managed Postgres (Supabase Pro $25 + compute, or Render PG $40) + object storage + Sentry Team paid tier (unverified) + uptime paid tier ≈ **$150-400/mo**.

Egress is a cost driver if images are served from the origin. Fly at $0.02/GB is cheap. Render at $0.15/GB and Northflank at $0.06/GB add up. R2 with free egress plus a Cloudflare CDN in front removes this.

### Gaps
- No real usage data: images per user, image sizes, retention policy, DAU/MAU. The estimates depend heavily on these, so the user should apply their own numbers.
- 2026 prices for Fly performance CPUs, Hetzner CCX after the increases, and paid Sentry/monitoring tiers were not verified.
