# Multi-user launch requirements for StyleLocal (Denmark/EU, as of December 2026)

Scope: what a Denmark-based consumer AI outfit try-on web app (Next.js + SQLite, face/full-body photo uploads sent to US sub-processors OpenRouter / fal.ai running Gemini / FLUX) needs to launch as a paid multi-user service. **This is research, not legal advice.** Items marked "background knowledge, not verified this session" come from general knowledge of the law and should be checked against the primary source (and ideally a Danish lawyer / revisor) before relying on them.

Research budget note: 15 tool calls. Payments, AI Act timing and the withdrawal-right rule were verified against primary or law-firm sources. Auth pricing beyond Clerk, the Danish VAT/CVR thresholds and the moderation-tool pricing were not verified this session and are flagged.

---

## 1. Authentication for a self-hosted Next.js app

### Takeaway
For a small, cost-sensitive EU app, a self-hosted open-source library (Better Auth, or Auth.js) keeps user data in your own EU-hosted database at zero licence cost. Clerk is faster to integrate but is a US-hosted SaaS with per-user pricing, which adds another US sub-processor to the GDPR paperwork. Magic-link email login and passkeys both fit well with a "few free generations then buy credits" flow.

### Cited Findings
- Clerk now bills on "monthly retained users" (users who come back at least one day after signing up) instead of raw MAU — [Clerk pricing](https://clerk.com/pricing.md); [Clerk pricing explained](https://clerk.com/articles/clerk-pricing-explained.md)
- Free-tier size conflicts between sources. Older pages say 10,000 free MAU ([Clerk dev.to post](https://dev.to/clerk/updated-pricing-10000-maus-free-and-a-new-pro-plan-5gaa)). Secondary sources say the Hobby/free tier became 50,000 monthly retained users from 5 February 2026 ([SuperTokens guide](https://supertokens.com/blog/clerk-pricing-the-complete-guide); [Activepieces](https://www.activepieces.com/blog/clerk-pricing-2026-free-pro-and-business-plans.md)). Pro is roughly $25/month plus about $0.02 per extra user — [WorkOS on Clerk pricing](https://workos.com/blog/clerk-pricing). Confirm on clerk.com/pricing.

### Inferences
- Better Auth (open-source, MIT, self-hosted, TypeScript, supports SQLite via adapters, has email magic-link, passkey and organisation plugins) costs nothing in licences and keeps auth data on your own server, so no extra DPA or US transfer. *Background knowledge, not verified this session.* The Auth.js (NextAuth) project was announced in 2025 as moving under the Better Auth team's stewardship, which makes Better Auth the forward-looking choice for new Next.js projects. *Not verified this session.*
- Supabase Auth: free tier historically 50,000 MAU, Pro plan about $25/month including 100,000 MAU, with an EU region (for example Frankfurt) available. It fits less well because StyleLocal uses SQLite, not Postgres. *Not verified this session.*
- Recommended choice: Better Auth with email magic link plus optional passkeys, optional Google sign-in, and email sent through an EU-friendly provider (for example Postmark, Resend or Brevo). Effort: roughly 1–3 developer-days, including migrating the single-owner data model to per-user rows (user_id on photos, generations and credits).
- Moving from SQLite to multi-user: SQLite in WAL mode handles modest concurrency on one server. Litestream backups or a move to Postgres/Turso becomes relevant if the app runs on several instances (for example serverless). Store uploaded photos in per-user, non-public storage, not in /public.

### Gaps
- Better Auth and Supabase current pricing/feature pages were not fetched. Clerk's EU data-residency offering was not confirmed (historically Clerk has been US-hosted).

---

## 2. Payments for credit packs: Stripe vs Merchant-of-Record (MoR)

### Takeaway
There are two realistic routes. (a) **Stripe Payments + Checkout + Stripe Tax**: cheapest, supports MobilePay, Apple Pay and Google Pay, but you are the seller and must register for and file EU VAT (OSS) yourself. (b) **Stripe Managed Payments**: Stripe's own MoR, available to Danish businesses and with an explicit tax code for "AI as a Service – personal use". It costs an extra 3.5% but Stripe handles VAT in 80+ countries, fraud, disputes and statutory cooling-off periods. **Paddle is risky for this product**: its policy reportedly bars likeness/face manipulation. **Lemon Squeezy is shutting down** (no new stores since Nov 2026, stops processing 31 March 2027). Polar puts "AI content generation" under restricted/closer review and bans face swaps and deepfakes.

### Cited Findings
**Stripe Managed Payments (MoR)**
- Stripe's MoR handles sales tax/VAT/GST compliance in 80+ countries, fraud prevention, dispute handling and transaction-level customer support. It works with Checkout and Payment Links (not Elements or advanced PaymentIntents flows, and not Connect) — [Stripe docs: Managed Payments](https://docs.stripe.com/payments/managed-payments)
- Denmark (DK) is a supported business location. Supported products are fully automated digital products, including tax code `txcd_10105001` "Artificial Intelligence as a Service (AIaaS) – Cloud Based – Personal Use … (such as LLMs, image generators, or chatbots)". Customers in 195+ countries can buy — [Stripe docs: eligibility](https://docs.stripe.com/payments/managed-payments/eligibility.md)
- Stripe "may issue refunds in certain cases within 60 days of purchase" and "applies consumer protection requirements, such as regionally mandated cooling-off periods" — [Stripe docs: eligibility](https://docs.stripe.com/payments/managed-payments/eligibility.md)
- Fee: the payment method's normal processing fee **plus 3.5%** of the full transaction amount, including tax. Radar Standard fraud screening is included — [Stripe support: Managed Payments pricing](https://support.stripe.com/questions/managed-payments-pricing); [Stripe Managed Payments pricing](https://stripe.com/managed-payments/pricing)
- The MoR legal entity is a Stripe affiliate (Lemon Squeezy LLC per the service terms, with fees invoiced by "Sold through Link, LLC") — [Stripe Managed Payments terms](https://stripe.com/nz/legal/managed-payments); [Stripe support](https://support.stripe.com/questions/why-is-sold-through-link-llc-the-legal-entity-on-my-invoice-for-stripe-managed-payments-fees)
- A secondary source says Managed Payments became generally available in April 2026 after a February 2026 public preview — [PayPro Global explainer](https://payproglobal.com/answers/what-is-stripe-managed-payments/) (not confirmed by a Stripe primary source)

**Lemon Squeezy**
- Lemon Squeezy's own 2026 update directs users to Stripe Managed Payments — [Lemon Squeezy 2026 update](https://www.lemonsqueezy.com/blog/2026-update)
- New store sign-ups closed 16 November 2026, and payment processing stops 31 March 2027 — [Rework](https://resources.rework.com/tools/billing-revenue/best-lemon-squeezy-alternatives); [Dodo Payments](https://dodopayments.com/blogs/lemon-squeezy-vs-stripe/) (both competitor sources). **Do not start on Lemon Squeezy.**

**Stripe direct (you are the merchant) + MobilePay**
- Stripe supports MobilePay for Denmark-registered businesses. Costs are the standard Stripe processing fee plus a MobilePay transaction fee plus a monthly MobilePay membership fee — [Stripe docs: MobilePay](https://docs.stripe.com/payments/mobilepay). One Stripe page puts the membership fee at a fixed DKK 35/month — [Stripe edge docs](https://edge-docs.stripe.com/payments/mobilepay)
- Stripe does not support the Dankort network. Co-branded Visa/Dankort cards are processed as Visa — [Stripe docs: MobilePay](https://docs.stripe.com/payments/mobilepay.md)
- A Stripe docs version says MobilePay will be renamed Vipps from 12 January 2027 — [Stripe docs (en-GB)](https://docs.stripe.com/payments/mobilepay?locale=en-GB)
- AI content generators are generally accepted on Stripe, which has no AI-specific restriction — [Freemius, Nov 2026](https://freemius.com/blog/payment-platform-restrictions-ai-apps/)

**Paddle**
- Standard price 5% + 50¢ per transaction. Sources conflict on small transactions under $10 (10%, or "contact us") — [Paddle pricing](https://www.paddle.com/pricing); [checkoutpage.com](https://checkoutpage.com/blog/paddle-pricing)
- Acceptability conflicts between sources. Freemius says "Paddle explicitly prohibits AI image generators, deepfake tools, and voice cloning products", with deepfake defined as "any product that generates or manipulates realistic human likenesses" — [Freemius](https://freemius.com/blog/payment-platform-restrictions-ai-apps/). Aliteq says Paddle's AUP (updated 13 April 2026) restricts human-like faces and bars face swaps, deepfakes and use of someone's likeness without consent, without a blanket ban on image generators — [Aliteq](https://aliteq.com/stripe-vs-paddle-vs-lemon-squeezy-ai-saas-2026). Paddle's own AI page: [developer.paddle.com AI companies](https://developer.paddle.com/get-started/how-paddle-works/ai-companies). Either reading makes a "put the user's face into new outfits" app a likely rejection.

**Polar**
- "Content generation that … enables face swaps or deep fakes, or produces adult content" is an unacceptable business. "AI Content Generation tools (text, image, video, voice)" are restricted (closer review, may be refused) — [Polar acceptable use](https://polar.sh/docs/merchant-of-record/acceptable-use)

### Inferences
- **Recommended:** Stripe Checkout with Stripe Managed Payments, tax code `txcd_10105001`, as one-off credit packs (for example DKK 49 / 99 / 199). At a DKK 49 pack, extra MoR cost ≈ 3.5% ≈ DKK 1.7. That is worth it to avoid OSS filing, consumer cooling-off handling and chargeback work, as long as volume is small. Check whether MobilePay is offered under Managed Payments; the Managed Payments payment-method list was not retrieved.
- Alternative if margins matter or MobilePay is essential: plain Stripe (EEA cards around 1.5% + DKK 1.80 historically; *not verified*) plus Stripe Tax (historically about 0.5% per transaction; *not verified*), with you registered for VAT and OSS.
- Creem and FastSpring were not researched this session. Treat any MoR's AUP for "likeness" clauses as the deciding factor, and email sales/compliance with an exact product description before integrating.
- A credit ledger table (user_id, delta, reason, stripe_session_id) updated only from the Stripe `checkout.session.completed` webhook is the standard pattern. Free generations should be granted per verified account, not per browser, to limit abuse.

### Gaps
- Exact Stripe EEA card and MobilePay per-transaction prices for Denmark; payment methods supported inside Managed Payments; Creem and FastSpring AI policies and fees; Paddle's primary AUP text (the URL tried returned 404).

---

## 3. EU VAT (Danish moms 25%, OSS) and Danish business setup

### Takeaway
B2C digital services are taxed at the **customer's** country VAT rate. Denmark's rate is 25%. Below a combined EU-wide €10,000 per year of cross-border B2C digital sales, a Danish seller may charge Danish VAT on everything. Above that, use the One-Stop-Shop (OSS) via Skat. An MoR (Stripe Managed Payments) removes this burden, because the MoR is the seller for VAT purposes.

### Cited Findings
- Stripe Managed Payments takes on indirect-tax compliance (VAT etc.) in 80+ countries; outside it, Stripe Tax is the tool to use — [Stripe docs](https://docs.stripe.com/payments/managed-payments)

### Inferences (background knowledge, not verified this session — confirm on skat.dk / virk.dk)
- **CVR:** register an enkeltmandsvirksomhed (sole proprietorship, free, same-day on virk.dk, personal unlimited liability) or an ApS (minimum share capital DKK 20,000, limited liability, more bookkeeping/annual report cost). Given the legal exposure of a face-photo AI product (GDPR fines, misuse claims), an ApS limits personal liability. This deserves a conversation with a revisor.
- **VAT registration:** mandatory once taxable turnover exceeds **DKK 50,000 over a rolling 12 months**. Voluntary earlier registration is possible. With an MoR, your sales to the MoR are a B2B supply to the MoR, so ask the revisor how this affects your own VAT position.
- **OSS (Union scheme):** register through Skat (virk.dk), file quarterly, pay the VAT of each EU customer country. EU-wide threshold €10,000/year for cross-border B2C digital services.
- **Price display:** Danish consumer prices must be shown including VAT and all mandatory fees (total price), in DKK for the Danish market.
- **Bookkeeping law (bogføringsloven):** digital bookkeeping system requirements are being phased in for businesses, by turnover and type. Check whether they apply.
- **Affiliate income (Magasin.dk links):** taxable business income. Affiliate commissions from a Danish network may involve VAT invoicing. Ask the revisor.

### Gaps
- Not fetched from skat.dk/virk.dk this session: exact current thresholds, OSS filing deadlines, digital bookkeeping requirement timelines.

---

## 4. Danish consumer law for digital content (withdrawal right, price display)

### Takeaway
Distance sales carry a 14-day withdrawal right (fortrydelsesret). For digital content delivered immediately, the right lapses only if, **before delivery**, the consumer gives **express prior consent** to immediate performance **and acknowledges** losing the right, and the trader then sends a **confirmation on a durable medium** (for example the receipt email). All three are required, and the trader must be able to prove them.

### Cited Findings
- Forbrugeraftaleloven § 18, stk. 2, nr. 13: the withdrawal right does not apply to digital content not supplied on a physical medium if performance has begun with the consumer's prior express consent and acknowledgement that the right is thereby lost, and the trader has provided confirmation under § 10 — [danskelove.dk § 18](https://danskelove.dk/forbrugeraftaleloven/18); [Forbrugerklagenævnet practice overview](https://www.lovguiden.dk/praksisoversigt/forbrugerklagenaevnet/forbrugerklage-digitalt-indhold-tjenester)
- CJEU case C-641/19 (summarised by Forbrugerombudsmanden) confirms the same core: consent plus acknowledgement — [Forbrugerombudsmanden C-641/19](https://forbrugerombudsmanden.dk/media/e1veitsn/2020-sag-c-641-19-pe-digital.pdf)
- A 2024 bill (L 185) proposes a new § 20 a on a "withdrawal function" (the EU-mandated withdrawal button); adoption and start date not verified — [L 185 som fremsat](https://eu.dk/ripdf/samling/20241/lovforslag/l185/20241_l185_som_fremsat.pdf)
- Stripe Managed Payments says it applies regionally mandated cooling-off periods itself — [Stripe docs](https://docs.stripe.com/payments/managed-payments/eligibility.md)

### Inferences
- Implementation: an unticked checkbox at checkout reading something like "Jeg anmoder om, at kreditterne leveres straks, og anerkender, at jeg dermed mister min fortrydelsesret". Log the timestamp. Repeat the statement in the order-confirmation email.
- Legal point to confirm with a lawyer: whether **unused** credits count as content "whose performance has begun". A conservative approach is to refund unused credits on request within 14 days. That costs little, since generation cost is $0.01–0.04/image.
- The EU "withdrawal button" from Directive (EU) 2023/2673 applies to online contracts from **19 June 2026** (background knowledge, not verified this session). The proposed § 20 a appears to transpose it. If you are the merchant, a visible "Fortryd aftale" function may be required. Check.
- Credits should not expire too quickly. Unexplained expiry of prepaid credits is an area consumer authorities scrutinise. State expiry clearly, if any.

### Gaps
- Consolidated current text of forbrugeraftaleloven (retsinformation.dk) not fetched; status of L 185 / § 20 a not confirmed.

---

## 5. GDPR for face and full-body photos

### Takeaway
A photo of a face is ordinary personal data. It becomes **biometric (Article 9 special-category) data** only when processed through "specific technical processing" **to uniquely identify or authenticate** a person. Generating try-on images is not identification, so StyleLocal is probably not processing Art. 9 data *if* it does not extract face templates/embeddings for matching. However, (a) BIPA-style US litigation shows regulators and courts look hard at try-on features, (b) photos can reveal special-category information indirectly (health, religion, ethnicity), and (c) the outputs are realistic likeness manipulations. **Practical advice: treat it as high-risk.** Get explicit, separate consent for the upload, write a DPIA, minimise retention and sign DPAs with every sub-processor.

### Cited Findings
- Datatilsynet decisions: facial images are sensitive data when processed to uniquely identify someone, and access to a service may not be made conditional on consenting to biometric processing (fitness centre case, 3 July 2024) — [Lovguiden summary of Datatilsynet 03-07-2024](https://www.lovguiden.dk/dokument/datatilsynet/03-07-2024-gyldighed-af-samtykke-til-ansigtsgenkendelse-i-fitnesscentre)
- EDPB biometrics overview (Danish) — [EDPB biometrics](https://www.edpb.europa.eu/topics/ai-and-technology/biometrics_da)
- Law firms: in virtual try-on, facial scans/geometry trigger combined Art. 6 and Art. 9 GDPR analysis, and litigation exposure is rising — [White & Case](https://www.whitecase.com/insight-alert/beauty-fashion-tech-tools-ai-driven-hyper-personalization-and-rising-data-privacy); [Withers](https://www.withersworldwide.com/en-gb/insight/read/virtual-try-on-tools-can-you-stop-brands-trying-it-on-with-consumers)
- US BIPA try-on suits: Louis Vuitton (notice/consent claims survived dismissal, S.D.N.Y. Dec 2022); Estée Lauder/Too Faced proceeded; Dior dismissed under the healthcare exemption; damages $1,000–$5,000 per violation — [Northwestern JTIP](https://jtip.law.northwestern.edu/2023/11/06/companies-face-massive-biometric-information-privacy-act-bipa-allegations-with-virtual-try-on-technology/); [ArentFox Schiff](https://www.afslaw.com/perspectives/alerts/biometric-privacy-class-actions-take-aim-virtual-try-retailers). Relevant if US users sign up (consider geo-limiting to EU/EEA).

### Inferences (legal text from background knowledge — verify on EUR-Lex)
- GDPR Art. 4(14) defines biometric data as data "resulting from specific technical processing … which allow or confirm the unique identification" of a person. Recital 51: photographs are biometric data only when processed through specific technical means allowing unique identification — [GDPR on EUR-Lex](https://eur-lex.europa.eu/eli/reg/2016/679/oj)
- **Lawful basis:** Art. 6(1)(b) contract for running the paid service. For the photo itself, use **explicit consent** (Art. 9(2)(a) standard) anyway, as belt-and-braces. It also covers incidental special-category inferences and is what users expect. Consent must be separate from the terms, withdrawable, and withdrawal must trigger deletion.
- **DPIA (Art. 35):** strongly advisable and likely required (new technology + facial images + possibly vulnerable users + transfers). Datatilsynet's DPIA list should be checked.
- **Processors / DPAs:** you need Art. 28 DPAs with the hosting provider, OpenRouter, fal.ai, the auth/email provider and Stripe, plus the downstream model providers (Google Gemini via OpenRouter, Black Forest Labs/fal for FLUX). Check each for: no training on inputs, retention period, zero-data-retention options, and sub-processor lists. OpenRouter lets you route to providers with no-logging / zero-data-retention policies; Google's paid Gemini API terms say paid-tier prompts are not used for training. *Not verified this session — check current DPAs.*
- **US transfers:** use the EU-US Data Privacy Framework where the recipient is self-certified (check dataprivacyframework.gov list for OpenRouter, fal, Google), otherwise SCCs plus a transfer impact assessment. DPF survived the General Court challenge (Latombe, Sept 2025), but an appeal to the CJEU was reported. *Background knowledge; flag the uncertainty.*
- **Retention:** delete source photos after generation or after a short window (for example 30 days), with a user "delete my photos/account" button. Do not keep photos for model training. Strip EXIF/GPS on upload.
- **Minors:** Denmark set the Art. 8 digital-consent age at **13** (databeskyttelsesloven § 6, stk. 2; background knowledge). For a paid service with face-photo manipulation and sexualisation risk, a **minimum age of 18** (or at least 16 with parental-consent caveats) in the ToS, with an age declaration at signup, is the safer product decision. Consumer contracts with minors under 18 are also legally fragile under Danish law (værgemålsloven).
- **Privacy policy** in Danish and English, naming each sub-processor and the US transfers. Keep a records-of-processing document (Art. 30).

### Gaps
- No primary Datatilsynet or EDPB guidance found that specifically addresses generative try-on (not identification). DPF certification status of OpenRouter and fal not checked. Current OpenRouter/fal DPA terms not fetched.

---

## 6. EU AI Act obligations (Art. 50 transparency)

### Takeaway
Article 50 transparency duties apply from **2 August 2026**. Under the AI Omnibus (Regulation (EU) 2026/1744, in force 27 July 2026), generative systems **already on the market before 2 August 2026** have until **2 December 2026** to meet Art. 50(2) machine-readable marking. Systems placed on the market after 2 August 2026 get no grace period. So by now (December 2026) the obligations are live. StyleLocal is most likely a **deployer** of the underlying models, and is arguably also a **provider** of a generative AI system offered under its own name. Its outputs are realistic manipulated images of real people, which fits the AI Act's "deep fake" definition. So: (1) ensure outputs carry machine-readable marks (C2PA metadata and/or watermark; Gemini images carry Google SynthID), and (2) visibly disclose that images are AI-generated/manipulated.

### Cited Findings
- Final Code of Practice on marking and labelling AI-generated content published 10 June 2026. It is voluntary and supports Art. 50 duties applying from 2 August 2026 — [Commission press release IP/26/1328](https://europa.eu/newsroom/ecpc-failover/pdf/ip-26-1328_en.pdf); [Commission policy page](https://digital-strategy.ec.europa.eu/en/policies/code-practice-ai-generated-content)
- The Code has two sections: Section 1 covers providers' marking/detection, Section 2 covers deployers' labelling of deepfakes and AI text — [Addleshaw Goddard](https://www.addleshawgoddard.com/en/insights/insights-briefings/2026/technology/eu-ai-act-code-practice-marking-labelling-ai-generated-content/)
- The final text calls for at least two layers of machine-readable marking under Art. 50(2) and a detection tool, and it provides EU icons for "fully AI-generated" and "AI-modified" content — [Freshfields](https://www.freshfields.com/en/our-thinking/blogs/technology-quotient/eu-ai-act-unpacked-33-the-final-code-of-practice-on-transparency-of-ai-generate-102n4yx)
- AI Omnibus published in the OJ on 24 July 2026 as Regulation (EU) 2026/1744, in force 27 July 2026. Art. 50(2) grace period runs until 2 December 2026, only for systems on the market before 2 August 2026 — [Cooley](https://cdp.cooley.com/digital-ai-omnibus-delays-key-deadlines-introduces-new-rules/); [Cuatrecasas](https://www.cuatrecasas.com/en/global/intellectual-property/art/digital-omnibus-ai-has-been-published); [Reed Smith](https://www.reedsmith.com/our-insights/blogs/viewpoints/102nbz0/transparency-obligations-for-ai-generated-content-the-code-of-practice-adequacy/). One DLA Piper table lists 2 December 2027, which appears to be an error — [DLA Piper](https://www.dlapiper.com/insights/publications/law-in-tech/2026/digital-omnibus-on-ai)
- The Omnibus also changes AI-literacy and other obligations; overview — [FPF timeline](https://fpf.org/blog/the-ai-act-implementation-timeline-what-changes-under-the-ai-omnibus); [iubenda](https://www.iubenda.com/en/blog/ai-omnibus-adopted-august-2-obligations-july-2026/)

### Inferences
- Practical steps: keep/attach C2PA "Content Credentials" metadata on downloads (do not strip the upstream provenance metadata when re-encoding); add a visible small "AI-generated" / EU "AI-modified" icon on shown and downloaded images; add "made with AI" text in share flows. Art. 50(4) deepfake disclosure is lighter for evidently artistic/creative works, but fashion try-on of real people should simply be labelled.
- Whether a thin wrapper around third-party models counts as a "provider" under Art. 50(2) is unsettled. Have a lawyer confirm. Labelling and metadata cost little either way.
- Fines for Art. 50 breaches: up to €15m / 3% of turnover (lower caps for SMEs). *Background knowledge.*
- StyleLocal is not "high-risk" under Annex III (no biometric identification/categorisation), as long as it does not infer sensitive characteristics from photos.

### Gaps
- No authoritative guidance on whether app-layer wrappers are "providers" for Art. 50(2). Commission Art. 50 guidelines status not checked.

---

## 7. Abuse prevention and Terms of Service essentials

### Takeaway
The main risks are (1) uploading someone else's photo without consent, (2) sexualised/nudity edits ("undress" misuse is the headline abuse case for image tools), and (3) minors in photos. Payment providers (Polar, Paddle) explicitly ban products that enable face swaps, deepfakes or adult content, so visible safeguards are both a legal and a payments-acceptance requirement.

### Cited Findings
- Payment AUPs ban likeness misuse and adult AI content: Polar ("enables face swaps or deep fakes, or produces adult content") — [Polar AUP](https://polar.sh/docs/merchant-of-record/acceptable-use); Paddle (likeness without consent, deepfakes) — [Aliteq](https://aliteq.com/stripe-vs-paddle-vs-lemon-squeezy-ai-saas-2026); [Freemius](https://freemius.com/blog/payment-platform-restrictions-ai-apps/)

### Inferences (tool names/prices not verified this session)
- **Layered moderation:**
  1. Prompt filter: block sexual/undress/minor-related terms in the "vibe" text, and/or run the prompt through a cheap LLM classifier or the OpenAI omni-moderation endpoint (free).
  2. Input image check before generation: nudity/minor detection with Google Cloud Vision SafeSearch, AWS Rekognition DetectModerationLabels (~$0.001/image), Sightengine, or Hive.
  3. Rely on upstream safety: Gemini image models have built-in safety filters that refuse sexualised edits of real people; fal's FLUX endpoints expose an `enable_safety_checker` flag. Keep it on.
  4. Output check with the same moderation API before showing results.
- **Own-photo assurance:** require a checkbox "This is a photo of me, or I have the person's consent", optionally a selfie-match. Note that face matching would itself be biometric processing, so avoid it unless necessary. Offer a report/takedown form and a contact email.
- **Age:** require 18+ (or 16+) declaration. Refuse photos where the detector flags a likely minor.
- **Rate limits and account verification** for free generations (email-verified, per account, CAPTCHA such as Cloudflare Turnstile, which is free).
- **ToS essentials:** eligibility/age; acceptable use (no others' photos without consent, no nudity/sexual content, no minors, no impersonation/harassment, no public figures); licence to process uploads only to provide the service; user owns outputs subject to model terms; AI-output disclaimer (not an accurate representation of fit/colour); credits terms (price incl. 25% moms, expiry, refund and withdrawal-right waiver wording); affiliate disclosure for Magasin.dk links (Danish marketing law requires clear marking of advertising/affiliate links); liability limits; Danish law and venue; reference to the EU ODR/complaint body (Nævnenes Hus / Forbrugerklagenævnet).
- **Digital Services Act:** as a hosting service of user content (even if not public), provide a notice-and-action mechanism and a single point of contact. Small/micro enterprises are exempt from many heavier duties. *Background knowledge.*
- Danish law: since 2024–2025 Denmark has been amending copyright law to give individuals rights over digital imitations of their face/voice ("deepfake law"), in force 2026 per reports. *Not verified this session — check status*, since it directly affects "photos of other people".

### Gaps
- Current pricing of Rekognition, Sightengine and Hive not checked. Status of the Danish deepfake/likeness amendment to ophavsretsloven not verified. Practices of competing try-on apps (for example Doji, Google's "Try on") not researched.

---

## Consolidated launch checklist (summary for the report writer)

1. **Company:** CVR on virk.dk (enkeltmandsvirksomhed now, or ApS for liability protection). VAT registration once over DKK 50k/12 months. Revisor review of MoR + affiliate VAT treatment.
2. **Auth:** Better Auth (free, self-hosted, magic link + passkeys), per-user data model, private photo storage.
3. **Payments:** Stripe Checkout + **Stripe Managed Payments** (DK supported, AIaaS tax code, +3.5%), or plain Stripe + Stripe Tax + OSS if MobilePay or margin matters. Avoid Lemon Squeezy (closing), and likely Paddle/Polar (likeness/deepfake clauses).
4. **Consumer law:** prices incl. 25% moms in DKK; withdrawal-right waiver checkbox + confirmation email; consider refunding unused credits; check the "withdrawal button" requirement.
5. **GDPR:** explicit separate consent for photo upload; DPIA; Art. 28 DPAs with OpenRouter, fal, Google/BFL, host, email, Stripe; DPF/SCC transfer basis; zero-retention routing; delete source photos quickly; privacy policy and ROPA; 18+ (or 16+) age gate.
6. **AI Act Art. 50 (live now):** keep C2PA/SynthID provenance metadata; visible "AI-generated" label/EU icon on outputs; follow the June 2026 Code of Practice.
7. **Abuse:** prompt + image moderation (input and output), consent checkbox for photos, minor/nudity refusal, report/takedown channel, rate limits.
8. **Get a lawyer to confirm:** provider-vs-deployer status under Art. 50; whether Art. 9 applies; the withdrawal-right waiver for unused credits; the Danish likeness/deepfake law; ToS and privacy policy text.
