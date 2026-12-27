import { ref, watch } from 'vue'
import { dueAfterDays } from './order'

export type QuickDue = number | 'unset' | null

function pad(value: number) {
  return String(value).padStart(2, '0')
}

export function formatPickerDate(value: string | null) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

export function useDuePicker() {
  const value = ref('')
  const quick = ref<QuickDue>(7)

  watch(value, (current) => {
    if (quick.value === 'unset') {
      if (current) quick.value = null
      return
    }
    if (!current) {
      quick.value = null
      return
    }
    if (typeof quick.value === 'number') {
      const days = quick.value
      const expected = new Date(dueAfterDays(days).replace(' ', 'T')).getTime()
      const actual = new Date(current.replace(' ', 'T')).getTime()
      if (Math.abs(expected - actual) > 1500) quick.value = null
    }
  })

  function pickQuick(days: number) {
    quick.value = days
    value.value = dueAfterDays(days)
  }

  function pickUnset() {
    quick.value = 'unset'
    value.value = ''
  }

  function resetToDays(days = 7) {
    quick.value = days
    value.value = dueAfterDays(days)
  }

  function resetToDate(date: string | null) {
    if (!date) {
      quick.value = 'unset'
      value.value = ''
      return
    }
    quick.value = null
    value.value = formatPickerDate(date)
  }

  function resolve(): { ok: true; dueDate: string | null } | { ok: false; message: string } {
    if (quick.value === 'unset') return { ok: true, dueDate: null }
    if (!value.value) return { ok: false, message: '请选择应还时间或设为未指定' }
    const due = new Date(value.value.replace(' ', 'T'))
    if (Number.isNaN(due.getTime())) return { ok: false, message: '请选择有效的应还时间' }
    if (due.getTime() < Date.now()) return { ok: false, message: '应还时间不能早于当前时间' }
    return { ok: true, dueDate: due.toISOString() }
  }

  return { value, quick, pickQuick, pickUnset, resetToDays, resetToDate, resolve }
}
