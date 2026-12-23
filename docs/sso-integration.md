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

SSO belum punya UI admin; daftarkan klien lewat skrip CLI di container/terminal
SSO (`../SSO/src/scripts/register-app.ts`). Dari terminal container `sso-api`
di Coolify, atau dari shell yang memiliki `DATABASE_URL` SSO:

```bash
bun src/scripts/register-app.ts \
  --name "Azetta Admin" \
  --origin https://admin.azetta.id \
  --redirect https://admin.azetta.id/login/sso/callback \
  --post-logout https://admin.azetta.id/login
```

Skrip membuat resource (identifier = origin admin), membuat client yang
terhubung ke resource tersebut, lalu mencetak `ISSUER`, `AUDIENCE`,
`REDIRECT_URI`, `CLIENT_ID`, dan `CLIENT_SECRET` (secret hanya ditampilkan
sekali; yang disimpan hanya hash-nya). Untuk pengembangan lokal dengan
`http://localhost:5174`, pakai flag yang sama dengan origin/redirect localhost;
skrip otomatis mendaftarkannya sebagai klien `native` agar `http` diizinkan.

`resource` pada authorize/token harus sama dengan `SSO_AUDIENCE`; tanpa itu
access token bersifat opaque dan verifikasi offline gagal.

## Pemetaan identitas dan peran

Sejak SSO memindahkan peran per-aplikasi ke tabel `userAppRole`, klaim `role`
adalah peran **untuk klien ini**: penetapan per-aplikasi menimpa peran SSO, dan
tanpa penetapan nilainya adalah peran SSO (`user`/`superadmin`). Peran SSO
tetap menentukan apakah token terbit: akun `guest` tidak pernah mendapat code,
meskipun punya baris peran per-aplikasi.

| Asal | Menjadi |
|---|---|
| `id_token.sub` | kolom unik `user.ssoSub` |
| Klaim `role` = `superadmin` (peran SSO) | Azetta `super_admin` |
| Klaim `role` = `user` (peran SSO) | Azetta `admin` |
| Klaim `role` = `super_admin` / `admin` (peran per-aplikasi Azetta) | Azetta `super_admin` / `admin` |
| Klaim `role` lain (`guest`, `customer`, …) | ditolak (`403`) |
| `email`/`name` (UserInfo) | diisi saat akun baru dibuat |

Peran dibaca dari klaim `role` ID token yang sudah diverifikasi (bukan dari
UserInfo); UserInfo hanya dipakai untuk `email`/`name`. Untuk memberi staf
peran khusus di Azetta (mis. `super_admin` padahal peran SSO-nya `user`), IT
menjalankan skrip peran per-aplikasi di container SSO:

```bash
bun src/scripts/app-role.ts --username <username> --client <client_id> --role admin
# atau --role super_admin; --clear untuk kembali mengikuti peran SSO
```

Urutan pencarian akun saat login:

1. `user.ssoSub = sub` → pakai akun itu;
2. else email sama → tautkan (`ssoSub` diisi) bila belum tertaut ke sub lain;
3. else buat akun baru (`ssoSub`, email, nama, peran, `emailVerified = true`).

Peran disinkronkan pada setiap login SSO: SSO adalah sumber kebenaran untuk
peran staf. Akun pelanggan yang email-nya kebetulan sama dengan akun SSO akan
tertaut dan mengikuti peran dari token SSO.

Sesi lokal tetap sesi Better Auth biasa (`azetta.session_token`), jadi seluruh
guard `requireStaff`/`requireSuperAdmin` yang ada tidak berubah. Login
email/password tetap tersedia sebagai jalur cadangan.

## Keamanan

- Toko token SSO **tidak** disimpan di Azetta; hanya `sub` dan sesi lokal.
- `state`, `nonce`, dan PKCE S256 diperiksa; `iss` pada callback dicocokkan.
- ID token & access token diverifikasi offline di API: `iss`, `aud`, `typ:
  at+jwt`, `azp`/`client_id`, `exp`, dan `nonce`; otorisasi hanya dari klaim
  `role` ID token yang sudah diverifikasi.
- Token SSO tidak pernah dikirim ke browser; `client_secret` hanya di server.
- `ssoSub` unik dan tidak pernah ditampilkan sebagai email.

## Menghubungkan ke SSO yang berjalan di Coolify

SSO di-deploy lewat `../SSO/coolify.compose.yml`. Alur ini hanya membutuhkan
**azetta (container `admin` dan `api`) → SSO**; SSO tidak pernah memanggil
balik Azetta, dan browser langsung diarahkan ke halaman login SSO.

### Di sisi SSO (Coolify)

1. Domain publik service `sso-api` di Coolify **Domains** adalah
   `https://sso.<domain>:3000` (port container), sedangkan env
   `BETTER_AUTH_URL` = `https://sso.<domain>` (tanpa port dan tanpa slash).
   Pastikan `TRUSTED_PROXIES` terisi alamat/CIDR proxy Coolify. Cek dari luar:

   ```bash
   curl -s https://sso.<domain>/api/auth/.well-known/openid-configuration | jq -r .issuer
   # harus: https://sso.<domain>/api/auth
   ```

2. Daftarkan resource dan client seperti bagian pendaftaran di atas, dengan
   `SSO_AUDIENCE` = origin publik admin (mis. `https://admin.azetta.id`).
3. Pastikan akun staf berperan SSO `user` atau `superadmin` (bukan `guest`).
   Bila perlu peran khusus Azetta, jalankan dari terminal container `sso-api`
   di Coolify: `bun src/scripts/app-role.ts --username <username> --client
   <client_id> --role admin` (atau `super_admin`).
4. `TRUSTED_ORIGINS` di SSO **tidak** perlu diisi untuk alur ini: browser
   memakai halaman login SSO (pola A1) dan pertukaran token/discovery/JWKS/
   UserInfo dilakukan server-ke-server. `TRUSTED_ORIGINS` hanya dibutuhkan
   bila aplikasi memakai form login sendiri (pola A2).

### Di sisi Azetta (Coolify)

Isi environment variables berikut pada resource Azetta (set _Build time_ =
_Not available during build_):

```bash
SSO_ISSUER=https://sso.<domain>/api/auth
SSO_CLIENT_ID=<client_id>
SSO_CLIENT_SECRET=<client_secret>
SSO_AUDIENCE=https://admin.azetta.id
```

`docker-compose.coolify.yml` sudah meneruskan keempatnya ke container `admin`,
dan `SSO_ISSUER`/`SSO_CLIENT_ID`/`SSO_AUDIENCE` ke container `api` (secret
tidak perlu di API). Setelah mengubah env, deploy ulang agar `admin` dan `api`
memakai nilainya.

Container `admin` dan `api` harus bisa melakukan HTTPS keluar ke domain SSO.
Uji dari container:

```bash
bun -e "fetch('https://sso.<domain>/api/auth/.well-known/openid-configuration').then(r => console.log(r.status))"
```

Bila gagal (mis. DNS internal atau hairpin NAT ke IP publik VPS), tambahkan
`extra_hosts` pada service `api` dan `admin` di `docker-compose.coolify.yml`
agar hostname SSO diarahkan ke proxy di host (Traefik tetap melihat SNI dan
`Host` yang benar):

```yaml
extra_hosts:
  - "sso.<domain>:host-gateway"
```

## Uji lokal

1. Jalankan SSO pada port selain 3000 (API Azetta memakai 3000), mis.
   `http://localhost:3300`.
2. Daftarkan klien dari terminal SSO:

   ```bash
   bun src/scripts/register-app.ts \
     --name "Azetta Admin (local)" \
     --origin http://localhost:5174 \
     --redirect http://localhost:5174/login/sso/callback
   ```

   Redirect `http://localhost` otomatis didaftarkan sebagai klien `native`
   sehingga SSO mengizinkan `http` untuk localhost.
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
| `sso_failed` setelah login SSO | Pertukaran code gagal (secret salah), API tidak bisa menjangkau `SSO_ISSUER`/metadata, atau email sudah tertaut ke akun SSO lain. |
| `forbidden` | Klaim `role` bukan salah satu nilai yang dikenali Azetta (`superadmin`, `user`, `super_admin`, `admin`), mis. akun SSO masih `guest`. |
