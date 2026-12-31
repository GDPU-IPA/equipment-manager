# Equipment Manager (设备管理系统)

基于 **Monorepo** 架构的现代全栈设备管理系统。前后端代码同仓管理，实现类型共享与契约驱动开发。

## 功能概览

- **账号与权限**：学号/工号注册、登录、修改资料与密码；管理员可启停账号、调整角色、重置密码。停用账号或修改密码后旧登录状态立即失效。
- **器材管理**：分类支持父子层级与启停；器材支持名称、分类、描述、总库存与可用库存，可按名称、分类、库存状态筛选；支持复制新增、批量启用/停用、CSV 批量导入，列表显示借出中数量并可查看在借明细。
- **借用流程**：成员选择器材提交申请（购物车与备注本地暂存），管理员可按 7 天快速通过或自定义应还时间审批（也可留作未指定，审批通过立即扣减可用库存）；审批后可在审批页修改应还时间（含改回未指定）；归还时按完好、磨损、损坏登记（损坏核减总库存且必须填写情况说明），支持部分归还、归还流水作废冲正、待审批申请取消、管理员恢复已取消订单，以及按历史订单「再借一单」。
- **查询与跟进**：我的借用与借用审批分开展示，支持自动刷新（30 秒）；支持按状态、提交时间范围及关键字（订单号、学号、姓名、器材名）筛选，并可复制催还文案；人员管理支持按学号/姓名搜索，停用前提示未归还器材；工作台展示待办、逾期、24 小时内到期提醒以及本月概览与热门器材 Top 5。
- **导出**：管理员可按当前筛选导出器材清单，可在人员管理导出分类、器材、成员基础数据；借用审批页可按提交时间导出借用明细、按归还时间导出归还流水（一行一条记录），单个订单也可在详情中导出含归还流水的明细（CSV，UTF-8 带 BOM，可直接用 Excel 打开）。

## 技术栈

### 前端 (packages/web)
- **核心框架**: Vue 3 (Composition API) + TypeScript
- **构建工具**: Vite
- **UI 组件库**: Element Plus (按需自动导入)
- **路由**: Vue Router 4
- **网络请求**: Axios

### 后端 (packages/server)
- **运行环境**: Node.js + TypeScript
- **Web 框架**: Express.js
- **ORM 框架**: Prisma (类型安全)
- **数据库**: PostgreSQL
- **参数校验**: 路由内统一校验与错误码（`packages/server/src/routes/http.ts`）

### 工程化
- **包管理**: pnpm (Workspace)
- **构建编排**: Turborepo
- **共享代码**: `@repo/shared` 目录已预留，当前未承载共享类型与校验

---

## 项目目录结构

```text
equipment-manager/
├── packages/
│   ├── web/                # 前端 Vue3 项目
│   ├── server/             # 后端 Node.js/Express 项目
│   │   ├── .env.example    # 环境变量模板 (需复制为 .env)
│   │   ├── prisma/         # Prisma 数据模型
│   │   └── src/            # 后端源码
│   └── shared/             # 预留共享代码目录
├── documents/              # 接口文档、数据字典等说明
├── package.json            # 根配置 (全局脚本)
├── pnpm-workspace.yaml     # pnpm 工作区配置
├── turbo.json              # Turborepo 构建编排配置
└── README.md
```

## 环境变量

后端环境变量位于 `packages/server/.env`，模板见 `packages/server/.env.example`：

| 变量 | 说明 |
| --- | --- |
| `DATABASE_URL` | PostgreSQL 连接字符串，例如 `postgresql://用户名:密码@localhost:5432/数据库名?schema=public` |
| `JWT_SECRET` | 登录令牌签名密钥，至少 32 字节；修改后所有已登录会话都会失效 |
| `PORT` | 服务监听端口，默认 `3000` |
| `TRUST_PROXY` | 反向代理层数：直连部署留空；仅经一层 nginx 填 `1`；经 Cloudflare 再回源 nginx 填 `2`（Cloudflare 直接回源填 `1`）。用于限流获取真实客户端 IP，漏配会导致所有用户共用同一个限流额度 |
| `CORS_ORIGIN` | 允许跨域访问的前端来源，多个用逗号分隔；前后端同源部署时留空，不发送 CORS 头 |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` / `ADMIN_NAME` | 仅在执行创建首个管理员命令时使用，创建完成后可从 `.env` 移除 |

## 快速开始

### 1. 环境准备
请确保你的本地已安装以下软件：
- **Node.js** >= 20.0.0
- **pnpm** >= 8.0.0 (安装命令: `npm install -g pnpm`)
- **PostgreSQL** >= 14.0

### 2. 安装依赖
在项目**根目录**执行以下命令，安装所有子包的依赖：
```bash
pnpm install
```
> **提示**：`server` 包配置了 `postinstall` 与构建前 `prisma generate`，执行 `pnpm install` 或 `pnpm build` 时会自动按 `schema.prisma` 生成数据库客户端代码；改动 schema 后无需手动执行。

### 3. 配置环境变量
进入后端子包目录，复制环境变量模板并修改为实际的数据库配置和一段足够长的随机密钥：
```bash
cd packages/server
cp .env.example .env
```

### 4. 初始化数据库
回到项目**根目录**，将 Prisma 的数据模型同步到 PostgreSQL 中（创建数据表）：
```bash
cd ../..
pnpm db:push
```

### 5. 创建首个管理员
首次部署时，在后端 `.env` 中配置 `ADMIN_USERNAME`、`ADMIN_PASSWORD` 和 `ADMIN_NAME`，然后在项目根目录执行：
```bash
pnpm --filter server admin:create
```
密码需为 8-16 位，并包含大小写字母、数字和符号。创建命令只允许在数据库中尚无管理员账号时成功；已有管理员时应通过人员管理页面的重置密码流程处理，不要通过公开注册接口提升角色。创建完成后请从 `.env` 中移除这些临时变量。

### 6. 启动开发环境
在**根目录**一键同时启动前端和后端：
```bash
pnpm dev
```
启动成功后，你将看到以下访问地址：
- **前端页面**: [http://localhost:5173](http://localhost:5173)
- **后端接口**: [http://localhost:3000](http://localhost:3000) (例如健康检查接口: `/api/health`)

## 常用命令

```bash
pnpm dev                                 # 同时启动前后端开发环境
pnpm build                               # 构建前端与后端
pnpm --filter server start               # 启动构建后的后端（同时托管前端静态页面）
pnpm --filter server exec tsc --noEmit   # 后端类型检查
pnpm --filter web exec vue-tsc --noEmit  # 前端类型检查
pnpm --filter server db:studio           # 打开 Prisma Studio 查看数据
```

## 部署与更新

1. 构建：
```bash
pnpm install
pnpm build
```
2. 启动后端（默认为 3000 端口，生产环境请用 systemd 或 pm2 之类的进程守护运行，并确保 `.env` 已配置 `DATABASE_URL` 与 `JWT_SECRET`；若经过 nginx / Cloudflare 等反向代理，务必按实际层数配置 `TRUST_PROXY`，并让源站只接受代理回源访问）：
```bash
pnpm --filter server start
```
3. 更新已有部署（以 `develop` 分支为例）：
```bash
git fetch && git reset --hard origin/develop
pnpm install && pnpm build
# 仅当本次更新包含 schema.prisma 变更时，备份后再执行：
# pnpm db:push
# 重启后端进程
```
> 表结构以 `packages/server/prisma/schema.prisma` 为准。纯前端/接口逻辑更新不需要执行 `pnpm db:push`；包含字段、表或索引变更时先备份数据库再同步。
> 如果 `pnpm db:push` 提示 `There might be data loss` / `RiskyCast`（例如要求把 `bigint` 主键改为 `integer` 或重建主键），**不要直接忽略警告**：先完整备份，确认数据可转换后再处理，或改用手工 SQL 迁移；忽略警告失败通常不会丢失数据，但可能中断升级流程。
> 服务端 CSP 默认放行了 Cloudflare Web Analytics 的脚本与上报域名（`static.cloudflareinsights.com`、`cloudflareinsights.com`）；如不使用 Cloudflare 统计可在 `packages/server/src/index.ts` 的 CSP 中去掉这两项。

更新后访问 `/api/health`，返回 `{"status":"ok"}` 表示服务正常；如需确认新进程已生效，用管理员 token 访问 `/api/health/details` 查看 `startedAt` 是否变化。

4. 数据库备份：建议每天用 `pg_dump` 备份一次并保留最近若干份，例如：
```bash
pg_dump "$DATABASE_URL" -Fc -f backup-$(date +%Y%m%d).dump
```

## 常见问题

- **登录后很快提示重新登录**：检查 `.env` 中的 `JWT_SECRET` 是否被改动；改后旧令牌全部失效，重新登录即可。管理员停用账号或重置密码后，该账号此前签发的令牌也会立即失效（重新启用后旧令牌同样不可用）。
- **成员忘记密码**：管理员在「人员管理」中找到该成员，使用「重置密码」。
- **误建的器材/分类/账号可以删除吗**：系统为保留借还审计，没有提供物理删除，只能用「停用」隐藏；停用后不可再被借用，历史单据仍可追溯。工作台「启用器材」只统计启用中的器材，器材导出包含状态列。
- **升级执行 `pnpm db:push` 提示 `RiskyCast` 或 `type "serial" does not exist`**：历史数据库字段类型可能与 `schema.prisma` 不一致（例如主键/外键实际为 `bigint`，schema 中为 `Int`），Prisma 会尝试重建主键并转换类型。不要直接忽略警告；先备份数据库，再决定手工迁移或跳过本次 `db:push`（若本次代码没有表结构变更，跳过不影响运行）。
- **保存资料提示联系电话格式不正确**：旧版本遗留的不合规电话不会阻止保存其他资料，页面会提示「原联系电话格式已失效，请清空或更正后保存」，清空或改成正确格式即可。
- **提示尝试次数过多**：同一账号 15 分钟内失败 5 次、同 IP 15 分钟内累计失败 300 次、或同 IP 1 小时内成功注册超过 30 次会被暂时限制并返回 429，稍后再试即可。反代部署请正确配置 `.env` 中的 `TRUST_PROXY`，否则限流会把所有用户算成同一个 IP；限流计数保存在单进程内存中，重启清零，多实例部署时各实例独立计数。
- **器材无法启用**：先确认所属分类处于启用状态；停用分类前需要先停用或移走其下的器材与子分类。
- **页面白屏或提示资源已更新**：前端发版后旧页面可能引用不存在的静态资源，刷新页面即可加载最新版本。
- **接口说明**：完整接口和错误码见 `documents/api.md`。
