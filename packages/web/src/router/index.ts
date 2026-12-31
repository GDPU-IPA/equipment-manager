import { createRouter, createWebHistory } from 'vue-router'
import routes from '../routes'
import axios from 'axios'
import { ElMessage } from 'element-plus'
import { errorMessage } from '../api'
import { isLoginPath, sanitizeRedirect } from '../redirect'
import { clearSession, currentUser, loadCurrentUser } from '../session'
import { finishProgress, showRouteError, startProgress } from '../progress'


const router = createRouter({
    history:createWebHistory(),
    routes,
})

type RouteLoader = () => Promise<unknown>

export function prefetchRoute(path: string) {
    for (const record of router.resolve(path).matched) {
        for (const component of Object.values(record.components ?? {})) {
            if (typeof component === 'function') {
                void (component as RouteLoader)().catch(() => {})
            }
        }
    }
}

let prefetched = false

router.afterEach(to => {
    finishProgress()
    if (prefetched || to.meta.layout === 'auth') return
    prefetched = true
    const paths = currentUser.value?.role === 'admin'
        ? ['/borrows', '/my-borrows', '/borrows/new', '/item', '/categories', '/users', '/account']
        : ['/my-borrows', '/borrows/new', '/account']
    const preload = () => paths.forEach(prefetchRoute)
    window.setTimeout(() => {
        if (typeof window.requestIdleCallback === 'function') {
            window.requestIdleCallback(preload, { timeout: 2000 })
        } else {
            preload()
        }
    }, 800)
})

const CHUNK_ERROR = /dynamically imported module|Importing a module script failed|Loading chunk/i

router.onError(error => {
    finishProgress()
    const message = error instanceof Error ? error.message : String(error)
    if (CHUNK_ERROR.test(message)) {
        showRouteError('页面资源已更新', '请刷新页面加载最新版本后继续使用。')
    } else {
        showRouteError('页面加载失败', '请检查网络连接后刷新重试。')
    }
})

router.beforeEach(async (to, from) => {
    if (to.path !== from.path) startProgress()
    prefetchRoute(to.fullPath)
    const hasToken = Boolean(localStorage.getItem('token'))
    const loginTarget = (target: string) => target === '/' ? '/login' : { path: '/login', query: { redirect: target } }
    if (to.meta.layout === 'auth') {
        if (!hasToken) return true
        try {
            if (!currentUser.value) await loadCurrentUser()
        } catch (error) {
            if (axios.isAxiosError(error) && error.response?.status === 401) {
                clearSession()
                return true
            }
            ElMessage.error(errorMessage(error))
            throw error
        }
        if (isLoginPath(to.path)) return sanitizeRedirect(to.query.redirect) || '/'
        return true
    }
    if (!hasToken) return loginTarget(to.fullPath)
    let user = currentUser.value
    if (!user) {
        try {
            user = await loadCurrentUser()
        } catch (error) {
            if (axios.isAxiosError(error) && error.response?.status === 401) {
                clearSession()
                return loginTarget(to.fullPath)
            }
            ElMessage.error(errorMessage(error))
            throw error
        }
    }
    if (to.path === '/borrows' && to.query.mine === '1') return '/my-borrows'
    if (to.meta.admin && user.role !== 'admin') {
        if (to.path === '/borrows') return '/my-borrows'
        ElMessage.warning('该页面仅管理员可访问')
        return '/'
    }
    return true
})

export default router
