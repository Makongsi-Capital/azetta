import { describe, expect, it } from 'vitest';
import { mapSsoRole } from '../src/lib/sso-role';

describe('mapSsoRole', () => {
	it('memetakan peran SSO maupun peran per-aplikasi ke peran staf internal', () => {
		expect(mapSsoRole('superadmin')).toBe('super_admin');
		expect(mapSsoRole('user')).toBe('admin');
		expect(mapSsoRole('super_admin')).toBe('super_admin');
		expect(mapSsoRole('admin')).toBe('admin');
	});

	it('menolak guest dan nilai yang tidak dikenal', () => {
		expect(mapSsoRole('guest')).toBeNull();
		expect(mapSsoRole('customer')).toBeNull();
		expect(mapSsoRole('constructor')).toBeNull();
		expect(mapSsoRole('__proto__')).toBeNull();
		expect(mapSsoRole(undefined)).toBeNull();
		expect(mapSsoRole(['user'])).toBeNull();
	});
});
