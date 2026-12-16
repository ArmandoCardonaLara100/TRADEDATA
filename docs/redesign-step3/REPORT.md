# Redesign Step 3 — Global visual system: audit, contrast and screenshots

## 1. Design system
- **One token file:** `src/app/theme.css`, loaded before every other stylesheet. Light values on `:root`, dark on `[data-theme=dark]` (set by the existing next-themes provider; "system" follows the OS). The theme selector and its persistence are unchanged.
- **Palette B tokens:** all 18, with the approved values except six nudged to pass WCAG AA (table below). Derived tokens: `--on-primary` (#FFFFFF), `--on-status`, `--link`, `--focus`, `--input-border`, `--shade`, `--scrim`, `--card-shadow`, `--chart-1…4`.
- **Old variable names** (`--canvas`, `--surface`, `--accent`, `--green`, `--red`, …) are now aliases of the new tokens, so existing rules follow the palette without rewriting each one.
- **Always-dark panels** (login aside, landing manifesto and footer, image viewer) reuse the same dark token block.

| Token | Spec | Used | Why |
|---|---|---|---|
| dark `--primary` | #3D7BFF | #3870E8 | white button text 3.84:1 → 4.52:1 |
| dark `--muted` | #7D889B | #7E899C | 4.46:1 on `--card-raised` → 4.52:1 |
| light `--muted` | #6B7689 | #656F81 | 4.27:1 on `--bg` → 4.72:1 |
| light `--profit` | #0E9F6E | #0B7E57 | 3.39:1 on `--card` → 5.08:1 |
| light `--loss` | #DC3545 | #C8303F | 4.22:1 on `--bg` → 4.95:1 |
| light `--warning` | #B7791F | #98641A | 3.64:1 on `--card` → 5.03:1 |

In dark mode no single blue can be both a fill under white text and text on `--bg` (the two requirements contradict). Fills use `--primary`; blue text uses `--primary-text` (via `--link`).

## 4. Contrast report (computed from theme.css; enforced by `tests/design-system.test.ts`)
| Theme | Foreground | Background | Ratio | Required | Result |
|---|---|---|---:|---:|---|
| Dark | `--text` | `--bg` | 17.66:1 | 4.5:1 | Pass |
| Dark | `--text` | `--card` | 16.17:1 | 4.5:1 | Pass |
| Dark | `--text` | `--card-raised` | 14.49:1 | 4.5:1 | Pass |
| Dark | `--text` | `--sidebar` | 17.05:1 | 4.5:1 | Pass |
| Dark | `--text-2` | `--bg` | 9.00:1 | 4.5:1 | Pass |
| Dark | `--text-2` | `--card` | 8.24:1 | 4.5:1 | Pass |
| Dark | `--text-2` | `--card-raised` | 7.38:1 | 4.5:1 | Pass |
| Dark | `--muted` | `--bg` | 5.51:1 | 4.5:1 | Pass |
| Dark | `--muted` | `--card` | 5.05:1 | 4.5:1 | Pass |
| Dark | `--muted` | `--card-raised` | 4.52:1 | 4.5:1 | Pass |
| Dark | `--muted` | `--sidebar` | 5.32:1 | 4.5:1 | Pass |
| Dark | `white` | `--primary` | 4.52:1 | 4.5:1 | Pass |
| Dark | `white` | `--primary-hover` | 5.12:1 | 4.5:1 | Pass |
| Dark | `--primary-text` | `--primary-bg` | 7.50:1 | 4.5:1 | Pass |
| Dark | `--primary-text` | `--sidebar` | 8.93:1 | 4.5:1 | Pass |
| Dark | `--primary-text` | `--bg` | 9.25:1 | 4.5:1 | Pass |
| Dark | `--primary` | `--card` | 3.95:1 | 3:1 (graphics only) | Pass: never used for text in dark (fills, chart lines, control accents) |
| Dark | `--profit` | `--bg` | 9.29:1 | 4.5:1 | Pass |
| Dark | `--profit` | `--card` | 8.51:1 | 4.5:1 | Pass |
| Dark | `--profit` | `--profit-bg` | 7.31:1 | 4.5:1 | Pass |
| Dark | `white` | `--profit` | 2.09:1 | 4.5:1 | Not used: text on green/red fills uses `--on-status` (dark: 9.29:1 on green, 5.78:1 on red) |
| Dark | `--loss` | `--bg` | 5.78:1 | 4.5:1 | Pass |
| Dark | `--loss` | `--card` | 5.30:1 | 4.5:1 | Pass |
| Dark | `--loss` | `--loss-bg` | 5.08:1 | 4.5:1 | Pass |
| Dark | `white` | `--loss` | 3.37:1 | 3.0:1 | Pass |
| Dark | `--warning` | `--bg` | 10.73:1 | 4.5:1 | Pass |
| Dark | `--warning` | `--card` | 9.82:1 | 4.5:1 | Pass |
| Dark | `--warning` | `--warning-bg` | 8.75:1 | 4.5:1 | Pass |
| Dark | `--input-border` | `--card` | 3.42:1 | 3.0:1 | Pass |
| Dark | `--input-border` | `--card-raised` | 3.06:1 | 3.0:1 | Pass |
| Dark | `--border` | `--card` | 1.42:1 | 3.0:1 | Exempt (decorative) |
| Light | `--text` | `--bg` | 16.71:1 | 4.5:1 | Pass |
| Light | `--text` | `--card` | 17.94:1 | 4.5:1 | Pass |
| Light | `--text` | `--card-raised` | 16.13:1 | 4.5:1 | Pass |
| Light | `--text` | `--sidebar` | 17.94:1 | 4.5:1 | Pass |
| Light | `--text-2` | `--bg` | 7.01:1 | 4.5:1 | Pass |
| Light | `--text-2` | `--card` | 7.53:1 | 4.5:1 | Pass |
| Light | `--text-2` | `--card-raised` | 6.77:1 | 4.5:1 | Pass |
| Light | `--muted` | `--bg` | 4.72:1 | 4.5:1 | Pass |
| Light | `--muted` | `--card` | 5.07:1 | 4.5:1 | Pass |
| Light | `--muted` | `--card-raised` | 4.56:1 | 4.5:1 | Pass |
| Light | `--muted` | `--sidebar` | 5.07:1 | 4.5:1 | Pass |
| Light | `white` | `--primary` | 5.17:1 | 4.5:1 | Pass |
| Light | `white` | `--primary-hover` | 6.64:1 | 4.5:1 | Pass |
| Light | `--primary-text` | `--primary-bg` | 5.76:1 | 4.5:1 | Pass |
| Light | `--primary-text` | `--sidebar` | 6.64:1 | 4.5:1 | Pass |
| Light | `--primary-text` | `--bg` | 6.19:1 | 4.5:1 | Pass |
| Light | `--primary` | `--card` | 5.17:1 | 4.5:1 | Pass |
| Light | `--profit` | `--bg` | 4.73:1 | 4.5:1 | Pass |
| Light | `--profit` | `--card` | 5.08:1 | 4.5:1 | Pass |
| Light | `--profit` | `--profit-bg` | 4.52:1 | 4.5:1 | Pass |
| Light | `white` | `--profit` | 5.08:1 | 3.0:1 | Pass |
| Light | `--loss` | `--bg` | 4.95:1 | 4.5:1 | Pass |
| Light | `--loss` | `--card` | 5.32:1 | 4.5:1 | Pass |
| Light | `--loss` | `--loss-bg` | 4.52:1 | 4.5:1 | Pass |
| Light | `white` | `--loss` | 5.32:1 | 3.0:1 | Pass |
| Light | `--warning` | `--bg` | 4.69:1 | 4.5:1 | Pass |
| Light | `--warning` | `--card` | 5.03:1 | 4.5:1 | Pass |
| Light | `--warning` | `--warning-bg` | 4.57:1 | 4.5:1 | Pass |
| Light | `--input-border` | `--card` | 3.34:1 | 3.0:1 | Pass |
| Light | `--input-border` | `--card-raised` | 3.00:1 | 3.0:1 | Pass |
| Light | `--border` | `--card` | 1.29:1 | 3.0:1 | Exempt (decorative) |

`--border` on `--card` is a decorative divider, which WCAG doesn't require to reach 3:1. Inputs, whose boundary identifies the control, use `--input-border` (3:1 or more).

## 6. Remaining hard-coded colours (all exceptions; enforced by the audit test)
| Where | What | Why it stays |
|---|---|---|
| `src/app/theme.css` | the tokens | the single source |
| `src/features/auth/auth-form.tsx` | Google "G" logo colours | brand logo |
| `src/app/multi-account.css` `.import-badge.b-*` | Notion, Excel, Google Sheets, PDF badges | third-party brand marks |
| `src/app/multi-account.css` `.export-thumb.*` | light/dark PDF look thumbnails | illustrations of the PDF themes, which must look the same in either UI theme |
| `src/features/workspace/account-dialog.tsx`, `src/lib/server/repository.ts` (`FALLBACK_COLORS`) | account identity colours the user picks | user data, stored per account |
| `src/lib/server/repository.ts` (`flatten({background:'#ffffff'})`) | JPEG conversion of uploaded images | image processing |
| `src/lib/instruments/catalog.generated.ts` | instrument icon colours | instrument brand marks |
| `src/lib/report/*` | PDF report palettes | printed document, chosen light/dark in the export dialog |
| `src/app/dev-preview` | mock data | not shipped (excluded from git) |

## 3. English text found in the Spanish interface
| String | Where | Status |
|---|---|---|
| "Start" (first point of every equity curve) | `lib/analytics/journal.ts`, `multi-account.ts` → charts | Fixed: shown as "Inicio" (`charts.start`) |
| "Soon" | menu badge | Already "Pronto" in Spanish (Step 2) |
| "Break-even" | `session.result.breakeven`, `jimport.card.breakeven` | Fixed: "Equilibrio" |
| "Link" | `templates.tag.link`, `builder.chip.link` | Fixed: "Enlace" |
| "Breadcrumb" (screen-reader label) | top bar | Fixed: "Ruta de navegación" |
| "1.5%" style percentages, "2634,10" decimal commas | import review | Fixed: shared formatters (`1.5 %`, `2,634.10`) |
| Browser-tab titles "Trading analytics built on evidence", "Shared operation" | `app/page.tsx`, `app/share/[token]/page.tsx` metadata | Not changed: server metadata has no UI language (the language lives in the browser) |
| Trading terms kept on purpose | Long, Short, Stop, Forex, Demo, Premarket, Checklist, Bias, trades, Smart Money, Price action | Not translated: they are the terms Spanish-speaking traders use, as in the rest of the app |
| "FINANCIAL MODELING PREP" | news source credit | Provider name |

## 7. Screenshots (`docs/redesign-step3/screenshots/`, 1440×900, phone 390×844, Spanish, dark and light)
Captured with Playwright against the dev server, with the dev preview's mock data:
landing, login, register, Resumen (multi-account, and new account), Diario de trading, trade detail, Calendario, Sesiones operativas, Agenda económica, Importar y exportar, import wizard, Amigos, help, PDF dialog, phone journal and phone drawer.

**Not captured:** Estadísticas, Monte Carlo, Cuentas fondeadas, Configuración, Reseñas and Admin. The dev preview has no mock views for them, and the real pages need a signed-in account. They use the same tokens and components; check them signed in on the Vercel preview of this PR.
