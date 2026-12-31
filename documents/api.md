# API 接口文档

> **全局约定**：
> 1. 除登录、注册外，所有接口需在 HTTP Header 中携带 `Authorization: Bearer <token>`。
> 2. 统一响应格式：`{ "code": 200, "msg": "success", "data": { ... } }`（注册成功为 `201`）。下文表格仅列出 `data` 内部的核心字段。
> 3. **时间格式**：所有 `DATETIME` 类型字段以 ISO 8601 UTC 字符串返回（如 `2026-12-27T16:46:13.107Z`）；请求中的时间字段接受 ISO 8601（带或不带时区）或 `yyyy-mm-dd hh:mm:ss`，未带时区时按服务器本地时间解析。
> 4. **错误消息**：`msg` 统一为英文 key，前端根据文末「错误码一览」展示中文提示；未列出的 key 显示通用失败提示。
> 5. **路由与限流**：未注册的 `/api/*` 路径直接返回 404 `not_found`，不会先要求登录；登录/注册触发限流时返回 429 并携带 `Retry-After` 响应头。
>
> **健康检查**：`GET /api/health` 公开，仅返回 `{ code: 200, msg: "success", data: { status: "ok" } }`（数据库不可用时 503 `database_unavailable`）；`GET /api/health/details` 仅管理员可访问，返回 `dbConnected` 与 `startedAt`。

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
| 登出 | POST | `/api/sessions/current` | 清除当前 Token（服务端持久化吊销） |
| 当前用户信息 | GET | `/api/user/me` | 返回当前登录用户详细信息 |
| 修改账号信息 | PATCH | `/api/user/me` | 用户修改自己的姓名/邮箱/电话（学号/工号不可修改） |
| 修改密码 | POST | `/api/user/me/password` | 用户修改自己的密码 |
| 重置密码(管理员)| POST | `/api/user/{id}/password`| 管理员重置指定用户的密码 |
| 修改用户资料(管理员)| PATCH | `/api/user/{id}/profile`| 管理员修改指定用户的 profile |
| 修改用户类型(管理员)| PATCH | `/api/user/{id}/role`| 管理员调整用户角色（`user`/`admin`） |
| 停用/启用用户(管理员)| PATCH | `/api/user/{id}/status`| 管理员停用或启用账号（`0`/`1`，不可停用自己） |
| 用户列表 | GET | `/api/user` | 管理员获取用户列表（支持分页/角色/状态/关键字 `q` 筛选；`q` 匹配学号/工号与姓名，最长 50 字） |

### 1. 注册
| 字段 | 类型 | 必填 | 说明 | 示例 |
| :--- | :--- | :--- | :--- | :--- |
| username | string | 是 | 登录账号（学号/工号），4-50 位字母或数字，统一转小写，全局唯一且注册后不可修改 | "20230001" |
| password | string | 是 | 8-16 位，须包含大小写字母、数字和符号（允许符号 `$ @ ! % * ? . & _ -`）；后端哈希存储 | "Pass@1234" |
| profile | object | 是 | 附加信息，结构见下方 | 见下方 |

*`profile` 对象结构：*（`phone` 选填，需为大陆手机号或带区号的固定电话，如 `13800138000` / `020-12345678`；`email` 选填）
```json
{
  "name": "张三",
  "class": "计算机科学与技术231班",
  "phone": "13800138000",
  "email": "zhangsan@example.com"
}
```

* 同一 IP 每小时最多成功注册 30 次（格式错误、重名等失败请求不计数），超出返回 429 `too_many_requests`（带 `Retry-After`）。
* 登录名重复返回 409 `username_already_exists`；`PATCH /api/user/me` 仅修改 `name`、`email`、`phone`，传入 `username` 会被忽略。

### 3. 登出 (`POST /api/sessions/current`)
无请求体。服务端将当前 Token 的 `jti` 写入数据库吊销表，服务重启或多实例下均立即失效。

### 4. 修改密码
`POST /api/user/me/password` 请求体：

| 字段 | 类型 | 必填 | 说明 |
| :--- | :--- | :--- | :--- |
| old_pwd | string | 是 | 当前密码 |
| new_pwd | string | 是 | 新密码，须满足注册密码复杂度要求，且不能与旧密码相同（否则 400 `new_password_cannot_be_the_same_as_old`） |

成功后会换发新 Token，该账号此前签发的 Token 全部失效。

### 5. 重置密码 (管理员)
`POST /api/user/{id}/password` 请求体：

| 字段 | 类型 | 必填 | 说明 |
| :--- | :--- | :--- | :--- |
| new_pwd | string | 是 | 新密码，须满足注册密码复杂度要求 |

* 重置后该账号此前签发的 Token 全部失效；重置自己的密码时响应会返回新的 `token`。
* 账号被停用时会被递增令牌版本，停用前签发的 Token 在重新启用后仍然无效。

### 2. 登录
| 字段 | 类型 | 必填 | 说明 | 示例 |
| :--- | :--- | :--- | :--- | :--- |
| username | string | 是 | 登录账号（学号/工号），不区分大小写 | "20230001" |
| password | string | 是 | 密码 | "Pass@1234" |

* 缺少参数返回 400 `username_and_password_required`；账号或密码错误返回 401 `invalid_credentials`。
* 同一账号 + 客户端 IP 15 分钟内失败 5 次后返回 429 `too_many_login_attempts`（带 `Retry-After`），成功登录后清零；同一 IP 15 分钟内累计失败 300 次也会暂时限制登录。部署在反向代理后时必须通过 `TRUST_PROXY` 配置正确的代理层数，否则限流会按代理地址合并计数。
* 限流计数保存在单进程内存中，服务重启后清零，多实例部署时各实例独立计数。
* 登录成功返回 `token` 与 `role`（`user` / `admin`）。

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
| role | string | 角色（`user`, `admin`） | "user" |
| profile | object | 附加信息（同注册时的 profile 结构） | `{ "name": "张三", ... }` |
| status | int | 状态：1-启用，0-停用 | 1 |

* `PATCH /api/user/me` 请求体：`name`（必填，1-50 字）、`email`（选填，需符合邮箱格式）、`phone`（选填，需为大陆手机号或带区号固话）；`username` 字段会被忽略。旧版本遗留的不合规电话在未改动时允许继续保存，改动后才按新规则校验。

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
| icon | string | 否 | 分类图标（预留字段，当前仅校验最长 255 字符，前端未使用） | "icon-electronic" |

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
| 借还趋势 | GET | `/api/borrows/trend` | 工作台用：近 N 天（含今天）每日申请单数与归还件数，按东八区自然日统计；管理员看全员，普通用户仅本人 |
| 获取借用明细 | GET | `/api/borrows` | 旧版按订单明细返回（用户查自己的，管理员查所有，支持状态筛选）|
| 借用详情 | GET | `/api/borrows/{id}` | 查看订单详情、**各器材的归还进度明细**及归还流水 |
| 审批借用 | PATCH | `/api/borrows/{id}/approve`| **管理员**审批通过，触发库存扣减与状态变更 |
| 修改应还时间 | PATCH | `/api/borrows/{id}/due-date` | **管理员**修改借用中/部分归还订单的应还时间（支持设为未指定） |
| 取消/驳回借用 | PATCH | `/api/borrows/{id}/cancel` | 用户撤回自己的待审批订单，或管理员取消待审批订单 |
| 恢复已取消订单 | PATCH | `/api/borrows/{id}/restore` | **管理员**将已取消（状态 4）的订单恢复为待审批（状态 0），不改动明细与库存 |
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
| start / end | string | 否 | 按 `date_field` 指定的时间筛选的起止日期（`YYYY-MM-DD`，含当天早晚边界）；格式错误或 `start > end` 返回 400 `invalid_date_range` |
| date_field | string | 否 | 与 `start/end` 搭配的时间口径：`submit`（按提交时间，默认）/ `due`（按应还时间，未设置应还时间的订单不会命中时间范围），非法值返回 400 `invalid_date_field` |
| q | string | 否 | 关键字搜索（`trim` 后最长 50 字，超出按前 50 字截取）：纯数字时同时匹配订单号，并匹配借用人学号/工号、姓名与订单内器材名称（不区分大小写，`%`、`_`、`\` 按字面匹配）；与 `scope`、`start/end` 为「且」关系 |

响应 `data`：`{ list, page, pageSize, total, scope, counts }`。不传 `scope` 时 `scope` 自动选择：有待审批取 `pending`，否则有借出中取 `borrowed`，否则 `all`；`counts` 为 `{ all, pending, borrowed, returned, cancelled, overdue }`，按当前用户可见范围、`start/end` 时间范围（含 `date_field` 口径）与关键字 `q` 统计（未设置应还时间的订单不计入 `overdue`）。排序：`pending` 按提交时间升序，`overdue` 按应还时间升序，其余情况 `date_field=due` 时按应还时间降序（未设置应还时间的排在最后），否则按提交时间降序。`list` 中每笔订单包含：`id`、`user_id`、`status`、`submit_at`、`confirm_at`、`due_date`、`last_return_at`（最近一次有效归还时间，未归还过为 `null`，已作废的归还流水不计入）、`remark`、`username`、`user_name`，以及 `items` 器材明细及当前库存：`item_id`、`item_name`、`borrow_qty`、`returned_qty`、`available_stock`、`total_stock`、`item_status`（器材状态：1-启用，0-停用）。

### 0.1 借还趋势 (`GET /api/borrows/trend`)
> 供前端工作台「近 7 天借还趋势」使用：按东八区自然日统计近 N 天（含今天）每日的申请单数与归还件数。

| 查询参数 | 类型 | 必填 | 说明 |
| :--- | :--- | :--- | :--- |
| days | int | 否 | 统计天数（含今天），1–30，默认 7；非整数、越界或非数字返回 400 `invalid_days` |

响应 `data`：`{ days, list }`，`list` 固定按日期升序返回 `days` 项，每项为 `{ date, submitted, returned }`：
- `date`：`YYYY-MM-DD`（东八区自然日，最后一项为今天）；
- `submitted`：当日提交的借用申请单数（含后续被取消的申请）；
- `returned`：当日未作废归还流水的归还件数之和（`is_void = 0`）。

数据范围：管理员统计全部成员；非管理员只统计本人提交的申请与本人订单的归还记录。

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
* 应还时间早于当前时间（以数据库时间为准）返回 400 `due_date_cannot_be_in_the_past`；日期不存在（如 `2027-02-30`）或格式不符返回 400 `invalid_due_date`；未指定应还时间的订单不会计入逾期。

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
| user_info | object | 借用人信息，仅含 `username` 与资料姓名 `name`（不返回完整 profile） | `{ "username": "20230001", "name": "张三" }` |
| admin_info | object | 审批管理员信息（若已审批），仅含 `username` 与 `name` | `{ "username": "admin01", "name": "李四" }` |
| user_id | int | 借用人用户 ID | 12 |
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
    "remark": "边角有轻微划痕"      // 归还备注 (可选；item_condition 为 3 时必填，否则返回 400 damage_remark_is_required)
  }
]
```

> 归还状态为 `3`（损坏/遗失）时 `remark` 去空格后不能为空，需填写损坏/遗失情况说明，便于后续赔偿与追溯。

### 4.1 归还流水查询 (`GET /api/return-records`)
> 管理员按归还时间分页查询全部订单的归还流水，供批量导出使用。

| 查询参数 | 类型 | 必填 | 说明 |
| :--- | :--- | :--- | :--- |
| page / pageSize | int | 否 | 分页，`pageSize` 默认 50、上限 100 |
| start / end | string | 否 | 按**归还时间**（`return_at`）筛选的起止日期（`YYYY-MM-DD`）；格式错误或 `start > end` 返回 400 `invalid_date_range` |
| q | string | 否 | 关键字搜索（`trim` 后最长 50 字，超出按前 50 字截取）：匹配订单号、借用人学号/工号、姓名、器材名称（不区分大小写，`%`、`_`、`\` 按字面匹配）；与 `start/end` 为「且」关系 |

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
- `4`: 已取消（管理员可通过 `PATCH /api/borrows/{id}/restore` 恢复为待审批）

**订单明细状态 (`borrow_order_item.status`)**
- `1`: 未还完
- `2`: 已还清
- `3`: 损坏/遗失 (终态，赔偿由线下处理)

**归还物料状态 (`return_record.item_condition`)**
- `1`: 完好
- `2`: 磨损
- `3`: 损坏

---

## 错误码一览

> 接口响应 `msg` 统一返回英文 key，Web 端按此表展示中文提示；未列出的 key 显示「操作失败，请稍后重试」。

| msg | 中文提示 |
| :--- | :--- |
| `login_required` | 请先登录或重新登录 |
| `admin_required` | 需要管理员权限 |
| `user_not_active` | 账号已停用，请联系管理员 |
| `session_expired` | 登录状态已失效，请重新登录 |
| `username_already_exists` | 该学号/工号已被注册 |
| `invalid_username` | 学号/工号为 4-50 位字母或数字 |
| `username_is_required_or_too_long` | 学号/工号不能为空且不超过 50 个字符 |
| `username_and_password_required` | 请输入用户名和密码 |
| `invalid_credentials` | 用户名或密码错误 |
| `password_rule` | 密码需为 8-16 位，仅可使用字母、数字和 $@!%*?.&_-，且必须包含大写字母、小写字母、数字和符号 |
| `too_many_login_attempts` | 登录尝试次数过多，请稍后再试 |
| `too_many_requests` | 操作过于频繁，请稍后再试 |
| `new_password_cannot_be_the_same_as_old` | 新密码不能与旧密码相同 |
| `name_is_required_or_too_long` | 姓名不能为空且不超过 50 个字符 |
| `invalid_name` | 名称不能为空且不超过 100 个字符 |
| `invalid_email` | 邮箱格式不正确 |
| `invalid_phone` | 联系电话格式不正确 |
| `old_password_is_incorrect` | 旧密码不正确 |
| `profile_with_name_is_required` | 请填写姓名 |
| `profile_field_too_long` | 资料字段内容过长 |
| `invalid_role` | 用户类型不合法 |
| `cannot_demote_yourself` | 不能取消自己的管理员权限 |
| `cannot_disable_yourself` | 不能停用自己的账号 |
| `user_not_found` | 用户不存在 |
| `invalid_id` | 参数不合法 |
| `invalid_status` | 状态参数不合法 |
| `status_must_be_0_or_1` | 状态只能是启用或停用 |
| `equipment_not_found` | 器材不存在 |
| `equipment_not_available` | 该器材已停用或不存在 |
| `unavailable_equipment` | 该器材已停用或下架 |
| `insufficient_available_stock` | 可用库存不足 |
| `total_stock_must_be_non_negative` | 总库存不能为负数 |
| `total_stock_cannot_be_less_than_borrowed` | 总库存不能少于已借出数量 |
| `total_stock_cannot_be_reduced` | 总库存不足，无法核减 |
| `available_stock_must_be_between_zero_and_total_stock` | 可用库存需在 0 与总库存之间 |
| `category_not_found` | 分类不存在或已停用 |
| `category_is_disabled` | 所属分类已停用，请先启用分类 |
| `parent_category_is_disabled` | 父分类已停用，请先启用父分类 |
| `category_has_active_items_or_children` | 该分类下仍有启用器材或子分类，请先停用它们 |
| `category_name_already_exists_under_parent` | 同一父分类下名称已存在 |
| `category_id_is_required` | 请选择分类 |
| `invalid_category_id` | 分类不合法 |
| `invalid_parent_category` | 父分类不合法或会形成循环 |
| `parent_category_not_found` | 父分类不存在或已停用 |
| `parent_id_must_be_non_negative` | 父分类不合法 |
| `sort_order_must_be_an_integer` | 排序必须是整数 |
| `icon_must_be_a_string_or_null` | 图标格式不正确 |
| `icon_too_long` | 图标不能超过 255 个字符 |
| `description_must_be_a_string_or_null` | 描述格式不正确 |
| `description_too_long` | 描述不能超过 1000 个字符 |
| `borrow_not_found` | 借用订单不存在 |
| `borrow_access_denied` | 无权查看该借用订单 |
| `borrow_is_not_pending` | 订单不是待审批状态 |
| `borrow_is_not_active` | 订单当前状态不能归还 |
| `only_pending_borrows_can_be_cancelled` | 只有待审批的订单可以取消 |
| `borrow_is_not_cancelled` | 只有已取消的订单可以恢复 |
| `invalid_borrow_status` | 订单状态参数不合法 |
| `invalid_borrow_scope` | 借用筛选条件不合法 |
| `invalid_equipment_status` | 器材状态参数不合法 |
| `invalid_equipment_state` | 器材筛选条件不合法 |
| `invalid_characters` | 输入内容包含非法字符 |
| `invalid_request` | 请求参数不合法 |
| `invalid_due_date` | 应还时间格式不正确 |
| `invalid_date_range` | 时间范围格式不正确，开始日期不能晚于结束日期 |
| `invalid_date_field` | 时间筛选口径不合法（仅支持 `submit` / `due`） |
| `invalid_days` | 趋势统计天数不合法（需为 1–30 的整数） |
| `borrow_cannot_edit_due_date` | 只有借用中或部分归还的订单可以修改应还时间 |
| `due_date_cannot_be_in_the_past` | 应还时间不能早于当前时间 |
| `due_date_out_of_range` | 应还时间不能超过 10 年后 |
| `due_date_is_required` | 请选择应还时间 |
| `equipment_is_not_in_borrow` | 该器材不在此订单中 |
| `return_quantity_exceeds_unreturned_quantity` | 归还数量超过未归还数量 |
| `items_must_contain_unique_positive_quantities` | 借用器材与数量不合法 |
| `returns_must_contain_unique_positive_quantities_and_valid_conditions` | 归还信息不合法 |
| `remark_must_be_at_most_255_characters` | 备注不能超过 255 个字符 |
| `damage_remark_is_required` | 损坏或遗失归还请填写情况说明 |
| `return_record_not_found` | 归还流水不存在 |
| `return_record_already_void` | 该归还流水已作废 |
| `return_record_cannot_be_reversed` | 该归还流水无法作废 |
| `returned_equipment_is_already_borrowed` | 归还的器材已被再次借出，无法作废 |
| `void_reason_is_required_and_must_be_at_most_255_characters` | 请填写作废原因且不超过 255 个字符 |
| `no_fields_to_update` | 没有需要更新的内容 |
| `not_found` | 请求的资源不存在 |
| `invalid_json` | 请求数据格式不正确 |
| `payload_too_large` | 提交的数据过大 |
| `unsupported_media_type` | 请求格式不受支持 |
| `internal_error` | 服务器开小差了，请稍后重试 |
| `database_unavailable` | 数据库暂时不可用，请稍后重试 |
