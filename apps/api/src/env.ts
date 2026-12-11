import { Type, type Static } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';

const EnvSchema = Type.Object({
	NODE_ENV: Type.Union(
		[Type.Literal('development'), Type.Literal('test'), Type.Literal('production')],
		{ default: 'development' }
	),
	PORT: Type.Number({ default: 3000, minimum: 1, maximum: 65535 }),
	DATABASE_URL: Type.String({ minLength: 1 }),
	BETTER_AUTH_SECRET: Type.String({ minLength: 32 }),
	BETTER_AUTH_URL: Type.String({ minLength: 1 }),
	COOKIE_DOMAIN: Type.String({ default: '' }),
	WEB_ORIGIN: Type.String({ default: '' }),
	ADMIN_ORIGIN: Type.String({ default: '' }),
	IP_HASH_SALT: Type.String({ minLength: 1 }),
	OBJECT_STORAGE_ENDPOINT: Type.Optional(Type.String()),
	OBJECT_STORAGE_REGION: Type.Optional(Type.String()),
	OBJECT_STORAGE_ACCESS_KEY_ID: Type.String({ minLength: 1 }),
	OBJECT_STORAGE_SECRET_ACCESS_KEY: Type.String({ minLength: 1 }),
	OBJECT_STORAGE_BUCKET: Type.String({ minLength: 1 }),
	OBJECT_STORAGE_PUBLIC_URL: Type.String({ minLength: 1 }),
	OBJECT_STORAGE_MAX_UPLOAD_BYTES: Type.Optional(Type.Number({ minimum: 1 })),
	TURNSTILE_SECRET_KEY: Type.String({ minLength: 1 }),
	RESEND_API_KEY: Type.String({ minLength: 1 }),
	MAIL_FROM: Type.String({ minLength: 1 }),
	SALES_NOTIFY_EMAIL: Type.String({ minLength: 1 }),
	/** SSO OIDC issuer, mis. https://auth.contoh.id/api/auth. Kosong = SSO mati. */
	SSO_ISSUER: Type.String({ default: '' }),
	/** client_id yang dipakai admin untuk login SSO (dicek pada token). */
	SSO_CLIENT_ID: Type.String({ default: '' }),
	/** Origin publik admin; harus sama dengan `resource` yang diminta admin. */
	SSO_AUDIENCE: Type.String({ default: '' }),
	ADMIN_EMAIL_SEED: Type.Optional(Type.String()),
	ADMIN_PASSWORD_SEED: Type.Optional(Type.String())
});

export type Env = Static<typeof EnvSchema>;

export class EnvValidationError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'EnvValidationError';
	}
}

const REQUIRED_KEYS = [
	'DATABASE_URL',
	'BETTER_AUTH_SECRET',
	'BETTER_AUTH_URL',
	'IP_HASH_SALT',
	'OBJECT_STORAGE_ACCESS_KEY_ID',
	'OBJECT_STORAGE_SECRET_ACCESS_KEY',
	'OBJECT_STORAGE_BUCKET',
	'OBJECT_STORAGE_PUBLIC_URL',
	'TURNSTILE_SECRET_KEY',
	'RESEND_API_KEY',
	'MAIL_FROM',
	'SALES_NOTIFY_EMAIL'
] as const;

const URL_KEYS = ['BETTER_AUTH_URL', 'OBJECT_STORAGE_PUBLIC_URL'] as const;

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
	const missing = REQUIRED_KEYS.filter((key) => (source[key] ?? '').trim() === '');
	if (missing.length > 0) {
		throw new EnvValidationError(`Variabel environment wajib belum diisi: ${missing.join(', ')}`);
	}

	const input: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(source)) {
		if (value !== undefined) input[key] = value;
	}

	const parsed = Value.Convert(EnvSchema, Value.Default(EnvSchema, input));

	if (!Value.Check(EnvSchema, parsed)) {
		const details = [...Value.Errors(EnvSchema, parsed)].map(
			(error) => `${error.path === '' ? 'env' : error.path}: ${error.message}`
		);
		throw new EnvValidationError(`Konfigurasi environment tidak valid:\n- ${details.join('\n- ')}`);
	}

	const invalidUrls = URL_KEYS.filter((key) => {
		try {
			new URL(String(parsed[key]));
			return false;
		} catch {
			return true;
		}
	});
	if (invalidUrls.length > 0) {
		throw new EnvValidationError(`Nilai URL tidak valid: ${invalidUrls.join(', ')}`);
	}

	return parsed as Env;
}

let cached: Env | undefined;

export function getEnv(): Env {
	cached ??= loadEnv();
	return cached;
}
