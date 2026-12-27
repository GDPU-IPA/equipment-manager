let bar: HTMLDivElement | null = null
let hideTimer: number | undefined

function barElement() {
  if (!bar) {
    bar = document.createElement('div')
    bar.className = 'route-progress'
    document.body.appendChild(bar)
  }
  return bar
}

export function startProgress() {
  window.clearTimeout(hideTimer)
  const el = barElement()
  el.style.transition = 'none'
  el.style.opacity = '1'
  el.style.width = '15%'
  void el.offsetWidth
  el.style.transition = 'width 4s cubic-bezier(0.15, 0.6, 0.35, 1)'
  el.style.width = '80%'
}

export function finishProgress() {
  if (!bar) return
  const el = bar
  window.clearTimeout(hideTimer)
  el.style.transition = 'width 0.2s ease, opacity 0.25s ease 0.1s'
  el.style.width = '100%'
  el.style.opacity = '0'
  hideTimer = window.setTimeout(() => {
    el.style.transition = 'none'
    el.style.width = '0'
  }, 400)
}

export function showRouteError(title: string, detail: string) {
  if (document.querySelector('.route-error')) return
  const box = document.createElement('div')
  box.className = 'route-error'
  const heading = document.createElement('strong')
  heading.textContent = title
  const text = document.createElement('p')
  text.textContent = detail
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = '刷新页面'
  button.addEventListener('click', () => window.location.reload())
  box.append(heading, text, button)
  document.body.appendChild(box)
}
