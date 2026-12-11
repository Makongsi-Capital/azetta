import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export interface SsoConfig {
	issuer: string;
	clientId: string;
	clientSecret: string;
	audience: string;
}

/**
 * Konfigurasi SSO hanya tersedia di server. Bila salah satu nilai kosong,
 * tombol SSO tidak ditampilkan dan rute SSO menolak dengan `sso_disabled`.
 */
export function getSsoConfig(): SsoConfig | null {
	const issuer = (process.env.SSO_ISSUER ?? '').trim().replace(/\/+$/, '');
	const clientId = (process.env.SSO_CLIENT_ID ?? '').trim();
	const clientSecret = (process.env.SSO_CLIENT_SECRET ?? '').trim();
	const audience = (process.env.SSO_AUDIENCE ?? '').trim().replace(/\/+$/, '');

	if (!issuer || !clientId || !clientSecret || !audience) return null;
	return { issuer, clientId, clientSecret, audience };
}

export function randomUrlSafe(bytes = 32): string {
	return randomBytes(bytes).toString('base64url');
}

export function pkceChallenge(verifier: string): string {
	return createHash('sha256').update(verifier).digest('base64url');
}

export function safeEqual(a: string, b: string): boolean {
	const left = Buffer.from(a);
	const right = Buffer.from(b);
	return left.length === right.length && timingSafeEqual(left, right);
}

/** Hanya izinkan path internal agar `next` tidak bisa menjadi open redirect. */
export function sanitizeNext(next: string | null | undefined): string {
	if (!next || !next.startsWith('/') || next.startsWith('//') || next.includes('\\')) {
		return '/dashboard';
	}
	return next;
}
