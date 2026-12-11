import { describe, expect, it } from 'vitest';
import { mapSsoRole } from '../src/lib/sso-role';

describe('mapSsoRole', () => {
	it('memetakan peran SSO ke peran staf internal', () => {
		expect(mapSsoRole('superadmin')).toBe('super_admin');
		expect(mapSsoRole('user')).toBe('admin');
	});

	it('menolak guest dan nilai yang tidak dikenal', () => {
		expect(mapSsoRole('guest')).toBeNull();
		expect(mapSsoRole('customer')).toBeNull();
		expect(mapSsoRole(undefined)).toBeNull();
		expect(mapSsoRole(['user'])).toBeNull();
	});
});
