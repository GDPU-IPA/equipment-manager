import axios from 'axios'

export interface ApiResponse<T> {
  code: number
  msg: string
  data: T
}

export interface PageData<T> {
  list: T[]
  page: number
  pageSize: number
  total: number
}

export const api = axios.create({ baseURL: '/api', timeout: 10000 })
api.interceptors.request.use(config => {
  const token = localStorage.getItem('token')
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})
api.interceptors.response.use(response => {
  const code = response.data?.code
  if (typeof code === 'number' && (code < 200 || code >= 300)) {
    throw new Error(response.data.msg || '请求失败')
  }
  return response
}, error => {
  const url = error.config?.url || ''
  if (axios.isAxiosError(error) && error.response?.status === 401
    && !url.startsWith('/session') && !url.startsWith('/users')
    && !window.location.pathname.startsWith('/login')) {
    localStorage.removeItem('token')
    localStorage.removeItem('role')
    localStorage.removeItem('username')
    window.location.replace('/login')
  }
  return Promise.reject(error)
})

const ERROR_TEXT: Record<string, string> = {
  login_required: '请先登录或重新登录',
  admin_required: '需要管理员权限',
  user_not_active: '账号已停用，请联系管理员',
  session_expired: '登录状态已失效，请重新登录',
  username_already_exists: '该学号/工号已被注册',
  invalid_username: '学号/工号为 4-50 位字母或数字',
  username_is_required_or_too_long: '学号/工号不能为空且不超过 50 个字符',
  username_and_password_required: '请输入用户名和密码',
  invalid_credentials: '用户名或密码错误',
  password_rule: '密码需为 8-16 位，仅可使用字母、数字和 $@!%*?.&_-，且必须包含大写字母、小写字母、数字和符号',
  too_many_login_attempts: '登录尝试次数过多，请稍后再试',
  too_many_requests: '操作过于频繁，请稍后再试',
  new_password_cannot_be_the_same_as_old: '新密码不能与旧密码相同',
  name_is_required_or_too_long: '姓名不能为空且不超过 50 个字符',
  invalid_name: '名称不能为空且不超过 100 个字符',
  invalid_email: '邮箱格式不正确',
  invalid_phone: '联系电话格式不正确',
  old_password_is_incorrect: '旧密码不正确',
  profile_with_name_is_required: '请填写姓名',
  profile_field_too_long: '资料字段内容过长',
  invalid_role: '用户类型不合法',
  cannot_demote_yourself: '不能取消自己的管理员权限',
  cannot_disable_yourself: '不能停用自己的账号',
  user_not_found: '用户不存在',
  invalid_id: '参数不合法',
  invalid_status: '状态参数不合法',
  status_must_be_0_or_1: '状态只能是启用或停用',
  equipment_not_found: '器材不存在',
  equipment_not_available: '该器材已停用或不存在',
  unavailable_equipment: '该器材已停用或下架',
  insufficient_available_stock: '可用库存不足',
  total_stock_must_be_non_negative: '总库存不能为负数',
  total_stock_cannot_be_less_than_borrowed: '总库存不能少于已借出数量',
  total_stock_cannot_be_reduced: '总库存不足，无法核减',
  available_stock_must_be_between_zero_and_total_stock: '可用库存需在 0 与总库存之间',
  category_not_found: '分类不存在或已停用',
  category_is_disabled: '所属分类已停用，请先启用分类',
  parent_category_is_disabled: '父分类已停用，请先启用父分类',
  category_has_active_items_or_children: '该分类下仍有启用器材或子分类，请先停用它们',
  category_name_already_exists_under_parent: '同一父分类下名称已存在',
  category_id_is_required: '请选择分类',
  invalid_category_id: '分类不合法',
  invalid_parent_category: '父分类不合法或会形成循环',
  parent_category_not_found: '父分类不存在或已停用',
  parent_id_must_be_non_negative: '父分类不合法',
  sort_order_must_be_an_integer: '排序必须是整数',
  icon_must_be_a_string_or_null: '图标格式不正确',
  icon_too_long: '图标不能超过 255 个字符',
  description_must_be_a_string_or_null: '描述格式不正确',
  description_too_long: '描述不能超过 1000 个字符',
  borrow_not_found: '借用订单不存在',
  borrow_access_denied: '无权查看该借用订单',
  borrow_is_not_pending: '订单不是待审批状态',
  borrow_is_not_active: '订单当前状态不能归还',
  only_pending_borrows_can_be_cancelled: '只有待审批的订单可以取消',
  borrow_is_not_cancelled: '只有已取消的订单可以恢复',
  invalid_borrow_status: '订单状态参数不合法',
  invalid_borrow_scope: '借用筛选条件不合法',
  invalid_equipment_status: '器材状态参数不合法',
  invalid_equipment_state: '器材筛选条件不合法',
  invalid_characters: '输入内容包含非法字符',
  invalid_request: '请求参数不合法',
  invalid_due_date: '应还时间格式不正确',
  invalid_date_range: '时间范围格式不正确，开始日期不能晚于结束日期',
  invalid_date_field: '时间筛选字段不正确',
  invalid_days: '趋势天数需为 1–30 的整数',
  borrow_cannot_edit_due_date: '只有借用中或部分归还的订单可以修改应还时间',
  due_date_cannot_be_in_the_past: '应还时间不能早于当前时间',
  due_date_out_of_range: '应还时间不能超过 10 年后',
  due_date_is_required: '请选择应还时间',
  equipment_is_not_in_borrow: '该器材不在此订单中',
  return_quantity_exceeds_unreturned_quantity: '归还数量超过未归还数量',
  items_must_contain_unique_positive_quantities: '借用器材与数量不合法',
  returns_must_contain_unique_positive_quantities_and_valid_conditions: '归还信息不合法',
  remark_must_be_at_most_255_characters: '备注不能超过 255 个字符',
  damage_remark_is_required: '损坏或遗失归还请填写情况说明',
  return_record_not_found: '归还流水不存在',
  return_record_already_void: '该归还流水已作废',
  return_record_cannot_be_reversed: '该归还流水无法作废',
  returned_equipment_is_already_borrowed: '归还的器材已被再次借出，无法作废',
  void_reason_is_required_and_must_be_at_most_255_characters: '请填写作废原因且不超过 255 个字符',
  no_fields_to_update: '没有需要更新的内容',
  not_found: '请求的资源不存在',
  invalid_json: '请求数据格式不正确',
  payload_too_large: '提交的数据过大',
  unsupported_media_type: '请求格式不受支持',
  internal_error: '服务器开小差了，请稍后重试',
  database_unavailable: '数据库暂时不可用，请稍后重试',
}

function translateError(raw: string, status?: number) {
  if (ERROR_TEXT[raw]) return ERROR_TEXT[raw]
  if (/^[a-z][a-z0-9_]*$/.test(raw)) return '操作失败，请稍后重试'
  if (status && status >= 500) return '服务器开小差了，请稍后重试'
  return raw
}

function parseRetryAfter(headers: unknown): number | null {
  if (!headers || typeof headers !== 'object') return null
  const record = headers as { get?: (name: string) => unknown; [key: string]: unknown }
  const raw = (typeof record.get === 'function' ? record.get('retry-after') : undefined)
    ?? record['retry-after'] ?? record['Retry-After']
  if (raw === undefined || raw === null || raw === '') return null
  const seconds = Number(raw)
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null
}

function waitTimeText(seconds: number) {
  if (seconds >= 60) return `${Math.ceil(seconds / 60)} 分钟`
  return `${Math.max(1, Math.ceil(seconds))} 秒`
}

export function errorMessage(error: unknown) {
  if (axios.isAxiosError(error)) {
    if (!error.response) {
      if (error.code === 'ECONNABORTED' || /timeout/i.test(error.message)) {
        return '请求超时，请检查网络后重试'
      }
      return '无法连接服务器，请检查网络后重试'
    }
    const raw = error.response.data?.msg || error.message
    const status = error.response.status
    if (status === 429) {
      const retryAfter = parseRetryAfter(error.response.headers)
      if (retryAfter !== null) {
        const wait = waitTimeText(retryAfter)
        if (raw === 'too_many_login_attempts') return `登录尝试次数过多，请约 ${wait} 后再试`
        return `操作过于频繁，请约 ${wait} 后再试`
      }
    }
    return translateError(raw, status)
  }
  if (error instanceof Error) return translateError(error.message)
  return '请求失败'
}
