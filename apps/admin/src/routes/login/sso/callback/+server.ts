import { redirect } from '@sveltejs/kit';
import { ApiRequestError, apiRequestRaw, parseSetCookie } from '#lib/server/api.js';
import { getSsoConfig, safeEqual, sanitizeNext } from '#lib/server/sso.js';
import type { RequestHandler } from './$types';

const COOKIE_PATH = '/login/sso';
const SSO_COOKIES = ['sso_state', 'sso_nonce', 'sso_verifier', 'sso_next'];

interface TokenResponse {
	access_token?: string;
	id_token?: string;
}

interface SsoSessionResponse {
	user: { role?: string };
}

function redirectToLogin(error: string): never {
	throw redirect(303, `/login?error=${error}`);
}

export const GET: RequestHandler = async ({ cookies, url, fetch }) => {
	const config = getSsoConfig();
	if (!config) redirectToLogin('sso_disabled');

	const state = cookies.get('sso_state');
	const nonce = cookies.get('sso_nonce');
	const verifier = cookies.get('sso_verifier');
	const next = sanitizeNext(cookies.get('sso_next'));
	for (const name of SSO_COOKIES) cookies.delete(name, { path: COOKIE_PATH });

	if (url.searchParams.get('error')) redirectToLogin('sso_denied');

	const returnedState = url.searchParams.get('state');
	const issuer = url.searchParams.get('iss');
	if (!state || !returnedState || !safeEqual(state, returnedState)) {
		redirectToLogin('sso_state');
	}
	if (issuer && issuer !== config.issuer) redirectToLogin('sso_state');

	const code = url.searchParams.get('code');
	if (!code) redirectToLogin('sso_failed');
	if (!nonce || !verifier) redirectToLogin('sso_state');

	const body = new URLSearchParams({
		grant_type: 'authorization_code',
		code,
		redirect_uri: `${url.origin}/login/sso/callback`,
		code_verifier: verifier,
		resource: config.audience
	});

	const tokenResponse = await fetch(`${config.issuer}/oauth2/token`, {
		method: 'POST',
		headers: {
			accept: 'application/json',
			'content-type': 'application/x-www-form-urlencoded',
			authorization: `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString('base64')}`
		},
		body
	}).catch(() => null);
	if (!tokenResponse?.ok) redirectToLogin('sso_failed');

	const tokens = (await tokenResponse.json().catch(() => null)) as TokenResponse | null;
	if (!tokens?.access_token || !tokens.id_token) redirectToLogin('sso_failed');

	let apiResult;
	try {
		apiResult = await apiRequestRaw<SsoSessionResponse>('/api/auth/sso/session', {
			method: 'POST',
			body: { idToken: tokens.id_token, accessToken: tokens.access_token, nonce },
			fetcher: fetch
		});
	} catch (error) {
		if (error instanceof ApiRequestError) {
			redirectToLogin(error.status === 403 ? 'forbidden' : 'sso_failed');
		}
		throw error;
	}

	const role = apiResult.data?.user.role;
	if (role !== 'admin' && role !== 'super_admin') redirectToLogin('forbidden');

	for (const header of apiResult.setCookies) {
		const parsed = parseSetCookie(header);
		if (parsed) {
			cookies.set(parsed.name, parsed.value, {
				...parsed.options,
				secure: url.protocol === 'https:'
			});
		}
	}

	throw redirect(303, next);
};
