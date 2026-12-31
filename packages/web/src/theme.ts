import { computed, ref } from 'vue'

export type ThemeMode = 'light' | 'dark' | 'system'

const STORAGE_KEY = 'theme'
const DARK_QUERY = '(prefers-color-scheme: dark)'
const THEME_LABELS: Record<ThemeMode, string> = { light: '浅色', dark: '深色', system: '跟随系统' }
const NEXT_MODE: Record<ThemeMode, ThemeMode> = { light: 'dark', dark: 'system', system: 'light' }

function systemPrefersDark() {
  return typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches
}

function readThemeMode(): ThemeMode {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved === 'light' || saved === 'dark' || saved === 'system') return saved
  } catch {
    // 隐私模式等场景下 localStorage 不可用时，按跟随系统处理
  }
  return 'system'
}

export const themeMode = ref<ThemeMode>(readThemeMode())
export const themeLabel = computed(() => THEME_LABELS[themeMode.value])

function resolvedTheme() {
  return themeMode.value === 'system' ? (systemPrefersDark() ? 'dark' : 'light') : themeMode.value
}

function applyTheme() {
  const dark = resolvedTheme() === 'dark'
  const root = document.documentElement
  root.classList.toggle('dark', dark)
  root.style.colorScheme = dark ? 'dark' : 'light'
}

export function setThemeMode(mode: ThemeMode) {
  themeMode.value = mode
  try {
    localStorage.setItem(STORAGE_KEY, mode)
  } catch {
    // 存储失败时仅在当前页面生效
  }
  applyTheme()
}

export function cycleThemeMode() {
  setThemeMode(NEXT_MODE[themeMode.value])
}

export function initTheme() {
  applyTheme()
  if (typeof window.matchMedia !== 'function') return
  const media = window.matchMedia(DARK_QUERY)
  const handleChange = () => {
    if (themeMode.value === 'system') applyTheme()
  }
  if (typeof media.addEventListener === 'function') {
    media.addEventListener('change', handleChange)
  } else if (typeof media.addListener === 'function') {
    // 兼容较老的 Safari / WebView
    media.addListener(handleChange)
  }
}
