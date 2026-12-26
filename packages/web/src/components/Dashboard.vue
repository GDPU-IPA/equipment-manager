<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { api, errorMessage, type ApiResponse, type PageData } from '../api'
import { currentUser } from '../session'

const equipmentTotal = ref(0)
const borrowTotal = ref(0)
const userTotal = ref(0)
const categoryTotal = ref(0)
const loading = ref(false)
const error = ref('')

async function loadSummary() {
  loading.value = true
  error.value = ''
  try {
    const users = currentUser.value?.role === 'admin'
      ? api.get<ApiResponse<PageData<unknown>>>('/user', { params: { pageSize: 1 } })
      : null
    const [equipments, borrows, categories, userResult] = await Promise.all([
      api.get<ApiResponse<PageData<unknown>>>('/equipments', { params: { pageSize: 1 } }),
      api.get<ApiResponse<PageData<unknown>>>('/borrows', { params: { pageSize: 1 } }),
      api.get<ApiResponse<unknown[]>>('/categories'),
      users,
    ])
    equipmentTotal.value = equipments.data.data.total
    borrowTotal.value = borrows.data.data.total
    categoryTotal.value = categories.data.data.length
    userTotal.value = userResult ? userResult.data.data.total : 0
  } catch (reason) { error.value = errorMessage(reason) }
  finally { loading.value = false }
}

onMounted(loadSummary)
</script>

<template>
  <div v-loading="loading">
    <div class="card-header message">
      <h2 style="margin-left: 10px;">工作台</h2><el-button :loading="loading" @click="loadSummary">刷新统计</el-button>
    </div>
    <el-alert v-if="error" :title="error" type="error" show-icon class="message" />
    <el-row :gutter="20">
      <el-col :xs="12" :sm="12" :lg="6"><el-card shadow="hover" class="statistic-card"><el-statistic title="器材数量"
            :value="equipmentTotal" /></el-card></el-col>
      <el-col :xs="12" :sm="12" :lg="6"><el-card shadow="hover" class="statistic-card"><el-statistic title="借用明细"
            :value="borrowTotal" /></el-card></el-col>
      <el-col v-if="currentUser?.role === 'admin'" :xs="12" :sm="12" :lg="6"><el-card shadow="hover" class="statistic-card"><el-statistic
            title="用户数量" :value="userTotal" /></el-card></el-col>
      <el-col :xs="12" :sm="12" :lg="6"><el-card shadow="hover" class="statistic-card"><el-statistic title="启用分类"
            :value="categoryTotal" /></el-card></el-col>
    </el-row>
    <el-card shadow="never"><template #header><strong>快捷入口</strong></template>
      <el-space wrap>
        <el-button type="primary" @click="$router.push('/borrows/new')">借用器材</el-button>
        <el-button @click="$router.push('/borrows')">借用记录</el-button>
        <el-button v-if="currentUser?.role === 'admin'" @click="$router.push('/item')">查看器材</el-button>
        <el-button v-if="currentUser?.role === 'admin'" @click="$router.push('/categories')">查看分类</el-button>
        <el-button @click="$router.push('/account')">账号信息</el-button>
      </el-space>
    </el-card>
  </div>
</template>

<style scoped>
.message {
  margin-bottom: 16px;
}

.el-col {
  margin-bottom: 20px;
}

@media (max-width: 768px) {
  .el-row {
    margin-left: -6px !important;
    margin-right: -6px !important;
  }

  .el-col {
    margin-bottom: 12px;
    padding-left: 6px !important;
    padding-right: 6px !important;
  }
}

.el-card {
  border-radius: 11px !important;
}

</style>
