import { APIError, createAuthEndpoint } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import { z } from 'zod';
import { getEnv } from '../env';
import { mapSsoRole } from './sso-role';
import { prisma } from './prisma';

interface OidcMetadata {
	jwksUri: string;
	userInfoEndpoint: string;
}

interface SsoProfile {
	sub?: unknown;
	email?: unknown;
	name?: unknown;
}

const METADATA_TTL_MS = 60 * 60 * 1000;
let metadataCache: { issuer: string; value: OidcMetadata; expiresAt: number } | null = null;
let jwksCache: { uri: string; value: ReturnType<typeof createRemoteJWKSet> } | null = null;

function unauthenticated(message: string): APIError {
	return APIError.fromStatus('UNAUTHORIZED', { message });
}

async function getOidcMetadata(issuer: string): Promise<OidcMetadata> {
	if (metadataCache?.issuer === issuer && metadataCache.expiresAt > Date.now()) {
		return metadataCache.value;
	}

	const response = await fetch(`${issuer}/.well-known/openid-configuration`, {
		headers: { accept: 'application/json' }
	}).catch(() => null);

	if (!response?.ok) {
		throw APIError.fromStatus('BAD_GATEWAY', {
			message: 'Konfigurasi SSO tidak dapat diambil.'
		});
	}

	const document = (await response.json()) as {
		jwks_uri?: unknown;
		userinfo_endpoint?: unknown;
	};
	if (typeof document.jwks_uri !== 'string' || typeof document.userinfo_endpoint !== 'string') {
		throw APIError.fromStatus('BAD_GATEWAY', {
			message: 'Metadata SSO tidak lengkap.'
		});
	}

	const value = {
		jwksUri: document.jwks_uri,
		userInfoEndpoint: document.userinfo_endpoint
	};
	metadataCache = { issuer, value, expiresAt: Date.now() + METADATA_TTL_MS };
	return value;
}

function getJwks(uri: string) {
	if (jwksCache?.uri !== uri) {
		jwksCache = { uri, value: createRemoteJWKSet(new URL(uri)) };
	}
	return jwksCache.value;
}

/**
 * Memverifikasi ID token dan access token SSO secara offline (JWKS). Nonce
 * memastikan ID token berasal dari permintaan login yang dibuat admin.
 */
async function verifyTokens(input: {
	issuer: string;
	clientId: string;
	audience: string;
	idToken: string;
	accessToken: string;
	nonce: string;
}): Promise<JWTPayload> {
	const metadata = await getOidcMetadata(input.issuer);
	const jwks = getJwks(metadata.jwksUri);

	let idClaims: JWTPayload;
	try {
		const verified = await jwtVerify(input.idToken, jwks, {
			issuer: input.issuer,
			audience: input.clientId,
			clockTolerance: 60
		});
		idClaims = verified.payload;
	} catch {
		throw unauthenticated('ID token SSO tidak valid.');
	}

	if (idClaims.nonce !== input.nonce) {
		throw unauthenticated('Nonce SSO tidak cocok.');
	}

	let accessClaims: JWTPayload;
	try {
		const verified = await jwtVerify(input.accessToken, jwks, {
			issuer: input.issuer,
			audience: input.audience,
			typ: 'at+jwt',
			requiredClaims: ['azp'],
			clockTolerance: 60
		});
		accessClaims = verified.payload;
	} catch {
		throw unauthenticated('Access token SSO tidak valid.');
	}

	if (accessClaims.client_id !== input.clientId && accessClaims.azp !== input.clientId) {
		throw unauthenticated('Access token SSO bukan milik klien admin.');
	}
	if (typeof idClaims.sub !== 'string' || idClaims.sub !== accessClaims.sub) {
		throw unauthenticated('Subjek ID token dan access token berbeda.');
	}

	return idClaims;
}

async function fetchProfile(metadata: OidcMetadata, accessToken: string): Promise<SsoProfile> {
	const response = await fetch(metadata.userInfoEndpoint, {
		headers: { authorization: `Bearer ${accessToken}`, accept: 'application/json' }
	}).catch(() => null);

	if (!response?.ok) {
		throw APIError.fromStatus('BAD_GATEWAY', {
			message: 'Profil SSO tidak dapat diambil.'
		});
	}

	return (await response.json()) as SsoProfile;
}

/**
 * Endpoint internal yang dipanggil admin setelah menukar authorization code.
 * Endpoint ini memverifikasi token SSO sendiri, memetakan identitas ke akun
 * Azetta, lalu membuat sesi Better Auth (cookie `azetta.*`).
 */
export function ssoSessionPlugin() {
	return {
		id: 'sso-session',
		endpoints: {
			ssoSession: createAuthEndpoint(
				'/sso/session',
				{
					method: 'POST',
					body: z.object({
						idToken: z.string().min(1),
						accessToken: z.string().min(1),
						nonce: z.string().min(1)
					})
				},
				async (ctx) => {
					const env = getEnv();
					if (!env.SSO_ISSUER || !env.SSO_CLIENT_ID || !env.SSO_AUDIENCE) {
						throw APIError.fromStatus('NOT_IMPLEMENTED', {
							message: 'SSO belum dikonfigurasi di server ini.'
						});
					}

					const issuer = env.SSO_ISSUER.replace(/\/+$/, '');
					const audience = env.SSO_AUDIENCE.replace(/\/+$/, '');
					const clientId = env.SSO_CLIENT_ID.trim();
					const claims = await verifyTokens({
						issuer,
						clientId,
						audience,
						idToken: ctx.body.idToken,
						accessToken: ctx.body.accessToken,
						nonce: ctx.body.nonce
					});

					const metadata = await getOidcMetadata(issuer);
					const profile = await fetchProfile(metadata, ctx.body.accessToken);

					const sub = String(claims.sub);
					if (profile.sub !== sub) {
						throw unauthenticated('Profil SSO tidak cocok dengan token.');
					}
					if (typeof profile.email !== 'string' || !profile.email.includes('@')) {
						throw unauthenticated('SSO tidak mengembalikan email.');
					}

					// SSO mengirim `role` per klien di ID token; UserInfo hanya untuk profil.
					const role = mapSsoRole(claims.role);
					if (!role) {
						throw APIError.fromStatus('FORBIDDEN', {
							message: 'Akun SSO ini tidak memiliki akses staf Azetta.'
						});
					}

					const email = profile.email.trim().toLowerCase();
					const name =
						typeof profile.name === 'string' && profile.name.trim() !== ''
							? profile.name.trim()
							: email;
					const now = new Date();

					let userId: string;
					const existing = await prisma.user.findUnique({ where: { ssoSub: sub } });
					if (existing) {
						await prisma.user.update({
							where: { id: existing.id },
							data: { role, emailVerified: true, lastLoginAt: now }
						});
						userId = existing.id;
					} else {
						const byEmail = await prisma.user.findUnique({ where: { email } });
						if (byEmail) {
							if (byEmail.ssoSub && byEmail.ssoSub !== sub) {
								throw APIError.fromStatus('CONFLICT', {
									message: 'Email ini sudah tertaut ke akun SSO lain.'
								});
							}
							await prisma.user.update({
								where: { id: byEmail.id },
								data: { ssoSub: sub, role, emailVerified: true, lastLoginAt: now }
							});
							userId = byEmail.id;
						} else {
							const created = await ctx.context.internalAdapter.createUser(
								{
									email,
									name,
									emailVerified: true,
									role,
									ssoSub: sub,
									lastLoginAt: now
								},
								{
									method: 'sso-oidc',
									sso: { providerId: 'sso', profile: { ...profile } }
								}
							);
							userId = created.id;
						}
					}

					const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
					const session = await ctx.context.internalAdapter.createSession(user.id);
					await setSessionCookie(ctx, { session, user });

					return ctx.json({
						user: { id: user.id, email: user.email, name: user.name, role: user.role }
					});
				}
			)
		}
	};
}
