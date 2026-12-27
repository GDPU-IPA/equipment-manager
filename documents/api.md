# API 接口文档

> **全局约定**：
> 1. 除登录、注册外，所有接口需在 HTTP Header 中携带 `Authorization: Bearer <token>`。
> 2. 统一响应格式：`{ "code": 200, "msg": "success", "data": { ... } }`（注册成功为 `201`）。下文表格仅列出 `data` 内部的核心字段。
> 3. **时间格式**：所有 `DATETIME` 类型字段统一返回格式为 `yyyy-mm-dd hh:mm:ss.xxxxxx` (如: `2026-09-20 14:30:00.000000`)，前端请求时若传字符串需符合 ISO 8601 或该格式。

## 目录
- [用户管理](#用户管理)
- [器材分类管理](#器材分类管理)
- [器材管理](#器材管理)
- [器材借用与归还](#器材借用与归还)

---

## 用户管理

| 功能 | 请求方法 | URL | 说明 |
| :--- | :--- | :--- | :--- |
| 注册 | POST | `/api/users` | 注册账号（默认角色固定为 `user`） |
| 登录 | POST | `/api/session` | 验证账号密码，返回 Token |
| 登出 | POST | `/api/sessions/current` | 清除当前 Token（服务端配合黑名单） |
| 当前用户信息 | GET | `/api/user/me` | 返回当前登录用户详细信息 |
| 修改账号信息 | PATCH | `/api/user/me` | 用户修改自己的学号/姓名/邮箱/电话 |
| 修改密码 | POST | `/api/user/me/password` | 用户修改自己的密码 |
| 重置密码(管理员)| POST | `/api/user/{id}/password`| 管理员重置指定用户的密码 |
| 修改用户资料(管理员)| PATCH | `/api/user/{id}/profile`| 管理员修改指定用户的 profile |
| 修改用户类型(管理员)| PATCH | `/api/user/{id}/role`| 管理员调整用户角色（`user`/`admin`） |
| 停用/启用用户(管理员)| PATCH | `/api/user/{id}/status`| 管理员停用或启用账号（`0`/`1`，不可停用自己） |
| 用户列表 | GET | `/api/user` | 管理员获取用户列表（支持分页/角色/状态筛选） |

### 1. 注册
| 字段 | 类型 | 必填 | 说明 | 示例 |
| :--- | :--- | :--- | :--- | :--- |
| username | string | 是 | 登录账号（学号/工号），全局唯一 | "20230001" |
| password | string | 是 | 至少8位，须包含大小写字母、数字和符号；后端哈希存储 | "Pass@1234" |
| profile | object | 是 | 附加信息，结构见下方 | 见下方 |

*`profile` 对象结构：*
```json
{
  "name": "张三",
  "class": "计算机科学与技术231班",
  "phone": "13800138000",
  "email": "zhangsan@example.com"
}
```

### 3. 登出 (`POST /api/sessions/current`)
无请求体。服务端撤销当前 Bearer Token。

### 4. 修改密码
`POST /api/user/me/password` 请求体：

| 字段 | 类型 | 必填 | 说明 |
| :--- | :--- | :--- | :--- |
| old_pwd | string | 是 | 当前密码 |
| new_pwd | string | 是 | 新密码，须满足注册密码复杂度要求 |

### 5. 重置密码 (管理员)
`POST /api/user/{id}/password` 请求体：

| 字段 | 类型 | 必填 | 说明 |
| :--- | :--- | :--- | :--- |
| new_pwd | string | 是 | 新密码，须满足注册密码复杂度要求 |

### 2. 登录
| 字段 | 类型 | 必填 | 说明 | 示例 |
| :--- | :--- | :--- | :--- | :--- |
| username | string | 是 | 登录账号（学号/工号） | "20230001" |
| password | string | 是 | 密码 | "Pass@1234" |

#### 响应字段 (data)
| 字段 | 类型 | 说明 | 示例 |
| :--- | :--- | :--- | :--- |
| token | string | JWT 或 Session Token，用于后续鉴权 | "eyJhbGciOiJI..." |
| role | string | 用户角色（`user`, `admin`） | "user" |

### 3. 当前用户信息 (GET `/api/user/me`)
#### 响应字段 (data)
| 字段 | 类型 | 说明 | 示例 |
| :--- | :--- | :--- | :--- |
| id | int | 用户唯一标识 | 1001 |
| username | string | 学号/账号 | "20230001" |
| role | string | 角色 | "student" |
| profile | object | 附加信息（同注册时的 profile 结构） | `{ "name": "张三", ... }` |
| status | int | 状态：1-正常，0-禁用，2-锁定 | 1 |

---

## 器材分类管理

> **注**：此模块对应数据库 `item_category` 表，用于构建树形分类结构。

| 功能 | 请求方法 | URL | 说明 |
| :--- | :--- | :--- | :--- |
| 获取分类列表 | GET | `/api/categories` | 返回启用的分类；管理员传 `all=1` 时同时返回已停用分类（含 `status`） |
| 添加分类 | POST | `/api/categories` | 新增分类（需管理员权限） |
| 修改分类 | PATCH | `/api/categories/{id}` | 修改分类名称、排序、图标、父分类等 |
| 停用/启用分类 | PATCH | `/api/categories/{id}/status`| 修改分类状态（1-启用，0-禁用） |

### 添加/修改分类 (请求体示例)
| 字段 | 类型 | 必填 | 说明 | 示例 |
| :--- | :--- | :--- | :--- | :--- |
| parent_id | int | 是 | 父分类ID，`0` 表示顶级分类 | 0 |
| name | string | 是 | 分类名称（同一父分类下不可重复） | "电子测量仪器" |
| sort_order | int | 否 | 排序权重，数值越小越靠前 | 10 |
| icon | string | 否 | 分类图标（URL 或 class 名，最长 255 字符） | "icon-electronic" |

`PATCH /api/categories/{id}/status` 请求体为 `{ "status": 0 }` 或 `{ "status": 1 }`。只有管理员可以新增、修改或启停分类；修改父分类时不能形成循环引用，父分类与启用器材要求处于启用状态。停用分类前要求该分类下没有启用的器材与启用的子分类（否则 409 `category_has_active_items_or_children`）；启用子分类前要求其父分类已启用（否则 409 `parent_category_is_disabled`）。

---

## 器材管理

> **注**：此模块对应数据库 `item` 表。

| 功能 | 请求方法 | URL | 说明 |
| :--- | :--- | :--- | :--- |
| 获取器材列表 | GET | `/api/equipments` | 返回器材列表（支持分页、名称搜索、分类、状态及视图筛选） |
| 器材状态统计 | GET | `/api/equipments/summary` | 按名称/分类范围返回 全部、可借、已借完、停用 数量 |
| 添加器材 | POST | `/api/equipments` | 新增器材定义及初始库存 |
| 器材详情 | GET | `/api/equipments/{id}` | 查看单个器材详情（含当前可用库存） |
| 修改器材 | PATCH | `/api/equipments/{id}` | 修改器材名称、描述、库存、分类、状态等 |
| 停用/启用器材 | PATCH | `/api/equipments/{id}/status`| 修改器材状态（1-正常，0-报废/停用） |

`GET /api/equipments` 支持参数：`page`、`pageSize`、`name`（转义 `%`/`_`）、`category_id`、`status`（0/1）、`state`（`available` 可借 / `out` 已借完 / `disabled` 停用）；`category_id` 会包含该分类及其全部子分类，分类不存在时返回空列表。`GET /api/equipments/summary` 支持 `name`、`category_id`（同样包含子分类，分类不存在时各项统计为 0），返回 `{ total, available, out, disabled }`。

`PATCH /api/equipments/{id}` 中 `available_stock` 忽略前端传值，由服务端按「总库存 − 活跃订单未归还数量」重算；`total_stock` 不能小于当前已借出未归还数量。启用器材（`status=1`）时要求所属分类已启用，否则返回 400 `category_is_disabled`。

### 添加/修改器材 (请求体示例)
| 字段 | 类型 | 必填 | 说明 | 示例 |
| :--- | :--- | :--- | :--- | :--- |
| name | string | 是 | 器材名称 | "数字万用表" |
| category_id | int | 是 | 关联的分类ID (`item_category.id`) | 5 |
| description| string | 否 | 规格型号/详细描述 | "UT61E, 精度0.05%" |
| total_stock | int | 是 | 总库存数量（物理总数） | 50 |
| available_stock| int | 否 | 当前可用库存（新增时若不传，默认等于 `total_stock`）| 50 |
| status | int | 否 | 状态：1-正常，0-报废/停用（默认1） | 1 |

---

## 器材借用与归还

> **核心模块**：对应数据库 `borrow_order`, `borrow_order_item`, `return_record`。
> **状态机约束**：订单状态由系统根据数量关系自动计算，严禁前端直接传入状态值。

| 功能 | 请求方法 | URL | 说明 |
| :--- | :--- | :--- | :--- |
| 申请借用 | POST | `/api/borrows` | 用户提交借用申请（支持多器材） |
| 订单队列 | GET | `/api/borrows/orders` | 按订单分页返回；管理员默认查全部订单（含本人），`mine=1` 仅查自己的订单；含各状态数量 |
| 获取借用明细 | GET | `/api/borrows` | 旧版按订单明细返回（用户查自己的，管理员查所有，支持状态筛选）|
| 借用详情 | GET | `/api/borrows/{id}` | 查看订单详情、**各器材的归还进度明细**及归还流水 |
| 审批借用 | PATCH | `/api/borrows/{id}/approve`| **管理员**审批通过，触发库存扣减与状态变更 |
| 修改应还时间 | PATCH | `/api/borrows/{id}/due-date` | **管理员**修改借用中/部分归还订单的应还时间（支持设为未指定） |
| 取消/驳回借用 | PATCH | `/api/borrows/{id}/cancel` | 用户撤回自己的待审批订单，或管理员取消待审批订单 |
| 登记归还 | POST | `/api/borrows/{id}/return` | **管理员**登记归还（核心：支持部分归还） |
| 归还流水查询 | GET | `/api/return-records` | **管理员**按归还时间分页查询归还流水（批量导出用） |
| 作废归还记录 | POST | `/api/return-records/{id}/void`| **管理员**作废错误的归还流水（触发冲正机制） |

### 0. 订单队列 (`GET /api/borrows/orders`)
> 对应前端「我的借用」与「借用审批」两个页面：`mine=1` 仅返回当前用户自己的订单；管理员不带 `mine` 时返回全部订单（包含本人的申请，可在审批页直接审批和登记归还，前端会标注「我的申请」）。

| 查询参数 | 类型 | 必填 | 说明 |
| :--- | :--- | :--- | :--- |
| page / pageSize | int | 否 | 分页，`pageSize` 上限 50 |
| scope | string | 否 | `all` / `pending`(待审批) / `borrowed`(借出中，含部分归还) / `overdue`(已逾期：借用中且应还时间早于当前时间，按应还时间升序) / `returned`(已结清) / `cancelled`(已取消)，非法值返回 400 `invalid_borrow_scope` |
| mine | string | 否 | `1` 表示只看自己的订单；非管理员始终只看自己的 |
| start / end | string | 否 | 按订单**提交时间**筛选的起止日期（`YYYY-MM-DD`，含当天早晚边界）；格式错误或 `start > end` 返回 400 `invalid_date_range` |

响应 `data`：`{ list, page, pageSize, total, scope, counts }`。不传 `scope` 时 `scope` 自动选择：有待审批取 `pending`，否则有借出中取 `borrowed`，否则 `all`；`counts` 为 `{ all, pending, borrowed, returned, cancelled, overdue }`，按当前用户可见范围与 `start/end` 时间范围统计（未设置应还时间的订单不计入 `overdue`）。`list` 中每笔订单的 `items` 包含器材明细及当前库存：`item_id`、`item_name`、`borrow_qty`、`returned_qty`、`available_stock`、`total_stock`、`item_status`（器材状态：1-启用，0-停用）。

### 1. 申请借用 (`POST /api/borrows`)
| 字段 | 类型 | 必填 | 说明 | 示例 |
| :--- | :--- | :--- | :--- | :--- |
| items | array | 是 | 借用的器材明细列表 | 见下方 |
| remark | string | 否 | 订单级备注/借用事由 | "物理实验使用" |

*`items` 数组元素结构：*
```json
[
  { "item_id": 101, "borrow_qty": 2 },
  { "item_id": 105, "borrow_qty": 1 }
]
```
`remark` 可选且不超过 255 字符；`items` 不能为空、`item_id` 不可重复且数量为正整数；器材需处于启用状态且可用库存充足（否则返回 400 `equipment_not_available` 或 409 `insufficient_available_stock`）。

### 2. 审批借用 (`PATCH /api/borrows/{id}/approve`)
| 字段 | 类型 | 必填 | 说明 | 示例 |
| :--- | :--- | :--- | :--- | :--- |
| due_date | string \| null | 否 | 预计应还时间（ISO 8601 或 `yyyy-mm-dd hh:mm:ss`，日期须真实存在且不能早于当前时间）；不传、传 `null` 或空字符串表示未指定 | "2026-10-01T10:00:00.000Z" |

* 管理员可以审批任意待审批订单（包括本人提交的申请）。
* 订单内任一器材已停用/不存在时返回 409 `equipment_not_available`；库存不足返回 409 `insufficient_available_stock`；整个审批在事务内完成，失败不扣库存。
* 应还时间早于服务器当前时间返回 400 `due_date_cannot_be_in_the_past`；日期不存在（如 `2027-02-30`）或格式不符返回 400 `invalid_due_date`；未指定应还时间的订单不会计入逾期。

### 2.1 修改应还时间 (`PATCH /api/borrows/{id}/due-date`)
| 字段 | 类型 | 必填 | 说明 | 示例 |
| :--- | :--- | :--- | :--- | :--- |
| due_date | string \| null | 否 | 新的应还时间；规则同审批（日期须真实存在、不早于当前时间、不超过 10 年后）；不传、传 `null` 或空字符串表示未指定 | "2026-10-05T10:00:00.000Z" |

* 仅管理员可调用，仅借用中（1）或部分归还（2）的订单可以修改，否则返回 409 `borrow_cannot_edit_due_date`。
* 修改后逾期筛选与逾期计数即时按新时间重算；设为未指定后不再计入逾期。

### 3. 借用详情 (`GET /api/borrows/{id}`)
#### 响应字段 (data)
| 字段 | 类型 | 说明 | 示例 |
| :--- | :--- | :--- | :--- |
| id | int | 订单ID | 1001 |
| user_info | object | 借用人信息 (含 username, profile.name) | `{ "username": "20230001", "name": "张三" }` |
| admin_info | object | 审批管理员信息 (若已审批) | `{ "username": "admin01", "name": "李四" }` |
| submit_at | string | 提交申请时间 | "2026-09-20 10:00:00.000000" |
| confirm_at | string | 审批时间 (未审批则为 null) | "2026-09-20 14:30:00.000000" |
| due_date | string \| null | 应还时间（未指定时为 null，不计入逾期） | "2026-10-01 18:00:00.000000" |
| status | int | 订单状态：0-待审批, 1-借用中, 2-部分归还, 3-已结清, 4-已取消 | 1 |
| items | array | **订单明细列表** (见下方) | - |

*`items` 明细数组元素结构：*
```json
{
  "id": 501,
  "item_id": 101,
  "item_name": "数字万用表",
  "borrow_qty": 2,
  "returned_qty": 1,
  "available_stock": 5,
  "total_stock": 10,
  "status": 1, 
  "status_text": "未还完" 
}
```
*(注：明细 status: 1-未还完, 2-已还清, 3-损坏/遗失)*

### 4. 登记归还 (`POST /api/borrows/{id}/return`)
> **业务说明**：支持一次归还多种器材，或只归还某几种器材的部分数量。后端将自动累加 `returned_qty`，恢复 `available_stock`，并重算订单及明细状态。归还状态为 `3`（损坏）时仍累加 `returned_qty` 并将明细置为损坏/遗失，不恢复 `available_stock`，同时核减 `total_stock`，订单按归还数量结清；赔偿由管理员线下处理，系统不建赔偿流程。管理员可在「借用审批」为任意借出中的订单（含本人申请）登记归还；「我的借用」只用于查看自己的申请进度与撤回待审批申请。

| 字段 | 类型 | 必填 | 说明 | 示例 |
| :--- | :--- | :--- | :--- | :--- |
| returns | array | 是 | 本次归还的明细列表 | 见下方 |

*`returns` 数组元素结构：*
```json
[
  { 
    "item_id": 101, 
    "return_qty": 1,             // 本次归还数量 (需 <= borrow_qty - returned_qty)
    "item_condition": 1,         // 归还时物料状态：1-完好, 2-磨损, 3-损坏
    "remark": "边角有轻微划痕"      // 归还备注 (可选)
  }
]
```

### 4.1 归还流水查询 (`GET /api/return-records`)
> 管理员按归还时间分页查询全部订单的归还流水，供批量导出使用。

| 查询参数 | 类型 | 必填 | 说明 |
| :--- | :--- | :--- | :--- |
| page / pageSize | int | 否 | 分页，`pageSize` 默认 50、上限 100 |
| start / end | string | 否 | 按**归还时间**（`return_at`）筛选的起止日期（`YYYY-MM-DD`）；格式错误或 `start > end` 返回 400 `invalid_date_range` |

响应 `data`：`{ list, page, pageSize, total }`，按归还时间倒序。`list` 元素包含：`id`、`order_id`、`item_id`、`item_name`、`return_qty`、`item_condition`（1-完好 2-磨损 3-损坏）、`return_at`、`admin_name`（登记管理员）、`remark`、`is_void`（0-有效 1-已作废）、`void_reason`、`void_at`、`void_by_name`、`user_name`、`username`。

### 5. 作废归还记录 (`POST /api/return-records/{id}/void`)
> **业务说明**：管理员发现某条归还流水登记错误，执行逻辑作废。系统会自动回滚对应的 `returned_qty` 和 `available_stock`，并重算订单状态。原记录不可物理删除。

| 字段 | 类型 | 必填 | 说明 | 示例 |
| :--- | :--- | :--- | :--- | :--- |
| void_reason | string | 是 | 作废原因（强制要求，用于审计） | "手滑多登了1个，实际只收了3个" |

完好或磨损器材归还后计入可用库存；损坏器材不计入可用库存且核减总库存。作废归还记录会冲回相应库存变动（损坏流水恢复总库存）；若完好/磨损器材已再次借出导致无法冲回库存，作废请求会被拒绝。

---

### 核心状态码字典
**借用订单状态 (`borrow_order.status`)**
- `0`: 待审批
- `1`: 借用中
- `2`: 部分归还
- `3`: 已结清 (终态)
- `4`: 已取消 (终态)

**订单明细状态 (`borrow_order_item.status`)**
- `1`: 未还完
- `2`: 已还清
- `3`: 损坏/遗失 (终态，赔偿由线下处理)

**归还物料状态 (`return_record.item_condition`)**
- `1`: 完好
- `2`: 磨损
- `3`: 损坏