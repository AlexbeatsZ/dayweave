# 时织 / Dayweave Server

独立版本 `0.2.20`，配套客户端 `0.5.26` 和 OpenAPI `2.14.0`。需要 **Node 24（24.14.1 或更高的 24.x）或 Node 26**，CI 在 Windows/Ubuntu 的 Node 24.14.1 与 26 上验证。包已含 JavaScript 依赖，不需要 npm install、编译、Electron、React、Rust 或本机采集程序。Node 运行时由运行机器提供。

状态 JSON 仍为 v2，业务同步升至协议 4。每个待办日期可引用同日多个时段，完成事件可记录时段归属。任务系列支持五字段 Cron 或 RRULE，同一系列最多启用一种，实例由中心生成。独立离线修改可合并，任务实例、系列模板和启用模式的同字段竞争以中心最后收到并接受的写入为准。本机陈旧 delta 的同字段冲突会拒绝整笔写入，REST 仍按 `If-Match` 检查修订。

先冻结旧客户端和自动化写入，保存中心及各端原 profile 与同步基线，再升级中心和全部配对客户端。验证协议 4、配对和原任务/记录关联后恢复自动化。现有配对凭据及 `/pair`、`/usage` 沿用原协议。详见 [任务系统设计](../docs/design/task-system.md)。

0.2.19 支持目标独立介绍、experience 纯文本类型、归档状态查询及主题配色偏好（colorSource/themeColor），OpenAPI 2.12.0。新字段由共享 schema、StateService、delta 与同步文档持有；系统色板由客户端本机解析。升级中心后更新所有配对客户端再使用新类型/偏好，状态版本2、协议3不变。

0.2.17 同步冲突一律保留中心版本：合并不再生成冲突候选，回执不再带 `conflicts`，管理状态不再含冲突列表，OpenAPI 2.8.0 删除 `/sync/resolve`；配对邀请地址 Tailscale 优先。业务 JSON 版本 2、同步协议 3 不变，旧客户端照常同步。

0.2.16 新增小米手表快应用的 `/watch` 加密交换(与 `/usage` 同一入口和配对密钥，命令台账存于 profile 的 `watch.json`)。须先于客户端 0.5.19(Android WatchBridge)升级；业务 JSON 版本 2、同步协议 3、OpenAPI 不变，旧客户端照常同步。

0.2.10 移除日历账号连接（OAuth/CalDAV）与外部日历导入，`calendar-accounts.json` 不再读取（原文件保留在 profile）。ICS 改为 `settings.calendarFeeds` 多条订阅，按类型筛选，每条日程带开始前 30/15 分钟提醒；旧单条 `calendarFeed` 自动迁移并保留密钥。中心须先于客户端 0.5.12 升级，OpenAPI 2.5.0。业务 JSON 版本 2、同步协议 3 不变。

0.2.9 增加本机认证自动记录 API，OpenAPI 2.4.0 提供 usage/query、status、settings、applications、import 和 sync，复用原 DesktopUsage 与 UsageStore。AI 可通过 HTTP/CLI 查询和管理自动记录。时间记录通过现有 timelog/records 原生接口写入，活动选择使用 timelog/activities 的当前可用目录，删除或归档的活动退出可选范围。

0.2.8 增加 Google/Microsoft 系统浏览器授权、持续授权续期与 iCloud 私人日历连接，支持首次应用注册引导和账号日历选择。账号凭据单独保存在中心 profile 的 `calendar-accounts.json`，客户端通过原加密配对通道操作。使用新入口需配套客户端 0.5.11，并更新公网网关的精确 `/calendar-accounts` 与 `/calendar-oauth/callback` 路由。业务 JSON 版本保持 2，同步协议沿用 3。实际 OAuth 应用注册与真实账号授权待首次配置后验证。

0.2.6 配套客户端 0.5.9，增加独立日程、统一重复规则、ICS 发布与导入，并升级业务同步协议为 3。

0.2.5 移除旧活动预设并保留历史引用，客户端 0.5.8 与之配套。新建任务计时使用实际活动。

0.2.4 支持行为规则目标和按业务日保存的行为回顾。启用前先升级中心，再升级全部配对客户端到 0.5.7。状态与同步协议仍为 2。

0.2.3 将主动时间防重叠校验纳入同一个写入队列，覆盖 AI 整份导入与客户端同步。健康接口新增 `capabilities.timeOverlapProtection=true`；API 重叠返回 HTTP 409/`TIME_OVERLAP`，同步保留冲突候选。状态和协议 2 不变。

0.2.2补齐任务与计时关联的 OpenAPI2.1.0 契约：历史记录 POST/PATCH 可建立/改绑/解除 taskId，省略字段保留原计时片段及元数据；显式关联在原写入事务校验任务，已完成可关联、不存在404/已删除409。运行或暂停计时沿用 timerId+If-Match，拒绝已结束/到期计时。任务创建可传预存 UUID-整数 ID，同ID409，再用原 /complete 完成，无需虚构子任务。`GET /health` 的 `data.capabilities.taskRecordLinks=true` 是 AI Decision 对旧中心的能力门槛；创建/完成仍不支持原生历史完成时间，实际发生日用 dates+notes 记录。完整契约见仓库 docs/design/api.md 和公开 OpenAPI。状态/同步协议仍为2，可保留现有0.5.4客户端，不要求本轮升级五端GUI。

0.1.6采用0.4.15结构：新增同步的目标脚本库 `timelog.scripts` 与判定结果 `timelog.goalResults`，以及目标判定方式 `kind: 'script'`；脚本只由同步中心（或未配对的桌面/服务器）在 QuickJS 沙箱中运行，结果随同步分发（见 docs/goal-scripts.md）。必须先于或与全部客户端同批升级。0.1.5修复中心拒绝含日计划时段（`planGroups`）基础文档的上传：带本地修改的设备在中心出现时段后一直收到 HTTP 500。结构与0.1.4相同。0.1.4采用0.4.13结构：计时目标改为计入规则 `rules`（旧 `activityId` 读取时迁移，API 仍接受其作单活动简写）、可选阶段 `stages`，活动与目标可选拖动顺序 `order`；任务的四象限 `quadrant` 已移除，读取时丢弃。沿用0.1.3的日界线、计划时段（`planGroups`）、目标分组与三种判定。与客户端同批升级，旧严格客户端在新字段被使用后不能读取。

0.2.1采用任务 schema/业务同步协议2：多业务日期及逐日时段、独立任务难度、父子完成历史和中心 Cron 生成。v1任务及全部计时引用确定性迁移，首次保存原始数据/同步基线 checkpoint；旧业务协议返回409，配对与usage协议保留。必须在冻结旧端写入后先升级中心，再升级全部客户端及AI Decision身份关联，不能混写。回退需使用同一升级前业务/基线组合；详见 `docs/design/task-system.md`。

## 配置与启动

解压后把 `Dayweave-Server` 中的程序放到稳定的专用目录，例如：

```text
C:\Users\Meta\AppData\Local\Programs\DayweaveServer\
```

在程序目录外创建私有配置 `C:\Users\Meta\AppData\Local\DayweaveServices\server\server.json`，从 `server.example.json` 复制并核对：

```json
{
  "profile": "C:\\Users\\Meta\\AppData\\Roaming\\Dayweave",
  "createProfile": false,
  "apiPort": 49731,
  "discovery": false,
  "hub": "preserve"
}
```

`profile` 相对路径相对于配置文件目录解析，不依赖当前工作目录；生产建议使用绝对路径。`createProfile:false` 要求原目录已有 `sync.json`、`api.json` 和主数据或有效备份，避免因账户或 APPDATA 变化创建空身份。仅首次独立初始化/测试时显式设 `true`。`hub:preserve` 沿用 `sync.json` 的中心角色、端口、身份、配对和序号；首次新中心可设 `hub:enable`，可选 `initialHubPort` 默认 49732，仅用于尚无中心配置的 profile。已有中心端口不被覆盖。

先正常退出原桌面程序，再在原 Meta 用户身份运行：

```powershell
& 'C:\Users\Meta\scoop\apps\nodejs\current\node.exe' 'C:\Users\Meta\AppData\Local\Programs\DayweaveServer\server.mjs' --config 'C:\Users\Meta\AppData\Local\DayweaveServices\server\server.json'
```

使用机器上实际的 Node 绝对路径；该示例不安装或更改 Node。也可运行包内 `start.ps1 -Config <绝对配置路径> -Node <node.exe绝对路径>`。没有窗口、托盘或标准输入依赖。正常启动只输出不含令牌的 ready JSON；stderr 记录失败原因。API 固定 loopback，默认 49731；server 模式端口冲突直接失败。中心保留 49732、`/pair`、`/sync`、`/usage`，原公网 `/dayweave` 网关无需变动。

本机采集在 server 模式下强制关闭，无论原 `settings.enabled` 是什么；原设置原样保存在 SQLite，回到桌面仍可使用。不会生成 collector 配置或启动采集器，不会因缺少 native-bin 反复报错。已有 collector 缓存及配置过的外部 Work Review SQLite、ActivityWatch 目录继续导入，外部来源只读；一个旧来源失败仍会尝试其他来源和远端 usage 交换，健康接口报告失败。不会自动建立新的旧来源。远端自动记录接收、分发及游标不受本机采集开关影响。

## 本机维护与停机

从任意工作目录执行，命令会动态读取原 profile/api.json，不在参数或输出中展示令牌：

```powershell
node .\admin.mjs --config 'C:\Users\Meta\AppData\Local\DayweaveServices\server\server.json' status
node .\admin.mjs --config 'C:\Users\Meta\AppData\Local\DayweaveServices\server\server.json' usage
node .\admin.mjs --config 'C:\Users\Meta\AppData\Local\DayweaveServices\server\server.json' invite
node .\admin.mjs --config 'C:\Users\Meta\AppData\Local\DayweaveServices\server\server.json' sync
node .\admin.mjs --config 'C:\Users\Meta\AppData\Local\DayweaveServices\server\server.json' revoke '<准确的设备ID>'
node .\admin.mjs --config 'C:\Users\Meta\AppData\Local\DayweaveServices\server\server.json' stop
```

邀请包含短期配对密钥，仅在明确调用 invite 时输出，应私下传给需配对的设备。revoke 删除该设备的认证授权，保留它已同步的历史数据。

`stop` 先发送受认证停机请求，再等待 owner.lock 释放；进程排空本机 API、中心请求、同步队列和导入任务，关闭 SQLite，flush 文件保存后释放 profile，正常退出码为 0。SIGINT/SIGTERM 走相同关闭路径；Windows 非交互运行请使用 admin stop，不能用强制终止代替正常停机。停机超时/非零退出必须查看日志，不能仅凭 HTTP accepted 判断已经安全退出。

原 `api.mjs --profile <profile> GET /context` 及所有任务/计时 API 继续可用。AI Decision 仍动态读取同一个 `%APPDATA%\Dayweave\api.json`，无需静态复制令牌。

额外端点均沿用 loopback、Host、Origin、Bearer 校验：

| 方法与路径（相对于 /api/v1） | 内容                                                                                         |
| ---------------------------- | -------------------------------------------------------------------------------------------- |
| GET /health                  | 真实 server version、appVersion、sourceCommit、mode、存储状态及 capabilities.taskRecordLinks |
| GET /server/status           | PID、正常运行秒数、profile、恢复标记、业务计数、同步及 usage 健康                            |
| GET /usage/status            | 来源路径、是否存在、最近扫描错误、设备和待交付数                                             |
| POST /server/shutdown        | 有序停机，只在正式 server 模式提供                                                           |
| POST /sync/invite            | 现有短期邀请                                                                                 |
| DELETE /sync/peers/{id}      | 撤销指定设备                                                                                 |

不提供 Web 管理界面，不把 AI API 经过公网网关暴露。

## 健康探测与 Windows 任务优先级

就绪探测使用认证 `GET /api/v1/health`，一次只保留一个请求；完成或超时后再按退避间隔重试。就绪后仅取一次 `/server/status` 做详细检查。`admin status`、`/server/status` 和 `/usage/status` 需要统计全部 usage 历史，不用于两秒一次的存活探测；0.1.1 已改为异步分页及合并并发读取，仍应避免无意义的高频重查询。

2026-10-31 的隔离对照中，同一 ROG 原 profile 副本经普通 SSH 进程运行时，详细 status 约1533ms；经 S4U/原 Priority7 任务运行时约17031ms。部署对话随后以该应用任务 Priority6 完成0.1.0接管和有序重启，但后续仅用轻量 health 跨周期采样仍观察到最大16777ms延迟，不能把优先级调整视为最终性能修复。0.1.1 保留任务策略，针对长同步来源扫描和状态聚合做有界分页；生产效果须在原 profile 副本及升级后单独验证。

微软 [Priority (settingsType) 官方映射](https://learn.microsoft.com/en-us/windows/win32/taskschd/taskschedulerschema-priority-settingstype-element)：

| 任务 Priority | 进程优先级  | I/O 优先级       | 内存优先级 |
| ------------- | ----------- | ---------------- | ---------- |
| 6             | Normal      | IoPriorityNormal | Medium     |
| 7（默认）     | BelowNormal | IoPriorityLow    | Low        |

S4U/Session0 并不自动表示这些资源优先级相同。部署时记录任务 XML 的 Priority 和实际进程优先级；需要正常交互响应的服务器可先在临时任务中验证 Priority6，再由部署方受控调整生产任务。不通过启动脚本改全局优先级，也不更改业务同步轮询规则。

0.1.1 的 Work Review/collector 扫描每页200行，逐页按稳定事件ID核对并由原 UsageStore 事务写入，页间让出事件循环。rowid仅为本轮内的游标，不持久化；每轮从实际首行开始，支持显式负数及64位rowid，旧时间戳晚到和轮间VACUUM仍可重新去重。WITHOUT ROWID来源明确报告source error并继续其他来源和远端交换，不静默当空表。collector只确认本应用缓存里已提交的事件；外部来源不修改。

服务器 API 先就绪，再启动后台扫描。服务器详细状态使用独立只读WAL快照，每页256条、页间让出；并发状态请求共用一个进行中读取，不保存第二份业务状态。关闭时停止新扫描、取消剩余页、排空已受理API和同步，再等待只读连接释放并关闭主SQLite；已经提交的页保留，未完成AW文件不推进文件签名。

## 受控更新与 ROG 切换

本包不自动注册/修改计划任务、不停止生产程序、不改防火墙或系统环境。ROG 的生产切换由运维对话执行。

1. 先在独立临时 profile 验证新包。记录原 DayweaveHub 任务 XML、实际 Node 路径、API/中心健康、配对设备和业务计数。
2. 冻结旧客户端和自动化写入并保留各端原 profile 与同步基线。中心用 `admin stop` 正常退出并确认进程停止。保持旧任务暂时停止，确认中心 profile 没有活动写入者。
3. 用候选包内的离线脚本备份并切换程序目录。本次协议升级使用 `--migration schema`，脚本获取 profile 锁并复制业务数据、同步基线、私有配置及存在的 WAL/SHM，排除备份库、缓存及日志。新程序先复制到相邻暂存目录，再切换为 current，恢复目录保存旧程序和升级前数据。

```powershell
node 'C:\staging\Dayweave-Server\stage-update.mjs' `
  --package 'C:\staging\Dayweave-Server' `
  --current 'C:\Users\Meta\AppData\Local\Programs\DayweaveServer' `
  --config 'C:\Users\Meta\AppData\Local\DayweaveServices\server\server.json' `
  --migration schema `
  --recovery 'C:\Users\Meta\AppData\Local\Temp\.agents\dayweave-server-update-20261031-unique'
```

恢复目录必须尚不存在，其父目录必须存在。各目标互相独立，配置保存在 current 外。脚本只准备程序并输出 `activated:false`，不启动新进程、恢复数据或管理任务。完整备份包含敏感数据和配对密钥，保留原用户访问权限。

4. 沿用 Meta 用户、显式 profile，把原 DayweaveHub 任务动作改成 Node + server.mjs + `--config`。可使用“未登录也运行”的任务方式；需由运维在该真实身份下验证目录权限和网络可达性，不能改成 SYSTEM 并依赖其 APPDATA。工作目录无需参与路径解析。启用任务失败重试（例如一分钟、三次），不要反复并行创建 writer；开机/未登录的真实验收单独记录。
5. 检查 `/health` 的 `mode=server`、`version=0.2.20`、`appVersion=0.5.26`、`capabilities.syncProtocol=4` 和 `capabilities.timeOverlapProtection=true`，核对原中心身份、配对授权、序号及业务记录。确认中心就绪后升级所有客户端到 `0.5.26`，验证实际同步及 AI Decision 接口后恢复自动化写入。
6. 协议升级需要回退时，先有序停止中心和新版客户端的写入，保留新数据以供离线恢复，再协调恢复原程序及各端同一升级前检查点。业务状态和同步基线必须成套恢复。

`owner.lock` 与桌面共用，Windows 另用由规范化 profile 路径派生的内核命名管道串行化恢复，防止同时启动时竞争移除旧锁。崩溃退出后通过死亡 PID 恢复；无法确定锁所有者时失败并要求检查，不删除活动锁。SQLite 沿用 WAL 恢复，坏 data.json 只从通过校验的 data.backup.json 恢复并保留损坏原件，没有有效数据则拒绝启动。

## ROG 已记录的接管结果

以下为父部署对话提供的生产证据，本实现对话未操作 ROG。server0.1.0 已以 Meta/S4U、Session0、Priority6 接管原 profile。父对话记录03:06:57Z切换成功，03:09:17Z通过admin stop正常退出旧PID33268（退出码0），再由任务启动新PID47556。

- 1198任务、1048手动记录、5个已配对设备、0冲突；原deviceId、API令牌、各设备密钥及序号保留。
- usage224002、pending0；localCapture=false，原settings.enabled=true保留；collector-cache和已配置work-review来源均存在且无错误。
- Dayweave.exe及该应用本机collector进程均为0。上述是0.1.0接管时的快照，不能替代0.1.1副本/生产性能验收。

首次Priority7候选曾在两秒一次重型status探测下出现health/停机超时；部署方精确停止该候选任务，保留当时全部data/sync/usage.db及WAL快照后恢复原任务，没有用旧数据覆盖当前profile。完成原profile副本的普通SSH与S4U对照及正常停机后，才以Priority6和轻量探测重试生产。该诊断过程不作为常规强制停止流程；正常停机仍使用admin stop并确认退出。

父对话随后报告真实AI adapter的snapshot/query、已配对设备的Tailscale/公网usage加解密均通过，业务序号自然推进；但0.1.0跨周期health仍有16.777秒峰值，性能最终验收暂缓。S4U/Session0任务已经运行不等于已发生整机重启且无人登录。0.1.1由父对话先在原profile副本验收，再有序升级。

## 构建与发行

仓库中 `npm run bundle:server` 只 bundle 服务端；`npm run dist:server` 同时生成 `release/Dayweave-Server-0.2.20.zip`。包里只有运行文件、示例配置与许可，不含 Node 运行时、profile 或源码依赖目录。`npm run test:server` 在隔离临时 profile 中验证，包含约200MiB合成历史及跨导入周期采样，需先 bundle。

独立 tag `server-v0.2.20`，Release 指定 `--latest=false`，使用 JSON 版本 2 与业务同步协议 4，配套客户端 `0.5.26`。服务端版本由 `server/package.json` 管理。领域结构变化按兼容性要求协调客户端交付。

## Storage lifecycle (Server 0.2.18)

`node admin.mjs --config CONFIG storage` reports formal, history, recovery and upgrade bytes/health. `backup` and `cleanup` default to dry-run; append `--apply` to execute. `backup-list` lists snapshots; `restore ID --destination NEW_DIR` verifies and restores only to a new directory. HTTP: GET `/api/v1/server/storage`; POST same path with `{action:"backup"|"cleanup",dryRun:true|false}` behind existing loopback/auth guards. Existing API token, identity, paired keys and formal data are preserved.

Top-level backup/history/garbageCollection use the common policy in docs/design/server-data-lifecycle.md. Dayweave has no revision manifest archive to GC. Recovery captures data/sync together in their original queues and usage.db via SQLite Online Backup API, including committed WAL, then verifies independent compressed objects. Never include the old backup repository inside a snapshot.

`stage-update.mjs --package PACKAGE --current PROGRAM --config CONFIG` defaults to program/config-only recovery under `<profile>-upgrades/upgrade-*`. `--migration schema|format|full` explicitly enables stopped-profile data copying and excludes nested backups/cache/logs. Explicit `--recovery` remains an operator-selected manual location; use the default managed directory for automatic expiry. After startup, data and API checks run `admin.mjs --config CONFIG upgrade-verified DIRECTORY`; `upgrade-prune [--apply]` previews/applies 1 copy/7 days. Ordinary code rollback restores old program/config and keeps subsequent data writes.
