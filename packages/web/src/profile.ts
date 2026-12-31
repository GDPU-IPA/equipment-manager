export interface ProfileOwner {
  username: string
  profile: unknown
}

export function profileRecord(profile: unknown): Record<string, unknown> {
  return profile && typeof profile === 'object' && !Array.isArray(profile)
    ? profile as Record<string, unknown>
    : {}
}

export function profileField(profile: unknown, key: string): string {
  const value = profileRecord(profile)[key]
  return typeof value === 'string' ? value : ''
}

export function displayNameOf(user?: ProfileOwner | null): string {
  if (!user) return '用户'
  return profileField(user.profile, 'name').trim() || user.username || '用户'
}

export function initialOf(user?: ProfileOwner | null): string {
  return displayNameOf(user).slice(0, 1).toUpperCase()
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
}

export function isValidPhone(value: string): boolean {
  return /^(?:(?:\+?86)?1[3-9]\d{9}|0\d{2,3}-?\d{7,8})$/.test(value)
}
