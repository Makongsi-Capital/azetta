/**
 * Peran SSO (`superadmin` | `user`) dipetakan ke peran internal Azetta.
 * Apa pun selain dua nilai itu tidak boleh mendapat akses staf, jadi `null`
 * berarti "tolak".
 */
const SSO_ROLE_MAP: Record<string, string> = {
	superadmin: 'super_admin',
	user: 'admin'
};

export function mapSsoRole(role: unknown): string | null {
	if (typeof role !== 'string') return null;
	return SSO_ROLE_MAP[role] ?? null;
}
