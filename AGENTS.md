# Goal

Ship 时织 / Dayweave: unified tasks, time records/goals, timezone-aware arrangements, Xiaomi/Android widgets and AI API for Windows, Android and macOS.

全部功能均须开放 AI 接口，覆盖客户端业务与服务器管理，并支持无头执行。修改功能时同步维护共享领域、API、OpenAPI、CLI 和无头验收。项目入口、设计文档和日志随代码提交推送。

# Current State

- 2026-12-12 手动记录和目标卡片共用避开底栏的互斥菜单，键盘与 Android 返回可关闭并恢复触发焦点。记录删除、补空档和计时预设在弹窗内反馈写入失败，磁盘异常由原保存队列重试。暂停与继续共用圆环内固定位置，计时和设置操作采用共享 Material 触区与文字角色，接口复制反馈留在设置内。仍待预览审阅。

- 2026-12-12 安排页顶部使用「待办 / 日程」连接式单选组，与系列修改范围共用 ConnectedChoice，月视图与周视图按模式分别保留。未改业务或版本，仍待用户预览授权。

- 2026-12-11 默认启用共享 Material 文字角色。待办与日程表单、日期导航按用途复用文字、图标、填充主按钮和连接式按钮组。计时活动库的组内新增与活动网格对齐。组件选择及对应 Google 来源见 `docs/design/material-expressive.md`。

- 2026-12-11 候选源码客户端 0.5.26/code48、Server 0.2.20、OpenAPI 2.14.0、状态 JSON 2/业务协议 4。待办默认保存本次，确认后将实际改变的系列属性应用到同前缀实例和已有模板。日历规则（RRULE）与五字段 Cron 都可离线配置和停用，同一系列最多启用一种。中心按最后收到并接受的写入合并同字段修改，本机陈旧 delta 整笔拒绝。只有中心生成实例，每个系列同一原始业务日最多自动生成一条，改期或删除的实例继续占用原日。待办和日程共用折叠重复设置、系列确认和固定保存栏。详见 `docs/log/2026-12.md`。

- 2026-12-11 完成 0.5.26 候选源码缺陷修复。Modal 统一处理嵌套返回，时段的当前勾选与只读历史分开呈现，未完成序号按任务去重，删除和撤销等待落盘。旧档案保留原时段，`commitState` 按状态的时区和日界线拒绝新增、改入或恢复无效范围。目标脚本读取有效子任务和当前课程实例，按可读输入变化重算历史，写回前复核输入快照，`ctx.util` 使用同一快照的时间设置。固定 ScriptJudge 回归的时钟并补跨日测试。290 项 Node、24 项隔离浏览器、类型与改动文件格式检查通过，详见 `docs/log/2026-12.md`。

- 2026-12-09 候选源码客户端0.5.26/code48、Server0.2.20、OpenAPI2.13.0/业务协议4：同日多时段、from/until范围与预设、带时段归属的完成事实和历史投影；活动/FAB/任务计时图标收敛，自动记录以稳定deviceId着色且Material不覆盖边条。278项Node、类型/格式和相关58项浏览器分批通过，真实隔离HTTP/CLI、delta/同步/DST和脚本投影已覆盖。预览Mac `.local/preview/task-slots/`；尚未打包/发布/安装，生产仍为下述0.5.25/0.2.19。

- 2026-12-02 用户确定采用 Pixel / Material 3 Expressive，设计分支与本地主分支已整合到 `main`。主导航为待办/记录/目标/安排/统计，手机五等宽底栏、桌面常驻侧栏；记录只有时间线/计时，目标分为进行/完成。原生 Pixel Material You 课程小组件保留，同一响应式树跨断点不丢状态。
- 目标标题 `name` 与多行介绍 `description` 分开，介绍最多 10000 字符。新增 `kind: experience`，没有周期、进度或判定；不进入上期统计、热力图与脚本数据。归档使用既有 `archived`，进入完成并可恢复，编辑不会自动恢复；当期达标不自动归档。完成页无新增、计数或勾选。目标页底部说明已移除。
- 任务只按手动 `order` 排列；优先级编辑/周视图标签/排序及日期、难度排序已移除。旧 priority 仅兼容读取/同步，POST/PATCH 不接受。完成状态与置顶分组保留。
- 生产 OpenAPI 为 2.12.0，状态 JSON 版本 2、业务同步协议 3。经验类型要求中心与所有客户端配套升级；已按用户授权先中心后客户端完成升级，没有改写生产业务内容。
- 0.5.22 业务整合验收：274 项 Node、完整类型/格式、28 项相关浏览器和 4 项主题/活动补充流程通过；Android 编译/lint/28 项 JVM、Mac 与 Windows 各8项中心集成、CLI、桌面/API/托盘、Windows portable 通过。32 张隔离预览含默认/自定义浅深色。
- 2026-12-05 客户端 0.5.25/code47 已发布并原位安装 Mac、OMEN、ROG 桌面、Redmi K70、小米平板 6 Pro；Server 0.2.19/PID32140 不变。Mac（固定证书）和 OMEN 已恢复托盘并 connected/synced，ROG 桌面保持关闭；两台 Android 沿用原签名，UID/首次安装时间/组件绑定保持。Release v0.5.25 为 latest，11项资产名称/大小/上传状态核对通过；server-v0.2.19 独立发布。
- 0.5.23 加载指示器去掉 contained 有色圆形底，仅显示主题 primary 图案。4项相关浏览器（含6种启动配色）、完整类型/格式、Web/Electron构建、Android release/lint/JVM、Mac固定证书和正式包API冒烟、Windows构建/collector/portable通过。
- 原 DayweaveHub 已升级 Server 0.2.19（PID32140，Session0），保留原 profile、hubId、7配对/密钥/令牌与全部任务/记录/目标 ID；桌面安装后中心PID不变。同步入口保持 Tailscale 优先、原 Sakura HTTPS 次之。
- S4 独立快应用 0.2.3/code5 已发布安装，保持原圆形图标；GB 保持清醒桥已收到 ready/executed，实际振感仍待用户确认。当前 `watch/vela` 与共享协议是唯一实现，旧原型分支不覆盖它。
- 网关源码已纳入 OMEN/ROG/Mac 三个独立 MCP/OAuth 命名空间及聚焦回归；本轮没有部署或重启网关，没有更改代理配置。
- 2026-12-03 独立网关0.1.4维护：三机原生MCP仍分别18784/18785/18786，所有Gemini OAuth/发现及唯一canonical introspection路由直接到ROG18785。ROG共享OAuth库接替OMEN，已停OMEN服务验证ROG真实调用/登录正常。仅重启原网关进程，原SYSTEM任务/包装器与现场兼容路由保留；Mac原生服务尚待设备连通部署。未修改客户端版本、中心、代理或全局环境。

- 本轮组件修复：共享 Modal 连续 surface/统一字段与操作尺寸，手机目标单列、分组无嵌套背景，活动图标与按钮无常驻深色块。colorSource/default/custom/system 与 themeColor 共享领域/API/同步；Android 动态系统角色，Mac/Windows 系统强调色，其他平台回退。
- 记录弹窗横向溢出已随 0.5.24 交付：桌面起止时间各占整行，共享编辑表单使用可收缩网格，手机保留两列时间摘要。274项Node、完整类型/格式、浅深主题布局回归、Mac正式包API/UI与固定签名、Android release/lint/28项JVM、Windows portable及无头CLI通过。
- 0.5.25 修复桌面活动图库越界：组内自适应列、手机仍四列。侧栏顶部按用户要求仅“时织”主标题与“Dayweave”小字，不放图标/装饰或放大标题，旧图标样式已清理。相关28项浏览器分批通过，原图库失败已关闭。

# Active Work

- 等待用户审阅0.5.26隔离界面后授权交付。协议4必须先中心、后全部客户端升级，保留原profile/配对/Task ID和记录；AI Decision0.1.61配套dates数组与start→from，Telegram附件读取由其仓库独立交付。当前不能对协议3生产中心写入多时段新字段。
- 等产品确认结束时段能否补勾、跨时段拖动是移动还是追加、复制是否带未保存草稿，以及保存中关闭的交互。

- 手机和平板已安装并启动新版；实体原生界面/系统色切换、前后台与自然同步仍待正常使用验收。0.5.22已验证两台 Android 的系统动态色资源读取，以及Mac/Windows正式包的系统强调色与自定义配色。
- `codex/behavior-rule-goals` 中倒计时到期提醒仍是待审阅功能，未并入；只纳入其中独立、安全且已验证的网关改动。`feat/watch-bridge` 的旧手表原型已被现行 S4 实现取代，保留历史分支，不恢复旧页面。
- Windows Shale 网页采集的实际解锁桌面、Android 前后台/冷启动、跨设备自然同步与 S4 实体交互尚需正常使用验收。浏览器和编译检查不能替代这些结果。
- 原中心整机重启恢复、长期日历订阅刷新和自然备份轮换仍按各运维日志继续核对，不重跑首次迁移/网关切换脚本。

# Build / Run / Test

- 依赖沿锁文件：`npm ci`。开发预览：`npm run dev:web`；`PLAYWRIGHT_BROWSERS_PATH="$PWD/.local/playwright" npm run preview:material`。
- `npm run check`；`npm test`；API 改动执行 `npm run api:docs` 并提交生成的 OpenAPI。
- UI：`PLAYWRIGHT_BROWSERS_PATH="$PWD/.local/playwright" npm run test:e2e -- tests/e2e/goal-lifecycle.spec.ts tests/e2e/phone.spec.ts tests/e2e/desktop.spec.ts tests/e2e/material-expressive.spec.ts tests/e2e/goal-scripts.spec.ts`，按改动补充相关流程。
- 运行 e2e 前停止已有预览服务器，交给 Playwright 启动新 Vite；旧服务器的模块实例会导致动态导入 store 报“数据尚未载入”。项目匹配的 Chromium 比系统 Chrome 更可靠。
- Android 在 `android/` 内使用 `JAVA_HOME="$HOME/.local/share/mise/installs/java/zulu-21" ./gradlew :app:compileDebugJavaWithJavac :app:testDebugUnitTest --offline`。不切换全局 JDK。
- Rust：`cargo test --manifest-path native/collector/Cargo.toml --locked --workspace`；桌面交付前 `npm run build:collector`。
- Server：`npm run bundle:server`、`npm run test:server`、`npm run dist:server`。先生成与源版本一致的包再测服务器；正式配置必须指向原 profile，使用原 DayweaveHub。
- 客户端：`npm run build`，按平台 `npm run dist:mac` / `dist:win` / `dist:android`。无界面审阅后的明确交付授权前，不打包、发布、安装或推送触发构建 CI；源码提交使用 `[skip ci]`。不创建桌面快捷方式。
- macOS 只交付 arm64，固定 `Local Development Code Signing` 与 identifier；构建后 `codesign -d -r-` 必须包含 `certificate leaf`。Android 稳定签名只在 OMEN 的私有 `.local/android-signing`，不能在缺签名机器上调用会生成新密钥的打包器；安装必须 `adb install -r --user current`。
- 手表构建和设备操作前读 `docs/design/watch.md`。所有自动测试使用隔离 profile，不使用安装中的实时数据。

# Architecture Principles

- 一个状态所有者：统一 store 持有保存数据，共享应用壳持有导航，时间线持有滚动窗口，表单只持有草稿。断点切换不重挂载应用。
- UI/API/同步/无头服务复用同一领域与 StateService 校验事务；设置只放全局设置页，不向时间线添加采集设置、权限提示或设备过滤捷径。
- 同行为共用实现：目标与记录编辑、导航/手势、Modal 返回、加号、计时、拖动排序；不建立转发层、重复状态或并行旧实现。
- 保留 epoch 时刻、有效 spans、原实体 ID、配对身份及用户配置；不能借重构重置数据。新字段必须经过 schema、delta、同步文档和 API 路径。
- 被替换的界面/函数/CSS 清理干净。复用其他项目代码前必须重新审查对应设计文档，不直接复制业务规则。

# Durable Lessons

- incoming 日志重放失败不能中止整轮同步：保留错误证据后丢弃，以未变 base 的三方合并恢复；否则所有设备会永久停同步。
- 同步中心校验 base key 必须与 toDocument 输出一致；新集合漏入 isDocumentKey 会让所有脏客户端 HTTP500，而只读客户端看似正常。
- owner.lock 的 PID 可能跨开机复用；必须结合本次启动时间与实际程序判断，先保留原锁与数据再恢复，不能把失败加载变成空档案。
- Zod defaults 可能穿过 partial；PATCH 对可选配置字段显式 removeDefault，避免无关修改重置已有设置。
- 可排序项按下前禁选文本；鼠标/笔移动 5px 启动，触屏静止 350ms 并在 pointermove 中取消等待。不能只依赖 Chrome 的 touchmove。
- 保存成功必须等待原事务落盘，不能将乐观 UI 当作完成。运行中与冲突计时占用时间，保存记录只占 spans；历史坏数据只读兼容。
- Windows Electron 从临时 checkout 打包必须有真实依赖，node_modules junction 可能让 builder 漏掉传递包。Windows tray 升级与服务升级的 session/身份必须分别核对。
- Android 小组件在独立进程读取已提交数据，不启动 WebView；新旧课程/Event 共用契约由 JS 与 JVM fixture 同时测试。
- 部署身份、程序版本、API live PID 和实际启动必须分开验证；安装/响应200不等于界面、权限、后台或实体设备已接受。

# Docs Index

- `docs/design/material-expressive.md` — Material 3 Expressive 前端分支：官方来源、语义 token、布局/动效、社区加载组件、隔离预览与交付门槛。

- `docs/design/api.md` — 全功能无头接口要求、当前覆盖与缺口、AI Decision 依赖、REST 并发和任务计时关联。

- `docs/design/arrangements.md` — Task/Event modes, periods, RRULE, stable instances, migration and Event-only calendar export/import.

- `docs/design/task-system.md` — Task fields, dates and history, hub-owned RRULE and Cron, field-level sync, identity migration and coordinated rollback.

- docs/design/goal-scripts.md and docs/goal-scripts.md: goal script library, QuickJS sandbox, `ctx` data interface, hub-computed results.

- docs/design/server.md and server/README.md: independent Node server, profile/lifecycle/capture policy, local administration and offline migration/update.

- docs/design/settings.md: settings categories, draft ownership, shared modal/style boundaries and prioritized reuse/decoupling review.

- docs/design/watch.md: 小米手表 S4 快应用：Gadgetbridge interconnect 通道、Android WatchBridge、中心 /watch 加密交换与命令台账、消息协议、上下三页界面、第 0 步实测与验收状态。

- docs/design/automatic-records.md: native collectors, AW/Work Review adapters, aligned timeline, separate SQLite ownership, usage sync, privacy and acceptance limits.

- docs/design/integration.md: unified state, migration, timezone, widget and API contracts.
- docs/design/storage.md: inherited durable task storage.
- docs/design/timelog-domain.md: time segments and goals.
- docs/design/planning-goals.md: business-day boundary, daily-plan groups, goal groups/kinds and their AI API.
- docs/design/platforms.md: mobile/desktop platforms.
- docs/design/mobile-interface.md: phone layouts, navigation, sheets, native back, timeline/analytics and narrow-screen checks.
- docs/design/architecture.md: module ownership, shared UI behavior and consolidation rules.
- docs/design/timelog-interface.md: records, timers, goals and analysis UI.
- docs/design/sync.md: ROG hub, discovery, encryption, conflict/sequence rules and mobile foreground boundary.
- docs/design/https-gateway.md: fixed ROG HTTPS routes, shared Web ingress, service ownership and recovery.
- docs/design/fudan-import.md: official login windows, minimal capture, pure conversion, preview and acceptance limits.

- 服务器数据生命周期：`docs/design/server-data-lifecycle.md`；正式数据、历史、DR 与升级回滚独立，普通升级不复制数据。新服务器版本的部署结果以当月日志为准。
