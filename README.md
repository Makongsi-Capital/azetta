# Azetta

Monorepo website Azetta: website publik, panel admin, dan API.

Rencana lengkap ada di [docs/](./docs/README.md) — mulai dari [ringkasan eksekutif](./docs/00-ringkasan-eksekutif.md).

## Struktur

```text
apps/
  api/     ElysiaJS (Bun) — satu-satunya pemilik akses database
  web/     SvelteKit publik (azetta.id)
  admin/   SvelteKit panel admin (admin.azetta.id)
packages/
  config/  tsconfig, ESLint, dan Prettier bersama
```

## Prasyarat

- [Bun](https://bun.sh) 1.4+
- Docker + Docker Compose (PostgreSQL & Mailpit lokal)
- Node.js 22+ hanya untuk menjalankan hasil build produksi SvelteKit

## Menyiapkan lingkungan lokal

```bash
cp .env.example .env
docker compose -f db.compose.yaml up -d   # PostgreSQL 16 (:5432) + Mailpit (:1025, UI :8025)
bun install
bun run db:generate      # generate Prisma Client ke packages/db/src/generated
bun run db:migrate       # terapkan migrasi ke PostgreSQL lokal
bun run db:seed          # isi data demo + akun admin awal
bun run dev               # api :3000, web :5173, admin :5174
```

Akun admin hasil seed: `admin@azetta.id` / `Admin12345!`. Alternatif tanpa seed: isi
`ADMIN_EMAIL_SEED` dan `ADMIN_PASSWORD_SEED` di `.env`; API akan membuat
super admin pertama saat boot. Panel admin memakai Better Auth (`/api/auth/*`) dan
menolak akun dengan peran `customer`.

Login staf juga bisa lewat SSO internal (OIDC). Konfigurasi dan cara
mendaftarkan klien ada di [docs/sso-integration.md](./docs/sso-integration.md).

Pemeriksaan cepat:

```bash
curl http://localhost:3000/health   # api
curl http://localhost:5173/health   # web
curl http://localhost:5174/health   # admin
```

## Perintah

| Perintah                                    | Kegunaan                                                         |
| ------------------------------------------- | ---------------------------------------------------------------- |
| `bun run dev`                               | Jalankan api + web + admin bersamaan                             |
| `bun run dev:api` / `dev:web` / `dev:admin` | Jalankan satu aplikasi                                           |
| `bun run check`                             | Typecheck semua aplikasi (`tsc` + `svelte-check`)                |
| `bun run lint` / `lint:fix`                 | ESLint                                                           |
| `bun run format` / `format:check`           | Prettier                                                         |
| `bun run test`                              | Unit test API (Vitest)                                           |
| `bun run test:e2e`                          | E2E web (Playwright)                                             |
| `bun run db:generate`                       | Generate Prisma Client, tipe JSON, dan skema TypeBox (Prismabox) |
| `bun run db:migrate`                        | Buat/terapkan migrasi Prisma (`migrate dev`)                     |
| `bun run db:deploy`                         | Terapkan migrasi di staging/produksi                             |
| `bun run db:seed`                           | Isi data demo + akun super admin awal                            |
| `bun run db:studio`                         | Buka Prisma Studio                                               |
| `bun run build`                             | Build semua aplikasi                                             |

Validasi environment dijalankan saat API boot ([apps/api/src/env.ts](./apps/api/src/env.ts)); API menolak start bila variabel wajib kosong atau URL tidak valid.
