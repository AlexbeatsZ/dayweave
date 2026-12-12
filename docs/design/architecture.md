# 结构与状态归属

安排采用 Task/Event 两种模式及各自的月、周视图。`event-model.ts`、`event-domain.ts`、`recurrence.ts` 与 `event-migration.ts` 集中处理日程、共用实例分配、RRULE 和旧课程迁移。`Arrangements` 复用原月历、Modal、TaskCheck 与拖动 hook，`Timetable` 提供下一个日程投影和学期、节次编辑。外部日历订阅由中心 `calendar-feed` 提供单向、只读 ICS，订阅配置来自 `settings.calendarFeeds`。2026-11-16 撤回 OAuth、CalDAV 及外部日历订阅导入。当前边界见 [arrangements.md](arrangements.md)。

自动设备观察是独立领域，不属于手动 timelog 状态副本：`src/usage` 定义导入/校验/统计和原生桥，`electron/usage-store.ts`、Android `UsageDatabase` 各自拥有本机 SQLite 和交付队列。只读投影进入同一时间线和记录统计，不创建第二套导航。设备本机采集设置与权限不参与共享业务 JSON。详细契约见 `automatic-records.md`。

桌面应用、正式服务器与 AI-tools 共用 `headless-runtime.ts` 的 `Runtime`：同一套锁、状态队列、同步、自动记录、目标脚本与 API 的启动和关闭顺序。服务器与 AI-tools 严格启动（任一失败即释放锁退出）；桌面逐项记录失败，数据损坏时仍打开恢复界面，恢复备份后再次 `start` 补齐其余部分。server 目录仅拥有独立发行、配置/CLI/运维入口。本机采集禁用是 DesktopUsage 的显式策略，远端 usage 与旧来源导入独立保留。详见 `server.md`。

保存数据的加载、主备恢复、损坏留档、迁移前留档与恢复前备份只由 `src/persistence.ts` 的 `JsonRepository` 决定；桌面 `FileStore`（`electron/files.ts` 原子写入）、Android 原生文件与浏览器 localStorage 只是适配。所有写入（窗口 store 与主进程 `StateService`）都经过 `state-delta.ts` 的 `commitState`：任务规范化、到期倒计时收尾、schema 与时间占用检查。平台文件操作（选择文本、导出、复旦导入）由各平台安装的 `window.clearlist` 提供，`files.ts` 只在没有桥时退回浏览器实现。

## 原则

保存冲突恢复统一由 StorageRecovery 和 store 管理；界面不直接清理保存队列或覆盖文件。模块 delta 复用同一实体/字段合并规则，计时器等整体不变量保持原子比较。同步仍使用已有 StateService、加密文档和调度器；HTTPS 只是传输入口，已保存状态与确认基线派生待同步状态，incoming 日志只承担跨文件提交恢复，不成为第二份业务真相。

用户要求最终架构尽可能简单干净，减少重复功能函数。新行为优先并入已有领域、校验和保存路径，替换时删除旧实现。只有集中真实复杂行为或服务多个调用方时才抽取模块；不建立只转发的层、假想扩展框架或为了减行数而拆文件。

保存数据只有一个所有者，展示从数据派生：统一 store 拥有任务、清单、标签颜色、记录、活动、目标、计时、课程与节次；共用应用壳拥有导航；时间线拥有历史窗口；表单只拥有未保存草稿。不能通过订阅和 effect 再复制一份业务状态。

## 模块边界

课程与自动记录共用 `interval-lanes.ts` 的重叠簇分道，输入起止不变，结果按原对象关联。调用方提供同起点排序规则；课程按短区间优先、自动记录按长区间及 ID 排序。不要先裁剪跨日记录再排序，以免改变原有左右位置。时间轴、内容合并、瞬时标记和像素布局仍归各视图。

`components/CourseImport.tsx` 集中显式课程导入生命周期和预览，`Timetable` 不再持有导入草稿和暂停刷新的 effect。它直接调用已有 `confirmCourseImport`，不复制 merge/ownership/事务规则。暂停状态随操作同步切换，避免立即取消被 React 批处理吞掉；退出时释放，未完成持久化时禁止关闭预览。

设置页复用原生 Modal，分类只控制可见性，不卸载带草稿的子面板。采集、同步和 AI 接口各自拥有操作状态；清单编辑器独立于设置页。设置样式归属与本轮解耦审查见 settings.md。嵌套 Modal 的 cancel 不得向父层传播。

跨平台同步的触发、合并和运行中后续交换由 `sync/scheduler.ts` 集中维护；桌面与 Android 仅提供保存/前后台触发，`sync/client.ts` 负责交换与同轮请求去重。导入必须通过 `store.transact` 等待落盘，界面不能把乐观状态当作保存成功。同步协议与后台限制见 sync.md。

同一中心的有序地址由私有 SyncConfig 保存，手动业务与桌面自动记录共用 SyncClient.request 的逐项尝试；Android 原生自动记录通过既有 SyncEndpoint 执行同一顺序。自动记录交换使用独立于业务同步的串行锁，中心的 `/usage` 也不排在业务同步锁中。客户端序号按段预留，空闲轮询不重写 sync.json；中心对只读轮询批量保存序号。Java 与 TS 的地址解析、信封 AAD、课表展开和学校浏览器常量由 `tests/fixtures/platform-contract.json` 两端测试约束。实际成功地址仅为连接状态，不成为排序依据；发现结果不自动覆盖用户配置。

| 模块                                                | 所属行为                                                          | 主要接口                                                              |
| --------------------------------------------------- | ----------------------------------------------------------------- | --------------------------------------------------------------------- |
| `model.ts`                                          | 统一状态、任务范围/顺序、清单活动映射与任务启动计时               | `stateSchema` / `selectTasks` / `startTaskTimer`                      |
| `store.ts` / `state-delta.ts`                       | 唯一前台状态、校验、增量保存队列、并发合并与错误恢复              | `useStore` / `transact` / `commitState` / `diffState` / `applyDelta`  |
| `persistence.ts`                                    | 三端共用的保存文件恢复策略                                        | `JsonRepository` / `localStorageFiles`                                |
| `electron/headless-runtime.ts`                      | 桌面、服务器、AI-tools 共用的服务生命周期                         | `Runtime.open` / `start` / `close`、`startHeadless`                   |
| `electron/state-service.ts`                         | 桌面、AI API、同步中心共用写入队列与倒计时截止调度                | `snapshot` / `mutate` / `patch`                                       |
| `runtime.ts`                                        | 全应用一个秒时钟、主题响应、前台倒计时到期收尾                    | `useClock` / `useApplicationTheme` / `useCountdownCompletion`         |
| `phone/MobileApp.tsx`                               | 全宽共用主导航、待办范围、选中任务与子页协调                      | App 唯一页面入口；响应式布局不重挂载                                  |
| `phone/Navigation.tsx`                              | 共用顶栏、子页点击/水平手势与加号                                 | `PhoneTopbar` / `PhoneTabs` / `useSwipeTabs` / `FloatingAdd`          |
| `phone/DateNavigator.tsx`                           | 日视图、时间线和每日统计共用日期控件                              | `DateNavigator` / `calendarWeek`                                      |
| `phone/Sidebar.tsx`                                 | 按当前模块显示清单/标签或活动/标签及设置入口                      | 同一个分类组件在手机抽屉、PC 常驻侧栏内呈现                           |
| `phone/TaskComposer.tsx`                            | 新建和编辑任务的同一个草稿与显式保存流程                          | `TaskComposer`，可传已有 task                                         |
| `components/TaskRow.tsx`                            | 共用任务行、清单色确认框、视图序号                                | 行操作及排序回调                                                      |
| `phone/useSortDrag.ts` / `order.ts`                 | 任务、活动、目标共用的鼠标移动/触屏长按排序与 `moveOrder` 重编号  | `data-sort-id`/`data-sort-group`；`moveOrder` / `byOrder`             |
| `components/ColorPicker.tsx`                        | 清单、课程和两类标签共用颜色选择；活动沿用原生颜色输入            | `ColorPicker`                                                         |
| `components/Modal.tsx`                              | 原生 modal 生命周期、焦点、最顶层 Android 返回                    | `Modal` 的普通/底部/侧栏呈现                                          |
| `phone/Statistics.tsx`                              | 每日任务与记录汇总、全部待办/记录统计入口                         | `PhoneStatistics`                                                     |
| `timelog/Workspace.tsx`                             | 时间模块事务协调、编辑与受控子页                                  | `TimeLog` 传入页面，时间线/计时及独立目标主页面共用同一事务与编辑实现 |
| `timelog/components/TimerPanel.tsx`                 | 一个计时面板：活动选择/长按编辑、运行控制、预设、关联、下一活动   | 已保存 state 与共用 commit 回调                                       |
| `phone/useTimelineDays.ts`                          | 历史窗口锚点、追加天数、跳转与可见日投影                          | `list` / `dates` / `jump`                                             |
| `timelog/components/TimelineEntries.tsx`            | 手机和桌面共用时间边界、空档与运行记录                            | entries、明确日期、编辑回调                                           |
| `timelog/components/Goals.tsx`                      | 当前日/周分组、目标卡片、阶段进度与组内拖动排序                   | state、date、edit、remove、move                                       |
| `timelog/components/GoalRules.tsx` / `TagChips.tsx` | 计时目标的计入规则编辑；记录/计时/规则共用标签块与新增输入        | `GoalRules`；`TagToggles` / `TagAdder`                                |
| `timelog/components/GoalHeatmap.tsx`                | 统计 › 记录 › 目标的完成热力图                                    | state、tasks、date                                                    |
| `timelog/script-engine.ts`、`script-api.ts`         | QuickJS 沙箱和 `ctx` 数据接口，由编辑器试运行与中心判定流程共用。 | `LoadedScript`、`scriptHost`、`scriptPeriod`                          |
| `electron/script-judge.ts`                          | 中心或未配对的 Node 实例判定并保存 `goalResults`                  | `startScriptJudge`（见 goal-scripts.md）                              |
| `timelog/domain.ts` / `timeline.ts` / `timezone.ts` | 片段、截止、目标、并集、空档和日程日期的唯一计算                  | 共用领域函数                                                          |
| `sync/document.ts`                                  | 统一实体与未结束记录的同步表示、三方合并                          | `toDocument` / `fromDocument` / `mergeDocuments`                      |

Workspace 直接使用统一 store，不建立 `readState → setState → subscribe` 的异步副本。`timelog/storage.ts` 仅适配原模块事务/导入，不能再创建独立数据库或第二条写入通道。手机与桌面共享整个页面、任务编辑、时间线、计时和目标，而非保留两套页面再分别修补。`App.tsx` 只安装应用级运行逻辑并渲染一个应用壳；700 px 断点只改变呈现，不能重新挂载应用或复制导航状态。PC 常驻侧栏、不提供折叠，主导航与上下文分类保持可见；手机使用底部主导航与分类抽屉。宽屏样式集中在 `desktop.css`。

`components/Arrangements.tsx` 持有周网格，节次设置由 `components/Timetable.tsx` 提供。`schedule.ts` 校验课程与节次，改变标尺时保留已保存日程的时刻。网站导入由 `fudan-capture.ts` 提取、`fudan-import.ts` 转换、原生窗口承载，生成 `ImportPreview` 后由用户确认并走现有保存事务。本机订阅元数据和更新生命周期分别由 `fudan-refresh.ts` / `useFudanRefresh.ts` 拥有；自动更新和确认导入复用 store 事务与所有权恢复记录，失败队列未恢复前不得根据乐观视图缩小该记录。详见 fudan-import.md。

## 合并功能的规则

- 新建和编辑任务共用 `TaskComposer` 草稿和显式保存。`TaskComposer` 与 REST 在原事务中调用 `task-domain.ts` 的 `saveTask`，共用创建、单次编辑和已确认的系列字段更新。表单比较打开时的完整目标任务快照，以检出相同更新时间下实际发生的变化。REST 沿用 `If-Match`。系列成员由本次事务快照确定，后续 delta 与同步按各实体 ID 合并。
- 日计划分组 `planGroups` 是单个业务日的时段，任务的 `dates` 可关联同日的一个或多个时段。删除时段移除该成员，保留原日期、其他时段与完成事实。详见 planning-goals.md 与 task-system.md。
- 待办箱是 `dates={}` 的未完成任务范围，与所属清单独立；默认清单 ID `inbox` 仅保留兼容含义“未分组”。日视图、总视图和统计都从原任务派生，不复制计划实体；四象限已撤回，读取时丢弃旧 `quadrant` 字段。月历显示当天全部未删除任务，已完成的变暗排在后面，格子放不下时“还有 N 件”跳到该日日计划；月历下方不再单独列当天计划。
- 任务序号由当前可见未完成任务顺序计算，不持久化另一份编号。同范围拖动更新 `order`。日计划拖到命名时段会追加该时段，拖到「未定时段」会清除当天的时段关联。活动与目标拖动写各自可选 `order`（`validateState` 按它排序数组，未排过的保持在后），同一个 `useSortDrag` 与 `moveOrder` 负责三处排序。按输入类型判断而非视口宽度：鼠标/笔移动至少 5px 即启动，触屏仍静止长按 350ms，提前移动超过 9px 取消等待。可排序卡片预先禁止选字，共享 hook 阻止浏览器原生文字/图片拖放抢走指针；表单不受影响。任务行移除旧原生拖放排序，月历自己的原生改期保留。拖动影子包在原祖先的 class 链（display: contents）里，所以作用域样式无需复制；完成项只在日视图以灰色勾选沉底，其他范围隐藏。
- `components/TaskCheck.tsx` 统一父任务、列表子任务和编辑草稿的完成控件及无障碍语义。`TaskRow` 展示原有子任务并在统一 store 事务中更新最新任务；`TaskComposer` 只改本地草稿，沿用显式保存和并发检查。不复制子任务状态，不另建子任务持久化路径；输入框样式只匹配实际文本输入。
- 清单活动映射放入清单的 `activityId`，任务 UI 与 AI API 都调用 `startTaskTimer`，不再各写一段按清单名选择活动的逻辑。
- 清单和活动复用各自已有 `color`；标签字符串仍存于任务/记录中，颜色元数据集中在 `tagColors.tasks/records`。其增量保存、备份和同步都属于统一状态，不创建独立标签数据库。
- 正计时与倒计时是同一计时实体的可选 `plannedEndAt`，共用暂停、继续、结束、调整和相关任务/标签。默认预设集中于 `timelog.settings.timerPresets`，不能另建番茄钟状态机。旧番茄字段只读兼容，不提供新入口。
- `finishDueTimer` 统一前台与中心的截止规则；`nextActivity` 原子衔接旧记录和新计时。显示圆环、秒时钟与动画不负责保存业务状态。未运行时不保存预设起止草稿或建立第二个准备态；选活动后直接创建同一个计时实体，控件仅在运行时展开。活动长按和“＋”复用既有 Editor，删除独立管理活动弹窗。
- 删除是实体删除或为历史引用保留删除标记；不能把 UI 删除改成归档，也不为兼容字段重开归档/回收站页面。

## 历史浏览与派生统计

跳到某天与正在看某天不同：`jump(date)` 重设历史窗口锚点并回到顶部，普通滚动只更新可见日期，不能反复重设窗口。时间线只显示日期与记录，不显示每日记录摘要；时长集中在统计页，取消积极时间展示。加载上一天不修改记录。

自动/对照时间线经大历史测量后使用 `usage/useTimelineViewport.ts` 挂载可视卡片；完整轴高度、全量分道与原日期窗口不变，该 hook 只观察原滚动容器和尺寸。合并、布局、统计按真实输入缓存，后台刷新保留当前卡片并串行合并重复通知。详细性能与取消边界见 `automatic-records.md`。

接近底部自动追加一天，初始较短时继续填充，没有手动加载或七天上限。编辑、补空档和填满条目都显式携带所属日期，追加历史不改变操作目标。目标固定使用当前日/周，日期控件只服务历史浏览与每日统计等需要指定日期的页面。

统计页计算每日任务加记录、全部待办、全部已保存记录，不保存计数副本。目标使用活动有效区间并集，周期结束后由 `goalStatus` 推导达成，不保存结算快照，没有收入或奖励状态。积分系统已删除。

## 兼容与验证

任务重构时引入 JSON v2 和业务协议 2，旧 v1 通过统一读取入口迁移。当前候选仍用 JSON v2，多时段与完成事实需要业务协议 4。生产所用协议与候选发布边界见 integration.md，配套升级与恢复见 sync.md。

当前不另建手机状态管理库、路由框架、手势依赖或分页服务。只有实际性能证据需要时才引入历史窗口虚拟化，并保留同一日期与操作接口。领域测试、浏览器交互、打包、真实设备和实际同步分别记录；源码或配置不能代替设备验收。

总视图从同 ID 前缀的现有任务中投影编号最小的有效实例。左侧循环标记根据系列中是否有更大的编号显示。有限循环可以提前创建 30 个 Task，保持重复停用，最后一项完成后自然结束。启用 Cron 或 RRULE 时，中心按所选规则生成后续实例。

任务历史、完成联动、日期和细粒度合并归 `task-domain.ts` 与 `task-merge.ts`。Cron 用 `cron-parser`，RRULE 用 `ical.js`，两者经同一中心 `StateService` 事务生成，并共用任务模板、业务日去重、实例构建和 ID 分配。旧任务和记录引用由 `task-migration.ts` 迁移。字段清单、API 和恢复方案见 [task-system.md](task-system.md)。
