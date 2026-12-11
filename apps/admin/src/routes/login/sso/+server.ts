import { redirect } from '@sveltejs/kit';
import { getSsoConfig, pkceChallenge, randomUrlSafe, sanitizeNext } from '#lib/server/sso.js';
import type { RequestHandler } from './$types';

const COOKIE_PATH = '/login/sso';
const COOKIE_MAX_AGE = 600;

export const GET: RequestHandler = async ({ cookies, url }) => {
	const config = getSsoConfig();
	if (!config) throw redirect(303, '/login?error=sso_disabled');

	const state = randomUrlSafe();
	const nonce = randomUrlSafe();
	const verifier = randomUrlSafe();
	const next = sanitizeNext(url.searchParams.get('next'));
	const redirectUri = `${url.origin}/login/sso/callback`;
	const secure = url.protocol === 'https:';

	const attributes = {
		path: COOKIE_PATH,
		httpOnly: true,
		sameSite: 'lax' as const,
		secure,
		maxAge: COOKIE_MAX_AGE
	};
	cookies.set('sso_state', state, attributes);
	cookies.set('sso_nonce', nonce, attributes);
	cookies.set('sso_verifier', verifier, attributes);
	cookies.set('sso_next', next, attributes);

	const authorize = new URL(`${config.issuer}/oauth2/authorize`);
	authorize.searchParams.set('response_type', 'code');
	authorize.searchParams.set('client_id', config.clientId);
	authorize.searchParams.set('redirect_uri', redirectUri);
	authorize.searchParams.set('scope', 'openid profile email role');
	authorize.searchParams.set('state', state);
	authorize.searchParams.set('nonce', nonce);
	authorize.searchParams.set('code_challenge', pkceChallenge(verifier));
	authorize.searchParams.set('code_challenge_method', 'S256');
	authorize.searchParams.set('resource', config.audience);

	throw redirect(303, authorize.toString(), { external: true });
};
