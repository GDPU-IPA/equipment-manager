export function sanitizeRedirect(raw: unknown): string {
  const value = Array.isArray(raw) ? raw[0] : raw
  if (typeof value !== 'string') return ''
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return ''
  if (value === '/login' || value.startsWith('/login?') || value.startsWith('/login#')) return ''
  return value
}
