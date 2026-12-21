/**
 * Klaim `role` dari SSO bersifat per klien: penetapan per-aplikasi menimpa
 * peran SSO (`superadmin` | `user`), dan kosakatanya milik aplikasi. Azetta
 * mengenali peran SSO sebagai fallback sekaligus peran per-aplikasi yang
 * ditetapkan IT untuk klien admin (`super_admin` | `admin`); nilai lain
 * ditolak (`null`).
 */
const SSO_ROLE_MAP = new Map<string, string>([
	['superadmin', 'super_admin'],
	['user', 'admin'],
	['super_admin', 'super_admin'],
	['admin', 'admin']
]);

export function mapSsoRole(role: unknown): string | null {
	if (typeof role !== 'string') return null;
	return SSO_ROLE_MAP.get(role) ?? null;
}
