# Goal

Ship 时织 / Dayweave: unified tasks, time records/goals, timezone-aware arrangements, Xiaomi/Android widgets and AI API for Windows, Android and macOS.

全部功能均须开放 AI 接口，覆盖客户端业务与服务器管理，并支持无头执行。修改功能时同步维护共享领域、API、OpenAPI、CLI 和无头验收。项目入口、设计文档和日志随代码提交推送。

# Current State

- 2026-12-12 已发布客户端 0.5.26（Android code48）及 Server 0.2.20，当前接口 OpenAPI 2.14.0、状态 JSON v2、业务同步协议 4。GitHub 的 `v0.5.26` 是 latest，两项 Release 分别核对了 11 和 3 件正式资产。桌面和 Android 的程序来自 `b1e01a5`，`a3b9ac0` 仅更新交付说明和验收脚本，Server/AI 工具随后重新封装。
- 先升级原 ROG DayweaveHub，生产 Server 0.2.20（PID 14396，Session 0）保留原 profile、7 条配对记录（含历史）、身份/令牌、原有 1419 项任务、2277 条记录、9 个目标的 ID，以及 381083 条自动记录。恢复检查点已验证，health/export 共采样 7 次，最大 75 ms。同步入口仍为 Tailscale 优先、Sakura HTTPS 次之。
- Mac arm64 和 OMEN 已更新并恢复托盘、完成同步。Mac 固定证书签名及正式包的 API、UI、落盘检查通过，原 277 条记录的任务关联保留。ROG 桌面已更新并保持关闭。Redmi K70 与小米平板 6 Pro 均原位升级到 0.5.26/code48，原 UID、签名、首次安装时间、数据目录、配对和小组件绑定保留，两台前台同步均通过中心业务序号复核。部署证据在 Mac 仓库 `.local/deploy-0.5.26/`。
- 0.5.26 任务支持同日多时段、`from`/`until` 范围及带时段归属的完成事件。普通保存只更新本次，确认系列修改后传播实际改动的系列属性。五字段 Cron 与 RRULE 可离线配置和停用，中心按启用模式生成，同一系列的同一原始业务日最多自动生成一次。同字段以中心最后接受的写入为准，本机陈旧 delta 整笔拒绝。
- 当前 Material 界面统一待办与日程模式、系列范围及主题配色的单选样式，月/周视图按模式独立记忆。手动记录与目标卡片菜单可用键盘及 Android 返回关闭并恢复焦点。记录删除、补空档和计时预设在当前弹窗反馈写入失败；暂停/继续共用圆环内位置。组件选择及来源见 `docs/design/material-expressive.md`。

- 2026-12-02 用户确定采用 Pixel / Material 3 Expressive，设计分支与本地主分支已整合到 `main`。主导航为待办/记录/目标/安排/统计，手机五等宽底栏、桌面常驻侧栏；记录只有时间线/计时，目标分为进行/完成。原生 Pixel Material You 课程小组件保留，同一响应式树跨断点不丢状态。
- 目标标题 `name` 与多行介绍 `description` 分开，介绍最多 10000 字符。新增 `kind: experience`，没有周期、进度或判定；不进入上期统计、热力图与脚本数据。归档使用既有 `archived`，进入完成并可恢复，编辑不会自动恢复；当期达标不自动归档。完成页无新增、计数或勾选。目标页底部说明已移除。
- 任务只按手动 `order` 排列；优先级编辑/周视图标签/排序及日期、难度排序已移除。旧 priority 仅兼容读取/同步，POST/PATCH 不接受。完成状态与置顶分组保留。
- S4 独立快应用 0.2.3/code5 已发布安装，保持原圆形图标；GB 保持清醒桥已收到 ready/executed，实际振感仍待用户确认。当前 `watch/vela` 与共享协议是唯一实现，旧原型分支不覆盖它。
- 网关源码已纳入 OMEN/ROG/Mac 三个独立 MCP/OAuth 命名空间及聚焦回归；本轮没有部署或重启网关，没有更改代理配置。
- 2026-12-03 独立网关0.1.4维护：三机原生MCP仍分别18784/18785/18786，所有Gemini OAuth/发现及唯一canonical introspection路由直接到ROG18785。ROG共享OAuth库接替OMEN，已停OMEN服务验证ROG真实调用/登录正常。仅重启原网关进程，原SYSTEM任务/包装器与现场兼容路由保留；Mac原生服务尚待设备连通部署。未修改客户端版本、中心、代理或全局环境。

- 本轮组件修复：共享 Modal 连续 surface/统一字段与操作尺寸，手机目标单列、分组无嵌套背景，活动图标与按钮无常驻深色块。colorSource/default/custom/system 与 themeColor 共享领域/API/同步；Android 动态系统角色，Mac/Windows 系统强调色，其他平台回退。
- 记录弹窗横向溢出已随 0.5.24 交付：桌面起止时间各占整行，共享编辑表单使用可收缩网格，手机保留两列时间摘要。274项Node、完整类型/格式、浅深主题布局回归、Mac正式包API/UI与固定签名、Android release/lint/28项JVM、Windows portable及无头CLI通过。
- 0.5.25 修复桌面活动图库越界：组内自适应列、手机仍四列。侧栏顶部按用户要求仅“时织”主标题与“Dayweave”小字，不放图标/装饰或放大标题，旧图标样式已清理。相关28项浏览器分批通过，原图库失败已关闭。

# Active Work

- AI Decision 生产仍为独立的 0.1.60。涉及 `dates` 数组或时段 `start`→`from` 的高级写入需配套 0.1.61，Telegram 附件读取由其仓库独立交付。
- 等产品确认结束时段能否补勾、跨时段拖动是移动还是追加、复制是否带未保存草稿，以及保存中关闭的交互。

- `codex/behavior-rule-goals` 中倒计时到期提醒仍是待审阅功能，未并入；只纳入其中独立、安全且已验证的网关改动。`feat/watch-bridge` 的旧手表原型已被现行 S4 实现取代，保留历史分支，不恢复旧页面。
- Windows Shale 网页采集的实际解锁桌面、Android 前后台/冷启动、跨设备自然同步与 S4 实体交互尚需正常使用验收。浏览器和编译检查不能替代这些结果。
- 原中心整机重启恢复、长期日历订阅刷新和自然备份轮换仍按各运维日志继续核对，不重跑首次迁移/网关切换脚本。

# Build / Run / Test

- 依赖沿锁文件：`npm ci`。开发预览：`npm run dev:web`；`PLAYWRIGHT_BROWSERS_PATH="$PWD/.local/playwright" npm run preview:material`。
- `npm run check`；`npm test`；API 改动执行 `npm run api:docs` 并提交生成的 OpenAPI。
- UI：`PLAYWRIGHT_BROWSERS_PATH="$PWD/.local/playwright" npm run test:e2e -- tests/e2e/goal-lifecycle.spec.ts tests/e2e/phone.spec.ts tests/e2e/desktop.spec.ts tests/e2e/material-expressive.spec.ts tests/e2e/goal-scripts.spec.ts`，按改动补充相关流程。
- 运行 e2e 前停止已有预览服务器，交给 Playwright 启动新 Vite；旧服务器的模块实例会导致动态导入 store 报“数据尚未载入”。项目匹配的 Chromium 比系统 Chrome 更可靠。
- Android 在 `android/` 内使用 `JAVA_HOME="$HOME/.local/share/mise/installs/java/zulu-21" ./gradlew :app:compileDebugJavaWithJavac :app:testDebugUnitTest --offline`。Mac 通过 `DAYWEAVE_JAVA_HOME="$HOME/.local/share/mise/installs/java/zulu-21" npm run dist:android -- --unsigned` 产出未签名 APK，交由 OMEN 使用原密钥签名。打包脚本在未设置 `DAYWEAVE_JAVA_HOME` 时优先选择 Android Studio 的 JBR 25，覆盖传入的 `JAVA_HOME`。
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
