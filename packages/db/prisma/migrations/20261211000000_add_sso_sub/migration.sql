-- Opaque stable subject dari SSO; dipakai untuk memetakan akun tanpa menyimpan
-- password atau token SSO di aplikasi ini.
ALTER TABLE "user" ADD COLUMN "ssoSub" TEXT;

CREATE UNIQUE INDEX "user_ssoSub_key" ON "user"("ssoSub");
