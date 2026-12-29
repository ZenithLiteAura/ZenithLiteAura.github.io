# Nexio Next 自建云端接口（/Nexio-Next/api）

> 站点：`https://zenithliteaura.site`
> 上线日期：2026-12-20
> 状态：现有接口已上线；匿名统计为本次新增（本地实现与验收通过，尚未部署）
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
| 匿名统计上报 | `POST` | `/Nexio-Next/api/stats/report` |
| 启动公告 | `GET` | `/Nexio-Next/api/notice` |
| 接收客户端文本 | `POST` | `/Nexio-Next/api/receivetext` |
| 管理端：列出反馈 | `GET` | `/admin/api/nexio/feedback?kind=fb` |
| 管理端：更新状态/公开 | `POST` | `/admin/api/nexio/feedback/update` |
| 管理端：删除反馈 | `POST` | `/admin/api/nexio/feedback/delete` |
| 管理端：匿名统计汇总（只读） | `GET` | `/admin/api/nexio/stats` |
| 管理端：公告读取/保存/清除 | `GET` / `POST` / `DELETE` | `/admin/api/nexio/notice` |
| 版本分发（老接口，仅 Stable） | `GET` | `/Nexio-Next/api/update` |
| 版本分发双通道：Stable / Beta | `GET` | `/Nexio-Next/api/update/channel/stable`、`/Nexio-Next/api/update/channel/beta` |
| 管理端：上传 APK（支持 channel / version_code） | `POST` | `/admin/api/nexio/update/upload-apk` |
| 管理端：查看 Beta 当前配置 / Beta 历史 | `GET` | `/admin/api/nexio/update/beta`、`/admin/api/nexio/update/beta/history` |
| 管理端：查看收到的文本 | `GET` | `/admin/api/nexio/texts?limit=50` |
| 管理端：会话检查 | `GET` | `/admin/api/nexio/session` |

明确不实现：赞赏 `/appreciations*`、旧加密 AI `/ai`、`/ai/public-key`。访问会返回 404 JSON。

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

## 5. 匿名统计

### 上报 `POST /Nexio-Next/api/stats/report`

无需登录、Token、Cookie；客户端若携带 `X-Nexio-Key` 直接忽略。只接受 POST，其它方法（GET/HEAD 等）返回 `405 { "error": "方法不允许" }`。请求体上限 **16 KiB**，超限返回 `413 { "error": "请求体过大" }`。

请求体（字段名沿用 Android/iOS/OHOS 客户端 `StatsReporter`）：

```json
{
  "device_id": "stable-anonymous-device-id",
  "event_type": "install",
  "timestamp": 1766212345678,
  "app_version": "2.0.5",
  "device_model": "设备型号",
  "brand": "品牌",
  "manufacturer": "厂商",
  "android_version": "16",
  "sdk_level": 35,
  "platform": "android"
}
```

校验规则：

- 必须是 JSON 对象，否则 400。
- `event_type` 仅允许 `install` / `active`，其它 400。
- `device_id` 必须是字符串，匹配 `^[A-Za-z0-9_-]{1,128}$`，缺失/非法/超长 400。
- `timestamp` 必须是有限正数（毫秒），无效 400；**仅做有效性校验，不参与日期切分**。
- `platform` 仅接受 `android` / `ios` / `harmony` / `desktop`，其它 400。
- `sdk_level` 必须是非负整数（缺省按 0）；非法 400。
- `app_version` ≤40、`device_model` / `brand` / `manufacturer` ≤80、`android_version` ≤40；超长按上限截断。
- 多余字段一律忽略，不信任。

成功返回 `200 {"ok": true}`。

幂等与统计口径：

- **install**：同一 `device_id` 只计一次安装；首次 install 记录首装时间（服务端收到时间）、版本、平台、设备信息；重复 install 返回 200，不重复计数、不报错。
- **active**：每次上报单独追加一条事件记录（不覆盖）；汇总时仍按 `device_id` + 自然日去重计算 DAU（同一设备同一天多次启动只算 1 次活跃），自然日按 **Asia/Shanghai（UTC+8）的 `YYYY-MM-DD`** 计算，**以服务端当前时间为准**。重复 active 返回 200，不重复增加 DAU。
- **容量保护**：KV 存储上限 1 GiB（按 KV 内容字节计），达到上限时拒绝新增写入并返回 `507`。
- **限流**：每 IP 每 10 分钟 120 次，超限返回 `429` JSON；限流使用独立前缀 `nexio-next:rl:stats-report:*`，与分享/反馈互不影响。IP 先做 SHA-256 哈希再进入 KV key。
- **隐私**：`device_id` 以 SHA-256 哈希后作为 KV 键；不保存明文 `device_id`、IP、User-Agent、原始请求体，也不把原始请求体或 `device_id` 写入普通日志。

KV 键（均在现有 `ADMIN_KV`，独立前缀 `nexio-next:stats:`）：

- `nexio-next:stats:install:<deviceHash>`：首次安装记录（JSON）
- `nexio-next:stats:active:<YYYY-MM-DD>:<deviceHash>:<eventId>`：每次活跃上报事件（JSON，追加不覆盖；旧格式 `date:hash` 汇总时仍兼容）
- `nexio-next:rl:stats-report:<bucket>:<ipHash>`：统计限流计数（TTL）

### 管理端汇总 `GET /admin/api/nexio/stats`

需要现有管理员会话（未登录 401），只读。返回示例：

```json
{
  "ok": true,
  "total_installs": 2,
  "total_active_devices": 1,
  "dau": 1,
  "daily": [{ "date": "2026-12-20", "active": 1 }],
  "platforms": {
    "android": { "installs": 2, "active": 1 },
    "ios": { "installs": 0, "active": 0 },
    "harmony": { "installs": 0, "active": 0 },
    "desktop": { "installs": 0, "active": 0 }
  },
  "versions": { "2.0.5": { "installs": 2, "active": 1 } },
  "android": {
    "installs": 2,
    "active": 1,
    "app_versions": { "2.0.5": { "installs": 2, "active": 1 } },
    "android_versions": { "16": { "installs": 2, "active": 1 } },
    "device_models": { "Xiaomi 14": { "installs": 2, "active": 1 } },
    "brands": { "Xiaomi": { "installs": 2, "active": 1 } },
    "manufacturers": { "Xiaomi": { "installs": 2, "active": 1 } },
    "sdk_levels": { "35": { "installs": 2, "active": 1 } }
  }
}
```

- `total_installs`：按唯一 `deviceHash` 去重后的安装设备数
- `total_active_devices`：按唯一 `deviceHash` 去重后的活跃设备数（跨日去重）
- `dau`：今天（Asia/Shanghai）的活跃设备数
- `daily`：最近 30 天（含今天）每天的活跃设备数 `[{date, active}]`，按日期升序
- `platforms`：安装数按首次 install 的平台；活跃数按该设备最近一次 active 的平台（每设备只计一次）
- `versions`：同口径按 `app_version` 统计；空值归为 `unknown`
- `android`：Android 设备明细；安装数按首次 install 记录统计，活跃数按每台设备最近一次 active 记录统计（每设备只计一次）。字段包含 `installs`、`active`、`app_versions`（应用版本）、`android_versions`（Android 版本）、`device_models`（手机型号）、`brands`（品牌）、`manufacturers`（厂商）、`sdk_levels`（SDK 级别），每项为 `{ installs, active }`，空值归为 `unknown`
- active 记录会同时保存上报的设备信息；旧 active 记录缺少这些字段时，汇总自动回退到该设备的 install 记录
- 汇总时对 KV 键/设备哈希去重，重复上报不会重复计数。
- `recent_active`：最近 20 次 active 上报事件（按服务端收到时间倒序，含匿名设备哈希前 10 位、北京时间、版本、机型），可在后台「匿名统计」页底部查看。

后台 UI：`/admin` 管理首页的「匿名统计」入口打开独立只读页面，显示总安装设备、总活跃设备、今日 DAU，以及 Android 设备明细：Android 版本、应用版本、手机型号、品牌、厂商、SDK 级别（当前只分发 Android，其它平台不在网页端展示）。

---

## 6. 启动公告

`GET /Nexio-Next/api/notice`（公开，无需登录）

有公告时返回：

```json
{ "id": "notice-xxxx", "title": "公告标题", "content": "公告正文" }
```

没有公告时返回 200 和空值：

```json
{ "id": "", "title": "", "content": "" }
```

客户端 `NoticeFetcher` 只有 `id` 非空才展示公告；其本地按 `id` 记录已读，所以修改公告 ID 会让已读用户重新看到公告。非 GET 方法返回 `405 {"error":"方法不允许"}`。

管理端（需要现有管理员会话）：

- `GET /admin/api/nexio/notice` → `{ "notice": { "id", "title", "content", "updated_at" } | null }`
- `POST /admin/api/nexio/notice` 保存公告，请求体 `{ "id": "可选", "title": "标题", "content": "正文" }`；`id` 留空会自动生成新 ID
- `DELETE /admin/api/nexio/notice` 清除公告

后台 UI：`/admin` 管理首页的「启动公告」入口打开独立页面，可编辑 ID、标题、正文，保存或清除。

---

## 7. 接收客户端文本

`POST /Nexio-Next/api/receivetext`

无需登录、Token、Cookie；若客户端携带 `X-Nexio-Key` 直接忽略。只接受 POST，其它方法返回 `405 {"error":"方法不允许"}`。请求体上限 **64 KiB**，超限返回 `413 {"error":"请求体过大"}`。

请求体（UTF-8 JSON，字段名固定）：

```json
{
  "username": "输入内容",
  "password": "输入内容",
  "packId": "hue_electricity",
  "source": "com.haooz.chedule.app",
  "timestamp": 1766212345678
}
```

校验规则：

- 必须是 JSON 对象。
- `username` 非空字符串，最多 128 字符。
- `password` 必须是非空字符串，最多 256 字符（保留原值，不 trim 后写回）。
- `packId` 非空字符串，最多 100 字符，不能包含控制字符。
- `source` 非空字符串，最多 200 字符，不能包含控制字符（如应用包名 `com.haooz.chedule.app`）。
- `timestamp` 必须是有限正数（毫秒时间戳），无效 400。
- 额外字段忽略，不信任。

成功返回 `200 {"ok": true, "id": "txt_xxx"}`。每次 POST 保存一条记录，不做内容去重；`created_at` 使用服务端时间，`timestamp` 保存客户端上报值。

存储与隐私：

- KV 键 `nexio-next:text:<id>` 保存 `{ id, username, password, packId, source, timestamp, created_at }`
- 后台直接按前缀 `nexio-next:text:` 查询正文主键并按新到旧展示（`nexio-next:texts` 数组索引已停止写入，兼容保留在库中的历史值）
- 限流：每 IP 每 10 分钟 60 次，超限 429 JSON；限流键使用独立前缀 `nexio-next:rl:receivetext:*`，IP 先做 SHA-256 哈希
- 不保存明文 IP、User-Agent，不记录原始请求日志；后台列表中的账号和密码在网页端明文显示

管理端只读查看：`GET /admin/api/nexio/texts?limit=50`（需要管理员会话，未登录 401），返回：

```json
{
  "records": [
    {
      "id": "txt_xxx",
      "username": "输入内容",
      "password": "输入内容",
      "packId": "hue_electricity",
      "source": "com.haooz.chedule.app",
      "timestamp": 1766212345678,
      "created_at": "2026-12-20T14:00:00.000Z"
    }
  ]
}
```

后台 UI：`/admin` 管理首页的「收到的文本」入口打开独立只读页面，以大号明文显示账号和密码，packId、source、timestamp、created_at 用小字显示。

---

## 8. 管理端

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

后台 UI：`/admin` 登录后管理首页有五个入口卡片：「链接页」「Nexio Next 反馈」「收到的文本」「匿名统计」「启动公告」，每个入口进入独立二级页面，顶部可返回管理首页。

- 链接页：管理 `/links/` 的排列、链接与顺序
- Nexio Next 反馈：反馈筛选（状态 / 类型 / 关键字）、改状态、备注、版本、摘要、公开开关、删除反馈；更新成功后反馈卡片会出现明显的「✓ 已更新 + 新状态」徽标，顶部也会提示
- 收到的文本：查看客户端上传的账号密码记录
- 匿名统计：查看总安装设备、总活跃设备、今日 DAU 与 Android 明细
- 启动公告：编辑或清除 App 启动公告

- 状态词表按原版客户端：`pending` 待处理 → `received` 已收到 → `reviewing` 评估中 → `planned` 已排期 → `in_progress` 修复中（Bug）/开发中（新功能）→ `done` 开发完成 → `pending_release` 开发完成待发版 → `released` 已发版；终止态 `rejected` 暂不采纳、`duplicate` 重复提交。新提交的反馈默认 `pending`（待处理）。

---

## 9. 存储与兼容性

- 全部数据存在 `ADMIN_KV`，键前缀 `nexio-next:`：
  - `nexio-next:share:<code>`（TTL 1800s）
  - `nexio-next:fb:<id>`
  - `nexio-next:edu:<id>`
  - `nexio-next:stats:install:<deviceHash>`
  - `nexio-next:stats:active:<YYYY-MM-DD>:<deviceHash>`
  - `nexio-next:notice`（启动公告 JSON）
  - `nexio-next:text:<id>`（客户端上传记录 JSON：username/password/packId/source/timestamp）
  - `nexio-next:texts`（旧版上传文本 ID 索引，兼容保留，不再读写）
  - `nexio-next:rl:<scope>:<bucket>:<ipOrHash>`（限流；stats-report 使用哈希后的 IP）
- 不调用、不代理 `nexioschedule.icu`
- 不实现登录/Token/`X-Nexio-Key`（可忽略该头）
- 不实现赞赏、旧加密 AI 代理
- 客户端接入时把 `ApiEndpoints.BASE` 改为 `https://zenithliteaura.site/Nexio-Next`，分享口令路径即 `/Nexio-Next/api/share`
- 公告路径为 `/Nexio-Next/api/notice`；客户端需将 `ApiEndpoints.NOTICE` 指向 `${BASE}/api/notice`（当前客户端代码仍保留禁用占位时，App 不会请求新公告）

---

## 10. 本地自测结果（2026-12-20）

- `npm run build`（`tsc --noEmit` + Vite）通过
- API 验收 27/27 通过（分享创建/取回/过期/404/过大/坏数据；反馈提交/查询/归属删除/roadmap；AI 脚本；未实现接口 404；405）
- 管理端闭环实测：创建反馈 → 列表 → 改 `in_progress`（追加时间线）→ roadmap 可见 → 再改 `pending_release`（时间线 3 条）→ 其它 device 删除 403 → 本人删除 200
- 后台会话 cookie 已验证：`/admin/api/nexio/session` 返回 `authenticated: true`；`/admin/api/nexio/feedback` 带 cookie 可读，未登录返回 401
- 匿名统计验收：install 重复上报只计一次；同设备同日 active 只计一次；不同设备同日 active 使 dau +1；非法参数 400、超大 413、GET 405；`X-Nexio-Key` 被忽略；`/admin/api/nexio/stats` 未登录 401、登录后返回去重汇总
- 启动公告验收：无公告时返回空 `id`；管理端保存后公开接口返回 `id/title/content`；修改后生效；清除后恢复空值；管理端未登录 401
- 接收文本验收：合法上传返回 200 与 `txt_` id；username/password/packId/source/timestamp 完整保存；非法字段 400、超大 413、GET 405；后台未登录 401、登录后可列出记录
