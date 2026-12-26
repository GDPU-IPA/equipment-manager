import { createRouter, createWebHistory } from 'vue-router'
import routes from '../routes'
import axios from 'axios'
import { ElMessage } from 'element-plus'
import { errorMessage } from '../api'
import { clearSession, currentUser, loadCurrentUser } from '../session'


const router = createRouter({
    history:createWebHistory(),
    routes,
})

router.beforeEach(async to => {
    if (to.meta.layout === 'auth') return true
    if (!localStorage.getItem('token')) return '/login'
    let user = currentUser.value
    if (!user) {
        try {
            user = await loadCurrentUser()
        } catch (error) {
            if (axios.isAxiosError(error) && error.response?.status === 401) {
                clearSession()
                return '/login'
            }
            ElMessage.error(errorMessage(error))
            return false
        }
    }
    if (to.meta.admin && user.role !== 'admin') return '/'
    return true
})

export default router
