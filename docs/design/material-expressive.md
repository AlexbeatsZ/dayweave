## 2026-12-09 控件比例与自动时间线（源码待审阅）

沿用既有Pixel/M3字体、语义配色与主导航。活动图标26→22px，外层占位桌面62→44px/手机54→40px，活动卡片与间距同步收敛；FloatingAdd加号26→22px，点击热区和FAB尺寸保持。任务计时图标19→17px并去掉常驻色圆底，保留44px点击区域。手机仍四列，桌面自适应列宽，不通过裁切压缩。

自动时间线仍由usage.css持有布局和设备色标记；通用Material卡片规则不覆盖usage-block。多时段选择复用TaskComposer的同一日期草稿，预设与范围使用共享Modal，不增加第二套页面状态。复用代码前必须重新审查设计文档，不能直接复制其他项目业务规则。截图为隔离示例，未授权前不打包、发布或安装。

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

采用产品工作区布局：左侧导航 → 当前范围分类 → 右侧当前业务页面。桌面主标题 36/44，正文 14/20 和任务标题 16/24；手机标题 24，中文跟随平台字形。桌面默认侧栏 280px，701–1100px 压到 232px，右侧填充 24–64px；700px 以下显示底部五入口：待办、记录、目标、安排、统计。断点前后保持同一页面树、timer、草稿与 tab owner，不按设备复制前端。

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
