# Integrasi SSO (OIDC) — Admin

Panel admin Azetta bisa memakai **SSO internal** (`../SSO`, OIDC provider di
`https://auth.<base>/api/auth`) untuk login staf. Aplikasi web pelanggan tetap
memakai email + kata sandi; integrasi ini sengaja hanya menyentuh admin.

## Ringkasan alur

```
browser ──GET /login/sso──────────────► admin   (buat state, nonce, PKCE)
browser ◄──302 ke SSO authorize─────── admin
browser ──login/TOTP di SSO──────────► SSO
browser ◄──302 /login/sso/callback──── SSO
browser ──GET callback───────────────► admin   (tukar code ke SSO, server-side)
admin   ──POST /api/auth/sso/session─► api     (verifikasi token SSO + buat sesi)
admin   ──Set-Cookie azetta.*────────► browser
```

Browser **tidak pernah** memanggil API secara langsung (API hanya ada di
jaringan internal), sehingga callback OIDC berada di origin admin. Pertukaran
`code` (termasuk `client_secret`) dilakukan di server admin, lalu API
memverifikasi token SSO secara offline lewat JWKS sebelum membuat sesi lokal.

## Variabel environment

| Variabel | Dipakai | Keterangan |
|---|---|---|
| `SSO_ISSUER` | admin + api | Issuer OIDC tanpa slash di akhir, mis. `https://auth.contoh.id/api/auth`. Kosong = SSO mati. |
| `SSO_CLIENT_ID` | admin + api | `client_id` klien yang didaftarkan di SSO. |
| `SSO_CLIENT_SECRET` | admin | Rahasia klien; hanya untuk pertukaran code. |
| `SSO_AUDIENCE` | admin + api | Origin publik admin (`resource`/`aud` token), mis. `https://admin.azetta.id`. Harus sama di kedua aplikasi. |

`SSO_REDIRECT_URI` tidak perlu diisi: nilai defaultnya
`<origin admin>/login/sso/callback`. Bila admin berjalan di belakang proxy,
pastikan `PROTOCOL_HEADER`/`ORIGIN` benar agar `url.origin` sesuai.

## Pendaftaran di SSO (sekali per lingkungan)

Jalankan sebagai superadmin SSO (detail lengkap ada di
`../SSO/docs/plans/05-client-integration.md`):

1. Buat **resource** dengan identifier = origin admin dan scope lengkap:

   ```json
   POST /api/auth/admin/oauth2/resources
   { "identifier": "https://admin.azetta.id",
     "name": "Azetta Admin",
     "allowedScopes": ["openid", "profile", "email", "role"] }
   ```

2. Buat **client** yang terhubung ke resource tersebut:

   ```json
   POST /api/auth/admin/oauth2/create-client
   { "client_name": "Azetta Admin",
     "redirect_uris": ["https://admin.azetta.id/login/sso/callback"],
     "post_logout_redirect_uris": ["https://admin.azetta.id/login"],
     "token_endpoint_auth_method": "client_secret_basic",
     "grant_types": ["authorization_code", "refresh_token"],
     "scope": "openid profile email role",
     "skip_consent": true,
     "enable_end_session": true,
     "resources": ["https://admin.azetta.id"] }
   ```

   Simpan `client_id` dan `client_secret` (hanya ditampilkan sekali) ke env.

3. `resource` pada authorize/token harus sama dengan `SSO_AUDIENCE`; tanpa itu
   access token bersifat opaque dan verifikasi offline gagal.

## Pemetaan identitas dan peran

| Asal | Menjadi |
|---|---|
| `id_token.sub` | kolom unik `user.ssoSub` |
| SSO `superadmin` | Azetta `super_admin` |
| SSO `user` | Azetta `admin` |
| Peran SSO lain (`guest`) | ditolak (`403`) — SSO juga tidak menerbitkan code untuk guest |
| `email`/`name` (UserInfo) | diisi saat akun baru dibuat |

Urutan pencarian akun saat login:

1. `user.ssoSub = sub` → pakai akun itu;
2. else email sama → tautkan (`ssoSub` diisi);
3. else buat akun baru (`ssoSub`, email, nama, peran, `emailVerified = true`).

Peran disinkronkan pada setiap login SSO: SSO adalah sumber kebenaran untuk
peran staf. Akun pelanggan yang email-nya kebetulan sama dengan akun SSO akan
tertaut dan mengikuti peran SSO.

Sesi lokal tetap sesi Better Auth biasa (`azetta.session_token`), jadi seluruh
guard `requireStaff`/`requireSuperAdmin` yang ada tidak berubah. Login
email/password tetap tersedia sebagai jalur cadangan.

## Keamanan

- Toko token SSO **tidak** disimpan di Azetta; hanya `sub` dan sesi lokal.
- `state`, `nonce`, dan PKCE S256 diperiksa; `iss` pada callback dicocokkan.
- ID token & access token diverifikasi offline di API: `iss`, `aud`, `typ:
  at+jwt`, `azp`/`client_id`, `exp`, dan `nonce`.
- Token SSO tidak pernah dikirim ke browser; `client_secret` hanya di server.
- `ssoSub` unik dan tidak pernah ditampilkan sebagai email.

## Uji lokal

1. Jalankan SSO pada port selain 3000 (API Azetta memakai 3000), mis.
   `http://localhost:3300`.
2. Daftarkan resource `http://localhost:5174` dan redirect
   `http://localhost:5174/login/sso/callback` (SSO mengizinkan `http` untuk
   localhost).
3. Isi env admin:

   ```bash
   SSO_ISSUER=http://localhost:3300/api/auth
   SSO_CLIENT_ID=...
   SSO_CLIENT_SECRET=...
   SSO_AUDIENCE=http://localhost:5174
   ```

   dan env API: `SSO_ISSUER`, `SSO_CLIENT_ID`, `SSO_AUDIENCE` (sama).
4. `bun run dev:api` dan `bun run dev:admin`, lalu buka
   `http://localhost:5174/login` — tombol **Masuk dengan SSO** muncul.

## Troubleshooting

| Gejala | Penyebab umum |
|---|---|
| Tombol SSO tidak muncul | Salah satu dari empat env kosong di admin. |
| `invalid_redirect_uri` di SSO | `redirect_uris` tidak persis sama dengan `<origin>/login/sso/callback`. |
| `sso_state` di halaman login | Cookie state hilang/kedaluwarsa (>10 menit), atau `iss` tidak cocok. |
| `sso_failed` setelah login SSO | Pertukaran code gagal (secret salah) atau API tidak bisa menjangkau `SSO_ISSUER`/metadata. |
| `forbidden` | Peran SSO bukan `superadmin`/`user`, atau email tidak cocok dan akun baru dibuat sebagai non-staf. |
