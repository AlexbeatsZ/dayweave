## 2026-12-11 UI/UX 审查与已确认规范

- **文案与 M3 控件（已落地）**：前端用户界面禁止暴露开发者说明、个人设备名/内网 IP、内部文件名/仓库路径、底层枚举或冗长的设置使用说明书。开关统一使用 M3 Switch，危险/重置操作使用共享 `Modal` 替代浏览器原生 `window.confirm`，下拉选择、筛选/输入芯片、浮层菜单和错误/提示横幅遵循 M3 语义色与形状。
- **安排页模式切换（2026-12-12 已实现）**：顶部「待办 / 日程」与系列修改范围共享 `ConnectedChoice`。两项始终可见，勾选与底色标明当前选择。原生单选提供方向键切换，文字沿用 Label Large（14/20），触区至少 48px。切换月、周布局不会移除模式控件。
- **开发者风格输入（已确认，保持现状）**：重复高级设置继续保留 `RRULE` / `Cron` / `日期偏移` 文本输入；计时目标继续保留 `9h、<2h、8-16h、<1-3h` 紧凑文本语法。
- **目标单页化（已确认，待实现）**：移除目标页的 `"完成"` 子页签，只保留单一目标页面（不再拆分进行/完成双子页）。
- **移除行为规则（已确认，待实现）**：移除 `behaviorRule` 目标类型及其卡片、编辑器与热力图展示；落地时按项目规则同步维护共享领域、API、OpenAPI、CLI 与无头验收。
- **删除目标与取消计时（已确认，无强偏好）**：按轻量原则处理，不增加繁琐弹窗负担。

## 2026-12-09 控件比例与自动时间线（源码待审阅）

沿用既有Pixel/M3字体、语义配色与主导航。活动图标26→22px，外层占位桌面62→44px/手机54→40px，活动卡片与间距同步收敛；FloatingAdd加号26→22px，点击热区和FAB尺寸保持。任务计时图标19→17px并去掉常驻色圆底，保留44px点击区域。手机仍四列，桌面自适应列宽，不通过裁切压缩。

自动时间线仍由usage.css持有布局和设备色标记；通用Material卡片规则不覆盖usage-block。多时段选择复用TaskComposer的同一日期草稿，预设与范围使用共享Modal，不增加第二套页面状态。复用代码前必须重新审查设计文档，不能直接复制其他项目业务规则。截图为隔离示例，未授权前不打包、发布或安装。

## 待办和日程重复设置（源码待审阅）

待办和日程编辑器保留连续 surface，正文滚动，底部保存操作保持可见。待办把难度和重复放在同一组设置行内，清单、日期和时段使用 48px 点击区域。系列范围在表单底部选择，批量修改前由共享确认弹窗展示影响。

待办和日程复用 `RecurrenceEditor`。重复设置默认收起为一行。整行按钮保留 56px 点击高度，使用 20px 重复图标、当前频率摘要和展开箭头，支持键盘操作。展开显示常见频率和开始日期。切换常见频率保留 RRULE 的次数或截止日期，包含星期等组合条件的规则在高级设置中直接编辑。高级设置收纳 RRULE、时区、额外日期、排除日期和关联规则，日程的规则可单独指定时间段。

待办的同一个下拉框同时提供日历频率与 Cron。选择 Cron 后显示五字段表达式、项目时区和日期偏移。日历规则的日期偏移在高级设置中编辑。切换方式时沿用当前偏移，保存后只启用所选方式，已有实例与两套发生台账继续保留。选择「不重复」会停用生成。两种方式均可离线保存，实例由中心在同步后生成。

额外日期和排除日期支持逗号、中文逗号和换行。输入框在编辑时保留原文与分隔符，表单继续向原事务传递日期数组。无效日期在字段下提示，关闭折叠行后重开仍可继续修正。

日程顶部标记颜色的预设色样和自定义取色控件使用 48×48px 触区。周视图的日期列、表头、固定节次栏和日程卡片跟随当前主题的画布颜色，日程顶部色条继续使用所选日程颜色。复用其他项目代码前须重新审查对应的 `docs/design/`。

### 字号按用途统一（2026-12-11）

`src/material/typography.css` 定义 Material 文字角色，`src/material/page-typography.css` 将各主页面对应用途绑定到这些角色。字号和行高按文字用途决定，桌面和手机对同一用途使用同一规格。

| 用途                                 | 字号 / 行高（px） |
| ------------------------------------ | ----------------- |
| 主页面和弹窗标题                     | 24 / 32           |
| 内容分组标题，待办、目标及记录主标题 | 16 / 24           |
| 正文和列表摘要                       | 14 / 20           |
| 主设置行和常规输入                   | 16 / 24           |
| 标签、时间归属等次要信息             | 12 / 16           |
| 主导航和设置分类标签                 | 12 / 16           |
| 页签、分段、操作按钮                 | 14 / 20           |
| 紧凑周视图的条目标题                 | 14 / 20           |
| 统计摘要主数值和空状态标题           | 22 / 28           |

文字层级与断点布局各自管理。设置分类在 360px 以下按标签实际宽度分配一排五列。图表刻度、节次标尺和计时数字按组件的可读性与空间约束取值。浏览器回归在 390px 和 1440px 宽度核对跨页面字号及行高，并在 320px 核对设置分类显示完整。

页面错误与通知横幅使用 Body Medium（字号 14px，行高 20px）。

### 按钮按用途统一（2026-12-11）

Material 3 按操作的重要性和上下文提供填充、色调、描边和文字等样式。带文字的按钮可以配前置图标，常见且含义明确的动作可以使用图标按钮。Material 3 Expressive 的连接式按钮组接替原分段按钮。Dayweave 将连接式样式用于需要显示当前选项的互斥选择。[Google 按钮](https://developer.android.com/develop/ui/compose/components/button?hl=en) · [Google 图标按钮](https://developer.android.com/develop/ui/compose/components/icon-button?hl=en) · [Google 按钮组](https://developer.android.com/develop/ui/compose/components/button-group?hl=en)

下表记录 Dayweave 的选择。共享样式位于 `src/material/actions.css`，常规操作保留 48px 触区，文字使用 Label Large（14/20）。

| 用途                         | Dayweave 样式                                                                | 示例                                   |
| ---------------------------- | ---------------------------------------------------------------------------- | -------------------------------------- |
| 当前表单的主操作             | 主色填充，显示动作文字                                                       | 保存任务、添加任务、保存日程           |
| 次要动作与弹窗操作           | 无常驻底色和描边的文字按钮，图标有助辨认时放在文字前                         | 今天、本周、取消、复制任务、添加时间段 |
| 紧凑工具栏与已有字段旁的动作 | 无常驻底色和描边的圆形图标按钮，48×48px 触区，提供无障碍名称                 | 前后翻周/月、移除一条日期或时段        |
| 删除表单对象                 | 共享图标按钮使用错误语义色，标明删除对象；确认弹窗中的危险动作显示完整文字   | 删除当前任务、删除关联系列             |
| 互斥选择                     | 连接式按钮组显示选中项，系列范围使用原生单选语义                             | 修改范围、记录模式                     |
| 页面主要新增入口             | 共用 56px 高的 `FloatingAdd`；手机显示带无障碍名称的加号，宽屏显示加号和文案 | 新建任务、新增日程、添加目标、手动记录 |
| 活动分组内新增               | 网格末尾显示加号和“新建活动”，复用活动网格的对齐、形状和交互反馈，无常驻描边 | 积极、日常、消极活动                   |

主题配色、安排模式和系列修改范围共用 `ConnectedChoice`。主题配色在 320px 宽度下可用方向键切换，选中的「系统配色」标签保持单行。

页面级新增沿用 Material 的 FAB 与扩展 FAB 形式，手机和宽屏的切换由共享布局决定。[Google 浮动操作按钮](https://developer.android.com/develop/ui/compose/components/fab?hl=en)

# Pixel / Material 3 Expressive 设计

2026-11-26，分支 `codex/material-3-expressive`，基于客户端 0.5.20 / Server 0.2.17。用户要求先看预览，再决定构建。本分支只修改共享前端表现，复用同一 store 和领域实现。2026-12-02 排序纠正同步覆盖共享领域与无头查询：删除日期/难度排序参数与优先级写入，OpenAPI 源码为 2.10.0，持久化与同步格式不变。

2026-12-02 用户确认正式采用 Pixel / Material 设计，并要求合入主分支；其余视觉与业务边界继续有效。目标现有“进行/完成”双子页、纯文本经验和手动归档，所有类型复用原编辑与保存路径。

## 2026-12-02 组件修复与动态配色

用户指出此前只是部分主题迁移，并明确授权继续修复后部署。目标编辑器清理旧 phone/timelog 的重复框架样式，统一由共享 `Modal.app-dialog` 提供连续 surface、24px 内边距、24/32 标题、56px 输入和 48px 操作。手机 editor 使用顶部 28px 圆角的底部面板，桌面居中；焦点恢复、Android 返回、保存队列与草稿所有者不变。目标手机单列，桌面组内自适应至少 300px 列，分组标题位于卡片外，不再嵌套同色大容器；目标正文 14/22、标题 18/26。活动选项去掉按钮与图标的常驻深色块，仅交互状态提供反馈。

外观包含独立的明暗偏好与配色来源：`settings.colorSource=default|custom|system`、`themeColor=#RRGGBB`，旧数据缺省维持默认蓝。共享 `material/palette.ts` 使用 Google SchemeTonalSpot 生成完整双色角色，预生成与运行时使用同一实现；颜色不是直接当按钮底色。自定义输入、六个预设、原生取色、重载缓存、系统变更均走同一 applyTheme。只缓存解析后的色板，不读取或缓存壁纸。

Android 12+ 从 `system_accent1_600` 获取系统种子，Android 14+ 读取系统公开语义角色；缺少角色时由系统种子补齐。Android 恢复前台会重新读取。macOS/Windows 用 Electron `systemPreferences.getAccentColor()` 的系统强调色生成 Material 角色，响应系统事件与窗口激活；不声称这些平台提供 Android 壁纸色板。浏览器/Linux 无原生来源时明确提示并回退默认配色。`colorSource` 与自定义种子同步，系统色板只在本机解析；旧的明暗偏好保持本机。先升级中心再更新配对客户端，不能让旧 schema 接收新偏好。

API OpenAPI 2.12.0 的 GET/PATCH /settings 与通用 CLI 支持相同字段；PATCH 移除 timeZone 默认值，避免只改颜色却重置时区。无头服务保存并验证偏好，不在服务器伪造设备色板。

复用其他项目代码前必须重新审查对应 `docs/design/`，不能直接复制业务规则；本文的组件选择不是所有 Google 控件的逐项认证。剩余业务图表、时间网格和原生小组件保持各自语义。

## 规范与取舍

以 Google Material 3 / Material 3 Expressive 为依据，而不是从 Pixel 截图推测尺寸。网页仍使用 React 与原生 HTML；不是将 Android Compose 控件嵌入 Electron。复用来源与具体版本：

| 内容                       | 依据 / 实现                                                                                                             | 本分支落点                                                                                         |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| 语义色与 HCT               | Google `material-foundation/material-color-utilities` 0.4.0，`SchemeTonalSpot`，source `#3f5f90`，contrast 0            | `scripts/generate-material-theme.ts` → `src/material/tokens.css`、`colors.ts`                      |
| 导航、surface、shape、type | https://m3.material.io/；navigation rail/bar、tabs、FAB、dialogs、lists 的规范                                          | `src/material/expressive.css`，原组件继续拥有 DOM、焦点和业务                                      |
| 动效                       | https://m3.material.io/styles/motion/overview/specs；Expressive fast spatial ζ=.6 / k=800；fast effects ζ=1 / k=3800    | `@kyralabs/m3e-motion` 1.8.0 的 `springToLinear`，位移与透明度分别动画，不将弹性曲线用于透明度     |
| 加载                       | https://developer.android.com/develop/ui/compose/components/loading-indicator；Compose 七形状插值、旋转与弹簧的社区移植 | `@kyralabs/m3e-react` / `m3e-css` 1.8.0。社区项目：https://github.com/kyra-labs/m3exp-web          |
| 图标                       | Google Material Symbols Rounded，Apache-2.0                                                                             | 五个原始本地 SVG（含目标的 track_changes），`MaterialSymbol` 用于主要导航；领域内现有图标继续沿用  |
| 字体                       | Google Roboto Flex，SIL OFL 1.1                                                                                         | Fontsource 5.3.0 本地 Latin variable font；中文回退 Noto Sans SC / 苹方 / 微软雅黑，不访问远端字体 |

颜色并非手写两组“近似”主题：浅色与深色角色均由 Google 库生成。关键浅色为 primary `#3f5f90`、primary-container `#d6e3ff`、surface `#f9f9ff`、surface-container `#ededf4`、on-surface `#191c20`、tertiary-container `#f8d8fe`。运行 `npm run theme:generate` 可重现角色与弹簧 CSS；生成物保留在 Git，因此 renderer 不需要运行颜色生成算法。`public/appearance.js` 的启动背景与同一 surface 匹配，有测试防止初始主题闪烁。

这是规范驱动的 Web 实现，不宣称 Google 官方组件或逐像素认证。现有任务圆形完成控件、真实时间网格、活动图标和统计图属于 Dayweave 业务组件，保留交互语义后应用相同的角色、形状和文字层级。未将所有领域组件替换为第三方组件库，避免复制状态与破坏已验收的操作。

## 页面与布局

桌面左侧放导航与当前范围分类，右侧展示业务页面。桌面默认侧栏 280px，701–1100px 使用 232px，右侧填充 24–64px。700px 以下底部显示待办、记录、目标、安排、统计五个入口。跨断点保持同一页面树及其计时、草稿与页签状态，文字尺寸沿用上文角色规范。

2026-12-05 用户要求侧栏顶部恢复原设计：仅“时织”主标题与“Dayweave”小字，不放应用图标或装饰。删除 Material 层对该处徽标和放大文字的覆盖，沿用 `desktop.css` 原文字尺寸；应用安装图标与各导航/业务图标继续按其原语义使用。活动网格的响应式列宽由 `TimerPanel.css` 统一拥有，不能由表现层改成固定四列或裁切内容。

签名元素集中在七天日期容器与相连时段列表。主选择使用 primary / secondary container；下一个日程使用 tertiary container；普通列表和分组靠 surface 层级区分，不堆叠阴影。28px 外容器、24px 分组、20/16px 内项按嵌套层级使用；主按钮和导航选中态用 full corner。FAB 56px，桌面扩展文字，手机只显示图标；所有模块复用原 `FloatingAdd`。

2026-11-26 用户审阅后要求任务列表只用手动排序：桌面与手机共用的列表只按手动顺序排列，删除日期/难度选项、排序选择控件及其状态和专用样式。排序直接使用原拖动手势，不增加“手动排序”按钮；继续沿原 `reorderTasks` / store 保存 `order`。2026-12-02 再次确认只保留手动排序，删除编辑器优先级、周视图优先级标签/排序/拖动赋值及领域中的日期/难度排序选项，AI 查询也沿用相同顺序。完成状态与置顶仍使用现有分组；旧优先级只兼容读取，不参与排序。

覆盖共享壳、任务列表/分组、日期导航、加载页、记录卡片、活动选择/计时、目标、安排工具栏、统计、设置、编辑 dialog / bottom sheet、计时 dock 和 snackbar。`expressive.css` 是集中表现层，放在既有布局 CSS 之后加载；不在各模块中复制一套业务或主题状态。旧设计文档的中性灰/冰蓝视觉描述在此试验分支由本文件替代，其领域要求继续适用。

## 动效、可达性与状态

仅改变原内容节点的位移和透明度，不 key/remount 页面。Expressive fast spatial 的 `linear()` 近似持续 420ms，fast effects 149ms。按下时的形状变化使用相同空间曲线；颜色仍为无回弹的短过渡。`prefers-reduced-motion` 下不执行页面空间动画，加载组件冻结在第一帧。支持系统高对比与键盘 focus-visible。

加载组件仅出现在实际 `snapshot.loaded=false` 且无错误时，不作为品牌装饰常驻，也不延迟加载以展示动画。失败时仍显示原有错误和恢复入口。组件自带 progressbar 语义；实际延迟加载测试检查形状路径变化、48px 大小及减弱动画策略。

2026-12-03 加载指示器统一使用无容器形式：移除 `contained` 的有色圆形底，只保留当前主题 primary 的变形图案，不增加外框或背景。启动前缓存的默认/自定义/系统浅深色也遵循相同规则；共享组件不保存额外配色状态。

原 `Modal` 继续负责焦点恢复、Escape、Android 返回和嵌套对话框。原 TaskComposer、DateNavigator、TaskCheck、TimerPanel、Settings 均保留状态与保存路径。表现层改造不能削弱并发检查、错误保留草稿、计时 ID、无头 API 或实体拖动的规则。

2026-12-03：共享 `.editor` 网格使用 `minmax(0, 1fr)`，标签和字段容器允许收缩，避免原生输入的 intrinsic width 撑开整份表单。记录起止时间在桌面弹窗上下排列，手机保留日期/时间摘要；内联新增标签单独设置宽度、内边距与边框，不能直接套用普通整行输入的尺寸。详见 `timelog-interface.md`；这些约束只修改表现，不改变时间精度、保存、API 或同步契约。

## 预览与验收

1. `npm run dev:web`，本机开发入口 `http://127.0.0.1:5178/`。
2. 本机 `PLAYWRIGHT_BROWSERS_PATH="$PWD/.local/playwright" npm run preview:material`。使用 `tests/fixtures/material-preview.ts` 的固定日期与合成数据，在私有浏览器 context 生成桌面/手机、浅/深色 32 张图（含目标进行/完成及标题/介绍编辑器），保存在忽略目录 `.local/preview/material-expressive/`。不读安装中的 profile，不连中心，不在应用中加入 demo 持久化入口。
3. `npm run check`、`npm test`、`PLAYWRIGHT_BROWSERS_PATH="$PWD/.local/playwright" npx playwright test tests/e2e/material-expressive.spec.ts tests/e2e/desktop.spec.ts tests/e2e/phone.spec.ts tests/e2e/usage-settings.spec.ts tests/e2e/sync-settings.spec.ts`。

原 desktop regression 的截图也放入 `.local/preview/material-expressive/regression`，不再写旧版本号的 release 子目录。测试只验证浏览器预览，不能代替实际 Android / Electron / 三端打包与设备体验。Pixel 主体设计已由用户确认并合入 main。本轮修复已获部署授权，候选版本为客户端 0.5.22 / Server 0.2.19，实际交付结果以当月日志为准。
