# ZINGO — Hyperlocal 10-Minute Quick-Commerce Ecosystem

ZINGO is a 4-portal React + TypeScript + Vite + Tailwind CSS + Firebase web ecosystem modeled on hyperlocal 10-minute delivery platforms:

1. **Customer Storefront (`/customer`)** — Auto GPS & OpenStreetMap location pin, nearby approved dark stores, 10 categories, product catalog, search & filters, persistent single-shop cart, coupons, COD checkout, saved addresses, live tracking map, 4-digit delivery OTP display, order history + 1-click reorder, ratings & reviews, and real-time notifications.
2. **Merchant Store App (`/merchant`)** — Store registration & approval status gate, real-time incoming order alerts, packing checklist, dispatch handover, product catalogue CRUD, stock +/- & out-of-stock controls, store hours/radius editor with Leaflet pin, and Recharts sales analytics.
3. **Delivery Partner App (`/delivery`)** — Partner onboarding & approval gate, persistent online/offline toggle, throttled geolocation tracking while online, atomic order claim (`ready_for_pickup`), OpenStreetMap directions, COD collection & cryptographic 4-digit OTP delivery verification, and trip earnings ledger.
4. **Super Admin Control Room (`/admin`)** — Live platform KPIs, order monitor & rider assignment/reassignment, customer/merchant/partner approvals & suspensions, shops/categories/products/inventory management, coupons, Leaflet geo-fenced service areas, delivery & commission rules, Recharts analytics, immutable audit logs, and one-click Demo Data Seed / Clear.

---

## Architecture & Tech Stack

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4, React Router v7, React Hook Form + Zod, Recharts, Leaflet + OpenStreetMap (free, zero API key required), Vite PWA (`vite-plugin-pwa`).
- **Backend / Database:** Firebase Authentication (Google Sign-In & Email/Password with mandatory email verification) & Cloud Firestore (`zingo-app-007`, named database `ai-studio-23db0c4f-7b72-40a0-bbfc-6d76cbcba169`) running strictly within the **Firebase Spark (Free) tier**.
- **Security Rules:** Zero-trust `firestore.rules` (audited by `@firebase/eslint-plugin-security-rules`) enforcing role isolation, immutable order pricing snapshots, atomic stock decrements, and server-verified 4-digit OTP completion via `orderSecrets` salted SHA-256 hashing (`hashing.sha256` + `getAfter`).

---

## Firebase Setup (`zingo-app-007`)

1. Ensure the following Auth sign-in providers are enabled in **Firebase Console → Authentication → Sign-in method** for `zingo-app-007`:
   - **Google**
   - **Email/Password**
2. Add your deployment domains (e.g., `localhost`, your AI Studio preview URL, and `zingo.vercel.app`) under **Authentication → Settings → Authorized domains**.
3. Web SDK configuration is loaded from `VITE_FIREBASE_*` environment variables (with safe fallback to `firebase-applet-config.json` generated during provisioning):
   - `VITE_FIREBASE_API_KEY`
   - `VITE_FIREBASE_AUTH_DOMAIN`
   - `VITE_FIREBASE_PROJECT_ID`
   - `VITE_FIREBASE_APP_ID`
   - `VITE_FIREBASE_STORAGE_BUCKET`
   - `VITE_FIREBASE_MESSAGING_SENDER_ID`
   - `VITE_FIREBASE_DATABASE_ID`
4. Deploy Firestore indexes when scaling beyond user-scoped queries:
   ```bash
   firebase deploy --only firestore:rules,firestore:indexes --project zingo-app-007
   ```

---

## Designated Super Admin Bootstrap (`jeetendrakulkarni1@gmail.com`)

Admin privileges are **never** granted by a client-side email check alone. Firestore security rules enforce membership in `/admins/{uid}` alongside `request.auth.token.email == 'jeetendrakulkarni1@gmail.com' && request.auth.token.email_verified == true`.

### Option A — Automatic First-Sign-In Bootstrap
1. Open `/admin` and sign in using Google Sign-In (or verified Email/Password) with **`jeetendrakulkarni1@gmail.com`**.
2. `ensureUserProfile()` detects verified `jeetendrakulkarni1@gmail.com` and creates `/admins/{uid}` + `/users/{uid}` (`role: 'super_admin'`), permitted strictly by `firestore.rules` for that exact verified email.

### Option B — Trusted Local Admin SDK Script
If you prefer pre-provisioning via the Firebase Admin SDK outside the browser:
```bash
export GOOGLE_APPLICATION_CREDENTIALS="/secure/path/zingo-app-007-adminsdk.json"
node scripts/bootstrap-admin.mjs
```

---

## Demo Data Seeding & Cleanup

Sign in as Super Admin at `/admin` and click **Seed Demo Ecosystem** to create:
- **4** approved stores (`Indiranagar`, `Koramangala`, `HSR Layout`, `MG Road`)
- **10** active categories
- **40** products with stock and pricing
- **2** demo merchants & **2** demo delivery partners
- **3** active promo coupons (`SAVE20`, `ZINGO15`, `FIRST50`)
- **2** active Bengaluru service zones & default platform fee settings

All demo records carry `isDemo: true`. Click **Clear Demo Data** inside `/admin` at any time to remove only `isDemo: true` records without touching live customer orders, addresses, or real merchants/riders.

---

## GitHub & Vercel Deployment Workflow

> **Important Note on AI Studio Sandbox Sync:** The AI Studio container does not maintain an active `.git` remote inside the workspace. Syncing changes to `https://github.com/jeetendrak/Zingo` (`main` branch) is performed from your local VS Code / terminal checkout after exporting or pulling project files.

### 1. Push Code to GitHub (`https://github.com/jeetendrak/Zingo`)
```bash
# In your local Zingo project directory synced from AI Studio export:
git init                                          # skip if already initialized
git remote add origin https://github.com/jeetendrak/Zingo.git
git checkout -B main
git add .
git commit -m "Build ZINGO 4-portal quick-commerce web ecosystem"
git push -u origin main
```

### 2. Deploy to Vercel Hobby (`zingo`)
1. Import **`jeetendrak/Zingo`** in Vercel (Framework Preset: **Vite**, Build Command: `npm run build`, Output Directory: `dist`).
2. `vercel.json` already configures SPA fallback (`"source": "/(.*)", "destination": "/index.html"`) so `/customer`, `/merchant`, `/delivery`, and `/admin` deep links resolve cleanly.
3. Add all `VITE_FIREBASE_*` environment variables from `.env.example` into **Vercel → Project Settings → Environment Variables**.
4. Add your `*.vercel.app` domain to **Firebase Console → Authentication → Settings → Authorized domains**.

---

## Testing & Verification

Run the automated test suite, rules linter, TypeScript check, and production bundle build locally:
```bash
npm install
npm test
npm run lint:rules
npm run lint
npm run build
```

### Spark (Free) Tier Architecture Notes
- **Payments:** Cash on Delivery (COD) only—no paid payment gateway fees.
- **Maps & Routing:** Leaflet + OpenStreetMap tiles—no paid Google Maps billing required.
- **OTP Verification:** Salted SHA-256 hashes verified inside Firestore Security Rules (`orderSecrets` + `getAfter`), requiring zero paid Cloud Functions.
- **Local Test Scope:** Automated tests verify pricing/coupon math, OTP SHA-256 verification, Haversine geo bounds, Zod schemas, secret hygiene, and Firestore rules security invariants (`eslint` security-rules plugin + rule assertions). Full live multi-user transactions against `zingo-app-007` require enabling Email/Password & Google Auth providers in Firebase Console and adding the runtime domain to Authorized Domains.
