# Nexio Next 自建云端接口（/Nexio-Next/api）

> 站点：`https://zenithliteaura.site`
> 上线日期：2026-12-20
> 状态：已上线（Cloudflare Worker 路由，复用站点的 `ADMIN_KV`）
> 关联源码：`worker/index.ts`、`src/nexionext/nexio-api.ts`、`src/admin/nexio-panel.ts`

公开页：`https://zenithliteaura.site/projects/nexionext/`
管理端：`https://zenithliteaura.site/admin/`（登录后的「Nexio Next 反馈」区块）

---

## 1. 范围

已实现：

| 功能 | 方法 | 路径 |
|---|---|---|
| 课表分享口令（P0） | `POST` / `GET` | `/Nexio-Next/api/share` |
| 提交反馈 | `POST` | `/Nexio-Next/api/feedback` |
| 我的反馈 | `GET` | `/Nexio-Next/api/feedback/mine` |
| 删除自己的反馈 | `POST` | `/Nexio-Next/api/feedback/delete` |
| 公开开发进度 | `GET` | `/Nexio-Next/api/feedback/roadmap` |
| AI 教务脚本上传（P2） | `POST` | `/Nexio-Next/api/ai/edu-scripts` |
| 管理端：列出反馈 | `GET` | `/admin/api/nexio/feedback?kind=fb` |
| 管理端：更新状态/公开 | `POST` | `/admin/api/nexio/feedback/update` |
| 管理端：删除反馈 | `POST` | `/admin/api/nexio/feedback/delete` |
| 管理端：会话检查 | `GET` | `/admin/api/nexio/session` |

明确不实现：匿名统计 `/stats/report`、启动公告 `/notice`、赞赏 `/appreciations*`、旧加密 AI `/ai`、`/ai/public-key`。访问会返回 404 JSON。

---

## 2. 课表分享口令

### 创建 `POST /Nexio-Next/api/share`

请求体：

```json
{
  "schedule_name": "我的课表",
  "schedule_data": {
    "schedule_name": "我的课表",
    "settings": { "class_start_time": "08:00", "total_weeks": 20 },
    "times": { "morning": {"1": "08:00"}, "afternoon": {}, "evening": {}, "section_names": [] },
    "courses": [
      {
        "name": "高等数学", "classroom": "101", "teacher": "张老师",
        "dayOfWeek": 1, "startSection": 1, "endSection": 2,
        "isCustomTime": false, "startTime": "", "endTime": "",
        "colorRes": 0, "startWeek": 1, "endWeek": 16, "weekType": 0,
        "selectedWeeks": [], "note": "备注最多 50 字"
      }
    ],
    "routines": [],
    "holiday": {}
  }
}
```

- `schedule_data` 必须是 JSON 对象；不执行、不改结构、不丢字段
- `courses[*].note` 和 `weekNotes` 的备注自动截断到 50 个 UTF-16 单元（不切代理对）
- 成功 `201`：

```json
{ "code": "NcfDQnlU9tq6", "schedule_name": "我的课表", "expires_in": 1800 }
```

- `code`：12 位 URL-safe 随机串（CSPRNG，约 72 bit）
- 有效期：1800 秒（Cloudflare KV 的 `expirationTtl` 自动清理）
- 请求体上限：1 MiB，超限 `413 { "error": "请求体过大" }`
- 创建限流：每 IP 每 10 分钟 20 次

### 取回 `GET /Nexio-Next/api/share?code=<code>`

成功 `200`：

```json
{ "ok": true, "code": "NcfDQnlU9tq6", "schedule_name": "我的课表", "schedule_data": { } }
```

不存在/过期 `404`：

```json
{ "error": "口令不存在或已过期" }
```

查询限流：每 IP 每 10 分钟 120 次。

---

## 3. 反馈与开发进度

状态词表（原版 Nexio 客户端）：`pending` 待处理 → `received` 已收到 → `reviewing` 评估中 → `planned` 已排期 → `in_progress` 修复中/开发中 → `done` 开发完成 → `pending_release` 开发完成待发版 → `released` 已发版；终止态 `rejected` 暂不采纳、`duplicate` 重复提交。

### 提交 `POST /Nexio-Next/api/feedback`

```json
{
  "device_id": "8-64 位 A-Za-z0-9_-",
  "type": "bug",
  "title": "标题最多 80 字",
  "content": "正文 5–2000 字",
  "email": "可选，最多 120 字",
  "app_version": "2.0.3-1212",
  "platform": "android",
  "os_version": "16",
  "device_model": "设备型号",
  "locale": "zh-CN"
}
```

- `type` 仅 `bug` / `feature`
- 成功 `201 { "id": "fb_xxx" }`
- 初始状态 `pending`（待处理），写入一条 timeline（原版 Nexio 状态词表）
- 每 IP 每 10 分钟最多 12 次

### 我的反馈 `GET /Nexio-Next/api/feedback/mine?device_id=...&email=...&limit=100`

- 按 `device_id` 主查；`email` 非空时合并同邮箱历史（重装后可找回），大小写不敏感
- 返回 `{ "records": [...] }`，不包含 `device_id`、`email`
- 字段：`id, type, title, summary, content, status, status_label, status_note, version, created_at, updated_at, timeline[]`
- 按 `created_at` 新到旧

### 删除 `POST /Nexio-Next/api/feedback/delete`

```json
{ "device_id": "同一设备 ID", "id": "fb_xxx" }
```

- 必须匹配 `device_id` 归属；不匹配 `403 { "error": "无权删除这条反馈" }`
- 成功 `{ "ok": true }`

### 开发进度 `GET /Nexio-Next/api/feedback/roadmap?limit=10&offset=0&type=bug`

- `type` 可选 `bug` / `feature`
- 只返回管理端勾选了「公开到开发进度」的反馈
- 返回 `{ "records": [...], "has_more": bool }`
- 字段：`id, type, title, summary, status, status_label, status_note, version, updated_at`

---

## 4. AI 教务脚本上传

`POST /Nexio-Next/api/ai/edu-scripts`

```json
{
  "school": "学校名（最多 64 字）",
  "page_url": "页面 URL",
  "note": "备注",
  "script": "脚本正文（非空）",
  "ok": true,
  "course_count": 36,
  "device_id": "匿名设备 ID",
  "session_id": "会话 ID",
  "app_version": "2.0.3-1212",
  "platform": "android"
}
```

成功 `201 { "id": "edu_xxx" }`。仅接收上传，不执行脚本。

---

## 5. 管理端

复用 `/admin` 的登录会话（HttpOnly cookie，Path=/admin）。

- `GET /admin/api/nexio/feedback?kind=fb` → `{ "records": [...] }`
- `POST /admin/api/nexio/feedback/update`：

```json
{
  "id": "fb_xxx",
  "status": "in_progress",
  "summary": "公开摘要",
  "version": "1.1.0",
  "status_note": "已定位，将在下版本修复",
  "roadmap": true
}
```

  - `status` 允许（原版 Nexio 10 态）：`pending`（待处理）、`received`（已收到）、`reviewing`（评估中）、`planned`（已排期）、`in_progress`（修复中/开发中，按 type 区分）、`done`（开发完成）、`pending_release`（开发完成待发版）、`released`（已发版）、`rejected`（暂不采纳）、`duplicate`（重复提交）
- 兼容旧记录：自建云端首版六态在读取/后台列表时自动归一化：`open→received`、`fixed→done`、`closed→rejected`；`reviewing`、`in_progress`、`released` 保持不变。状态标签 `status_label` 由服务端按原版文案重新计算（`in_progress` 按 type 返回修复中或开发中）。
  - 状态变化时追加一条 timeline；勾选 `roadmap` 才会出现在公开开发进度
- `POST /admin/api/nexio/feedback/delete` → `{ "id": "fb_xxx" }`

后台 UI：`/admin` 登录后先看到两个二级入口：「链接页」和「Nexio Next 反馈」。

- 链接页：管理 `/links/` 的排列、链接与顺序
- Nexio Next 反馈：筛选（状态 / 类型 / 关键字）、改状态、备注、版本、摘要、公开开关、删除反馈；更新成功后反馈卡片会出现明显的「✓ 已更新 + 新状态」徽标，顶部也会提示

- 状态词表按原版客户端：`pending` 待处理 → `received` 已收到 → `reviewing` 评估中 → `planned` 已排期 → `in_progress` 修复中（Bug）/开发中（新功能）→ `done` 开发完成 → `pending_release` 开发完成待发版 → `released` 已发版；终止态 `rejected` 暂不采纳、`duplicate` 重复提交。新提交的反馈默认 `pending`（待处理）。

---

## 6. 存储与兼容性

- 全部数据存在 `ADMIN_KV`，键前缀 `nexio-next:`：
  - `nexio-next:share:<code>`（TTL 1800s）
  - `nexio-next:fb:<id>`
  - `nexio-next:edu:<id>`
  - `nexio-next:rl:<scope>:<bucket>:<ip>`（限流）
- 不调用、不代理 `nexioschedule.icu`
- 不实现登录/Token/`X-Nexio-Key`（可忽略该头）
- 不实现统计、公告、赞赏、AI 模型代理
- 客户端接入时把 `ApiEndpoints.BASE` 改为 `https://zenithliteaura.site/Nexio-Next`，分享口令路径即 `/Nexio-Next/api/share`

---

## 7. 本地自测结果（2026-12-20）

- `npm run build`（`tsc --noEmit` + Vite）通过
- API 验收 27/27 通过（分享创建/取回/过期/404/过大/坏数据；反馈提交/查询/归属删除/roadmap；AI 脚本；未实现接口 404；405）
- 管理端闭环实测：创建反馈 → 列表 → 改 `in_progress`（追加时间线）→ roadmap 可见 → 再改 `pending_release`（时间线 3 条）→ 其它 device 删除 403 → 本人删除 200
- 后台会话 cookie 已验证：`/admin/api/nexio/session` 返回 `authenticated: true`；`/admin/api/nexio/feedback` 带 cookie 可读，未登录返回 401
