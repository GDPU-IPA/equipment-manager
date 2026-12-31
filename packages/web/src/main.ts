import { createApp } from 'vue'
import 'element-plus/theme-chalk/dark/css-vars.css'
import 'element-plus/es/components/message/style/css'
import 'element-plus/es/components/message-box/style/css'
import App from './App.vue'
import router from './router/index.ts'
import { initTheme } from './theme'

initTheme()
createApp(App).use(router).mount('#app')
