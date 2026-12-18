# API Log in the TopNav — Notifications + Practice switcher ke saath

Patients / Scheduler / ProviderScheduler wala API Log ab **navbar** mein hai: bell (Notifications)
aur practice switcher ke bilkul saath, account chip se pehle.
Ye **app-wide** hai — sirf ek module ki nahi: har `fetch` call (patients, scheduler, provider
scheduler, auth, users, notifications, practices…) khud record hoti hai.

---

## 1. Kya kya files chahiye

| File | Kahan rakhna hai | Kaam |
|---|---|---|
| `apiLogStore.js` | `src/layout/Header/ApiLog/apiLogStore.js` | Recorder: `window.fetch` wrap + in-memory store (max 400 calls) + speed bands/percentiles |
| `ApiLogPanel.jsx` | `src/layout/Header/ApiLog/ApiLogPanel.jsx` | Navbar section (dropdown): bands, percentiles, list, filters, detail, analysis, **Download PDF**, Copy JSON, Clear |
| `apiLogPdf.js` | `src/layout/Header/ApiLog/apiLogPdf.js` | PDF report writer (browser mein, koi library/CDN nahi) |
| `sample-api-log.pdf` | (reference) | Sample report — 39 calls, 7 pages |
| `topnav-apilog.css` | `src/layout/Header/ApiLog/topnav-apilog.css` (reference) ya seedha `src/layout/Header/topnav.css` mein merge | Sirf `.hk-apilog*` rules |
| `TopNav.jsx` (workspace root) | `src/layout/Header/TopNav.jsx` | Aapki file + 2 import + ek `<Nav.Item>` |

**Aapne folder `src/layout/Header/ApiLog/` mein rakha hai — imports usi path par set hain:**

```jsx
import { ApiLogNavItem } from '/src/layout/Header/ApiLog/ApiLogPanel';
import '/src/layout/Header/ApiLog/apiLogStore';
```

(`topnav-apilog.css` alag file hai, magar `TopNav.jsx` sirf `./topnav.css` import karta hai — is liye
`.hk-apilog*` rules **`src/layout/Header/topnav.css` ke aakhir mein merge** karna zaroori hai, warna
panel bina styling ke khulega. Aapke paas already merged `topnav.css` (24,152 B) maujood hai — wahi
use karo, ya `topnav-apilog.css` ka content end par paste kar do. Chaho to `ApiLog/topnav-apilog.css`
ko delete bhi kar sakte ho, us se koi farq nahi parta.)

`topnav.css` (workspace root) already **merged** version hai — original + API Log block. Aap chaho
to wahi file seedha use karo, ya sirf `ApiLog/topnav-apilog.css` ko purani file ke end par paste karo.

**Kuch bhi delete-purana nahi hota:** notifications dropdown, SimpleBar, collapse button, Redux
`connect`, sign-out order, password dialog — sab waise hi hain. Sirf ek naya `Nav.Item` add hua hai.

---

## 2. TopNav.jsx mein exact change

Import (line ~72, `useAuth` ke foran baad) — **aapke folder ke hisaab se**:

```jsx
import { ApiLogNavItem } from '/src/layout/Header/ApiLog/ApiLogPanel';
import '/src/layout/Header/ApiLog/apiLogStore';
```

Navbar mein, Notifications `</Nav.Item>` ke baad aur account `<Nav.Item>` se pehle:

```jsx
{/* ── API Log — Notifications aur practice switcher ke saath ── */}
<Nav.Item>
    <ApiLogNavItem />
</Nav.Item>
```

Bas. `apiLogStore` import hote hi `window.fetch` ek dafa wrap ho jata hai (idempotent), is liye
app ke boot par kuch register karne ki zaroorat nahi.

---

## 3. Speed categories (Network tab thresholds)

Total time = Network tab ka **Time** = **TTFB + download**. Har call ko ek band milta hai, aur
har band ki ginti + share panel ke top par dikhti hai (card par click = usi band ka filter):

| Band | Rule | Matlab | Rang |
|---|---|---|---|
| **Fast** | `< 100 ms` | instant feel | hara |
| **Good** | `100 – 300 ms` | normal CRUD, koi problem nahi | halka hara |
| **Slow** | `300 – 1000 ms` | noticeable delay — optimize karo | amber |
| **Slowest** | `1000 – 3000 ms` | poor UX, fix zaroori | deep orange |
| **Critical** | `>= 3000 ms` | timeout risk | laal |

**Percentiles, average nahi:** header mein `p50 · p95 · p99` hamesha dikhte hain (nearest-rank),
target `p95 < 500 ms`. p95/p99 target se upar ho to number laal ho jata hai.

**Row ka colour** us call ki category batata hai (e.g. `1806 ms` deep orange = Slowest), aur row
expand karne par `Category`, `Total`, **`TTFB`** aur **`Download` (+ payload size)** alag alag milte hain.

**Speed analysis by endpoint** (panel ke neeche, expandable): har endpoint ka `calls · p50 · p95 · max ·
TTFB p95 · band`, **slowest p95 se sorted** — yani top rows pehle optimize karwani hain.

`Copy JSON` ab `summary` (bands ki counts, p50/p95/p99, target, top-10 slowest endpoints) + hamari
har call (`ms`, `category`, `ttfbMs`, `downloadMs`, `transferSize`) — seedha backend team ko bhej do.

> **TTFB note:** `fetch` khud TTFB nahi deta; ye browser ke Resource Timing API se aata hai. Agar API
> cross-origin hai to server `Timing-Allow-Origin: *` bheje, warna TTFB/Download `—` dikhega (sirf
> total time milega). Local vs production farq yaad rakho: local 20–50 ms aur production 200+ ms
> normal hai; pehli request DNS/TCP/SSL handshake ki wajah se hamesha slow hoti hai.

---

## 4. Section kya dikhata hai

| Hissa | Detail |
|---|---|
| Trigger | Bell ke jaisa icon (activity pulse). Koi call fail ho to icon par **laal dot** |
| Header | `N calls` · failed · pending · slow · critical + **p50 / p95 / p99** (target p95 < 500 ms) |
| Speed bands | Fast · Good · Slow · Slowest · Critical — ginti + share bar, click = filter |
| Filters | **All · Errors · Slow (≥300 ms) · Very slow (>1 s) · Pending** |
| Search | path, status, error message, correlation id |
| Row | time · **method** (rang ke saath) · endpoint · **status** (2xx hara, 4xx amber, 5xx laal, pending violet) · **duration** (category ke rang mein: hara → amber → deep orange → laal) |
| Row par click | Category + hint, Total, **TTFB**, **Download (+size)**, correlation id, request/response shape |
| Speed analysis | Endpoint-wise `calls · p50 · p95 · max · TTFB p95 · band`, slowest p95 se sorted |
| Footer | `Copy JSON` (backend team ko paste karne ke liye) · `Clear` |

Patients/Scheduler ke log se same behaviour, bas yahan **poori app** ki calls aati hain aur files
module ke andar nahi, shared folder mein hain.

---

## 4d. Performance + click behaviour (v4)

| Cheez | Pehle | Ab |
|---|---|---|
| Response bodies | har response clone + JSON.parse (chhota bhi) | **sirf jab panel khula ho** (`setApiLogDetailCapture`), warna zero work; >200 KB body read hi nahi hoti |
| Re-renders | har call par poori list | **120 ms batch** + memo rows (`LogRow`) — sirf badli hui row render hoti hai |
| Panel band hone par | listeners/lookup chalte rehte | capture off, body reading zero |
| PDF / Copy / Clear par click | panel band ho jata tha | **panel khula rehta hai** — `autoClose={false}` + apna outside-click/Esc; anchor ka click bhi swallow hota hai |
| Bahar click / Esc / toggle dobara | — | band (jaise pehle tha) |

Measured (mock, 60 parallel calls): **worst frame 17 ms** (panel band ho ya khula), page errors 0.
Footer ka build marker: `build v4 · pdf · fix`.

---

## 4c. Download PDF (poora log, bina scroll)

**Download PDF** button **do jagah** hai — header ke top-right (sab se nazar aane wali jagah) aur footer mein
(Copy JSON ke saath). Footer par ek **build marker** bhi dikhta hai: `build v3 · pdf`. File browser mein hi banti hai (`apiLogPdf.js`, koi jsPDF/CDN nahi) —
A4 landscape, 7+ pages, har page par header + `Page X of Y`:

| Page | Content |
|---|---|
| 1 | Report header, KPI boxes (calls / failed / pending / slow / very slow / critical), **p50 · p95 · p99 · TTFB p95**, speed categories (count + share %), measurement note, slowest endpoints table |
| 2+ | **All API calls** — har call: #, time, method, endpoint, status, ms, band, TTFB, error message (page break par header row repeat, aakhir mein totals) |
| 3+ | **Call flow (sequence)** — chronological: started, gap (pichli call ke khatam se), took, endpoint, status, step (`blocking (user waited)` / `completed`) |
| 4+ | **Field breakdown** — module/controller wise calls, total ms, share %, p50, p95 + note (`heavy - background job ya caching`, `optimize - index/query check karo`, `theek hai`) |
| 5+ | **Failures** — failed / cancelled calls with status + message |

- Saari calls aati hain — panel mein scroll/filter ka koi asar nahi.
- Helvetica (base-14) + pure ASCII: har PDF reader mein khulti hai, text copy bhi hota hai, PII sirf shape.
- File: `api-log-YYYYMMDD-HHMM.pdf` — sample `sample-api-log.pdf`.

> **Button nazar nahi aa raha?** Matlab purani `ApiLogPanel.jsx` chal rahi hai. Check karo:
> `src/layout/Header/ApiLog/` mein `ApiLogPanel.jsx` ~26 KB ho (purani 20 KB thi), `apiLogPdf.js` maujood ho
> aur `apiLogStore.js` ~15 KB ho. Panel ke footer mein **`build v4 · pdf · fix`** likha hona chahiye —
> ye marker isi liye add kiya hai. Naye saath aane wale **teen** files replace karni hain, sirf ek nahi.

---

## 4b. Size / fit rules (panel kabhi screen se bahar nahi jata)

| Cheez | Rule |
|---|---|
| Width | `min(72rem, 100vw − 1.5rem)` — 1084 px screen par ~1060 px, 1440+ par 1152 px; panel khud ko viewport mein clamp karta hai (left/right overflow par shift) |
| Height | Toggle button ke bottom se naapi jati hai: `window.innerHeight − toggleBottom − 24`, minimum 240 px |
| Layout | Panel `flex column`: header · bands · toolbar · **list (scroll)** · analysis · footer — sirf list scroll hoti hai |
| `Copy JSON / Clear` | Hamesha visible (footer `flex: 0 0 auto`) |
| Re-measure | navbar wrap ho (practice list load / naam wrap), window resize, orientation change, scroll → `ResizeObserver` + listeners se dobara naap |
| Short screens (≤820 px height) | band rules ka text chhup jata hai, list/analysis ki min-height kam |
| Phone (<576 px) | panel fixed: `top 3.6rem · bottom 0.5rem`, dono taraf 0.5rem — poora screen ke andar |

Test (sab **OK** — panel viewport ke andar, footer visible):

| Screen | Panel |
|---|---|
| 1084×810 | 1060×702 |
| 1440×900 | 1152×740 |
| 1920×1080 | 1152×740 |
| 820×1000 | 796 wide |
| 390×800 | 374×725 (fixed, screen ke andar) |

---

## 5. Privacy / safety (jo record NAHI hota)

- **Values nahi, sirf shape:** `{ practiceId: number, practiceName: string }` — actual id/naam kabhi store nahi.
- **Headers, Authorization, cookie, CSRF** — bilkul record nahi hote.
- Response body ka bhi sirf shape (`array(2) of { … }`), aur 300 KB se bara body read hi nahi hota.
- In-memory only — reload par khali. Koi network call bahar nahi jati.
- Recorder kabhi request fail nahi karta (har step `try/catch`).

---

## 6. Agar app `axios` use karta ho

`installApiLog()` sirf `window.fetch` ko wrap karta hai. Axios wali calls tab nazar nahi aayengi —
is liye `apiLogStore.js` mein manual recorder bhi export hai:

```js
import { recordApiCall } from '/src/layout/Header/ApiLog/apiLogStore'

axios.interceptors.request.use((cfg) => { cfg.metadata = { start: Date.now() }; return cfg })
axios.interceptors.response.use(
  (res) => {
    recordApiCall({
      method: res.config.method,
      path: res.config.url,
      status: res.status,
      ms: Date.now() - res.config.metadata.start,
      body: res.config.data,
      response: res.data
    })
    return res
  },
  (err) => {
    const cfg = err.config || {}
    recordApiCall({
      method: cfg.method, path: cfg.url, status: err.response?.status || 0,
      ms: Date.now() - (cfg.metadata?.start || Date.now()),
      body: cfg.data, response: err.response?.data, error: err.message
    })
    return Promise.reject(err)
  }
)
```

Baqi UI (panel, filters, Copy JSON) bilkul wahi rehta hai — dono sources ek hi list mein mil jate hain.

---

## 7. Hataana ho

1. TopNav se `<Nav.Item><ApiLogNavItem /></Nav.Item>` aur dono imports hata do.
2. `src/layout/Header/ApiLog/` folder delete karo.
3. `topnav.css` ke aakhir se `.hk-apilog*` block delete kar do (optional).

Baqi app par koi asar nahi — recorder bhi import na hone se install hi nahi hota.

---

## 8. Test jo chala hua (same behaviour as patients/scheduler)

Live TopNav (aapki file) + mock API par:

| Check | Result |
|---|---|
| Navbar order: practices → bell → **API Log** → account | ✅ 4 items |
| Sab calls pakri gayin (`/auth/me`, `POST /UserPractices/getUserPractices`) | ✅ |
| Practice switch ke baad naya call (`POST /auth/switch-practice`) live list mein | ✅ |
| Filters (All/Errors/Slow ≥300 ms/Very slow >1 s/Pending) + search | ✅ |
| Bands: 4 fast · 4 good · 1 slow · 2 slowest · 1 critical (delays 60→4200 ms par) | ✅ |
| p50/p95/p99 sahi (nearest-rank, sorted) | ✅ |
| Band card par click → sirf wahi calls | ✅ |
| Detail: Total 461 · TTFB 455 · Download 1 ms · 320 B | ✅ |
| Speed analysis slowest p95 se sorted (Critical → Slowest → Slow → Good → Fast) | ✅ |
| Copy JSON: summary.bands + ttfbMs/downloadMs/transferSize | ✅ |
| Download PDF: 39 calls → 7 pages, 87 KB, 5 sections, `Page X of Y` | ✅ |
| PDF bytes xref-accurate (byte offsets, latin1) | ✅ |
| Row expand: request/response shape, correlation id, error message | ✅ |
| `Copy JSON` → clipboard (982 bytes, 10 fields) | ✅ |
| `Clear` → "No API calls yet." | ✅ |
| Mobile (390 px) — panel screen ke andar | ✅ |
| Page errors | **0** |
