function normalizedPath(value: string): string {
  const path = (value.split(/[?#]/)[0] || '/').replace(/\/+$/, '')
  return path || '/'
}

export function isLoginPath(path: string): boolean {
  return normalizedPath(path) === '/login'
}

export function sanitizeRedirect(raw: unknown): string {
  const value = Array.isArray(raw) ? raw[0] : raw
  if (typeof value !== 'string') return ''
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return ''
  if (isLoginPath(value)) return ''
  return value
}
