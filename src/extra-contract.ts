const result = {
  description: '成功，返回 data 和 revision。时间为 UTC epoch 毫秒，课程墙上时间按课程时区。',
};
const input = (schema: unknown) => ({
  required: true,
  content: { 'application/json': { schema } },
});
const op = (summary: string, schema?: unknown) => ({
  summary,
  responses: {
    200: result,
    400: { description: '输入无效' },
    404: { description: '对象或关联任务不存在' },
    409: {
      description: '版本或操作冲突。error.reason=TIME_OVERLAP 表示新增时间占用重叠，请调整区间。',
    },
    428: { description: '实体编辑缺少 expectedUpdatedAt' },
  },
  ...(schema ? { requestBody: input(schema) } : {}),
});
const free = { type: 'object', additionalProperties: true };
const goalInput = {
  ...free,
  properties: {
    name: { type: 'string', minLength: 1, maxLength: 80 },
    kind: {
      type: 'string',
      enum: ['time', 'tasks', 'manual', 'behaviorRule', 'script', 'experience'],
    },
    group: { type: 'string', nullable: true, maxLength: 80 },
    period: { type: 'string', enum: ['day', 'week'], description: '经验没有周期，不填写此字段' },
    description: {
      type: 'string',
      maxLength: 10000,
      description: '所有目标的介绍/具体内容，与简短 name 标题分开；经验不参与判定',
    },
    archived: { type: 'boolean', description: 'true 进入完成视图，false 恢复进行；省略保留现状' },
    expectedUpdatedAt: { type: 'number', description: 'PATCH 必填，旧版本返回 409' },
  },
};
const id = [{ in: 'path', name: 'id', required: true, schema: { type: 'string' } }];
const taskLink = {
  type: ['string', 'null'],
  minLength: 1,
  maxLength: 100,
  description:
    '完整任务 ID；可关联已完成任务，不存在返回404，已删除返回409。null解除，编辑时省略保留。读取未绑定时省略taskId；任务详情用 GET /tasks/{id}。',
};
const recordProperties = {
  activityId: { type: 'string' },
  taskId: taskLink,
  note: { type: 'string' },
  tags: { type: 'array', items: { type: 'string' } },
  spans: {
    type: 'array',
    minItems: 1,
    description: '有效片段，按起点有序且不重叠；间隔是暂停，不能改成首尾连续区间',
    items: {
      type: 'object',
      required: ['start', 'end'],
      properties: { start: { type: 'number' }, end: { type: 'number' } },
      additionalProperties: false,
    },
  },
};
export const extraPaths: Record<string, unknown> = {
  '/sync/status': { get: op('同步状态与已配对设备，不返回密钥') },
  '/sync/invite': { post: op('在已开启的中心生成单次五分钟配对邀请；邀请含密钥') },
  '/sync/hub': { post: op('开启本机局域网同步中心') },
  '/sync/now': { post: op('立即同步本机修改') },
  '/timelog/scripts': {
    get: op('读取脚本库'),
    post: op('新建或导入脚本，name/code 和可选 id/order', free),
  },
  '/timelog/scripts/{id}': {
    get: { ...op('读取原脚本'), parameters: id },
    patch: { ...op('修改脚本，expectedUpdatedAt 必填', free), parameters: id },
    delete: { ...op('删除未被目标引用的脚本，expectedUpdatedAt 必填', free), parameters: id },
  },
  '/timelog/scripts/inspect': {
    post: op('用原 QuickJS 引擎检查代码和参数元数据', {
      type: 'object',
      required: ['code'],
      properties: { code: { type: 'string', maxLength: 200000 } },
    }),
  },
  '/timelog/scripts/test': {
    post: op('用原 QuickJS 引擎、当前业务数据和自动记录试运行，仅读取', {
      type: 'object',
      required: ['code', 'date'],
      properties: {
        code: { type: 'string', maxLength: 200000 },
        date: { type: 'string', format: 'date' },
        period: { type: 'string', enum: ['day', 'week'], default: 'day' },
        params: free,
      },
    }),
  },
  '/timelog/goals/{id}/count': {
    post: {
      ...op('行为触发/执行计数及撤销，复用客户端当天回顾动作', {
        type: 'object',
        required: ['expectedUpdatedAt', 'counter'],
        additionalProperties: false,
        properties: {
          expectedUpdatedAt: { type: ['number', 'null'] },
          counter: { type: 'string', enum: ['trigger', 'action'] },
          step: { type: 'integer', enum: [1, -1], default: 1 },
        },
      }),
      parameters: [
        ...id,
        { in: 'query', name: 'date', schema: { type: 'string', format: 'date' } },
      ],
    },
  },
  '/time-records': {
    get: op('统一时间记录；endAt=null 表示未结束，plannedEndAt 为倒计时截止；最近 1000 条'),
    post: op('只给 startAt 即正向计时；未来 endAt 开始倒计时；过去 endAt 创建结束记录', {
      type: 'object',
      required: ['startAt'],
      properties: {
        startAt: { type: 'number', description: 'UTC epoch 毫秒' },
        endAt: {
          type: ['number', 'null'],
          description: '未来时刻设为 plannedEndAt；null/缺省正向计时，过去时刻保存历史记录',
        },
        activityId: { type: 'string' },
        taskId: { ...taskLink, type: 'string' },
        note: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
      },
      additionalProperties: false,
    }),
  },
  '/time-records/{id}/stop': {
    parameters: id,
    post: op('给原 ID 补结束时间；不创建另一条记录', {
      type: 'object',
      properties: { endAt: { type: 'number' } },
      additionalProperties: false,
    }),
  },
  '/context': {
    get: op(
      'AI 决策上下文：业务日与日界线、今天任务和计划分组、目标的本期与上期状态、活动计时、当前和下一节课以及未来七天课程',
    ),
  },
  '/tasks/{id}/track': {
    parameters: id,
    post: op('从任务开始正向计时，与现有时间线共用计时器', {
      type: 'object',
      properties: {
        activityId: {
          type: 'string',
          description: '当前活动 ID。没有清单绑定且有多个可用活动时必填。',
        },
      },
    }),
  },
  '/schedule': {
    get: op('读取学期、周课程、日历课程及例外日期'),
    patch: op('设置学期与课程时区', {
      type: 'object',
      properties: {
        semesterStart: { type: 'string', format: 'date' },
        totalWeeks: { type: 'integer', minimum: 1, maximum: 60 },
        timeZone: { type: 'string', example: 'Asia/Shanghai' },
        displayDays: {
          type: ['string', 'integer'],
          enum: ['auto', 5, 7],
          description: 'auto 按整学期周末课程决定 5/7 天；5/7 固定列数',
        },
        holidays: { type: 'array', items: { type: 'string', format: 'date' } },
        periods: {
          type: 'array',
          minItems: 1,
          maxItems: 30,
          items: {
            type: 'object',
            required: ['start', 'end', 'section'],
            additionalProperties: false,
            properties: {
              start: { type: 'string', example: '08:00' },
              end: { type: 'string', example: '08:45' },
              section: { type: 'string', enum: ['morning', 'afternoon', 'evening'] },
            },
          },
        },
      },
    }),
  },
  '/schedule/next': { get: op('当前课程和下一节课，使用真实时刻比较') },
  '/schedule/occurrences': {
    get: {
      ...op('展开课程实例'),
      parameters: [
        { in: 'query', name: 'from', schema: { type: 'number' } },
        { in: 'query', name: 'until', schema: { type: 'number' } },
      ],
    },
  },
  '/schedule/import': {
    post: op('预览或合并 CSV、JSON、ICS（默认 preview=true）', {
      type: 'object',
      required: ['content', 'name'],
      properties: {
        content: { type: 'string' },
        name: { type: 'string' },
        preview: { type: 'boolean', default: true },
      },
    }),
  },
  '/schedule/courses': {
    post: op('新建周课程：name weekday start end weeks location teacher color excludedDates', free),
  },
  '/schedule/courses/{id}': {
    parameters: id,
    patch: op('修改周课程', free),
    delete: op('删除周课程'),
  },
  '/schedule/events': {
    get: op('读取单次或 ICS 导入的课程实例'),
    post: op('新建单次课程：name courseId start end timeZone location teacher color', free),
  },
  '/schedule/events/{id}': {
    parameters: id,
    patch: op('修改单次课程实例', free),
    delete: op('删除单次课程实例'),
  },
  '/timelog/activities': { get: op('读取当前可用活动'), post: op('创建活动', free) },
  '/timelog/activities/{id}': {
    parameters: id,
    get: op('读取活动'),
    patch: op('更新活动，需 expectedUpdatedAt', free),
    delete: op('删除活动及其目标；历史记录保留；需 expectedUpdatedAt', free),
  },
  '/timelog/records': {
    get: {
      ...op(
        '读取原始记录及真实 taskId；date/activityId/taskId/q/offset/limit/includeDeleted 可组合',
      ),
      parameters: [
        ...['date', 'activityId', 'taskId', 'q'].map((name) => ({
          in: 'query',
          name,
          schema: { type: 'string' },
        })),
        { in: 'query', name: 'offset', schema: { type: 'integer', minimum: 0, default: 0 } },
        {
          in: 'query',
          name: 'limit',
          schema: { type: 'integer', minimum: 1, maximum: 500, default: 100 },
        },
        { in: 'query', name: 'includeDeleted', schema: { type: 'boolean', default: false } },
      ],
    },
    post: {
      ...op('创建已结束记录，可同时关联任务；不改变当前计时', {
        type: 'object',
        required: ['activityId', 'spans'],
        properties: { ...recordProperties, id: { type: 'string' } },
      }),
      responses: { ...op('').responses, 201: result },
    },
  },
  '/timelog/records/{id}': {
    parameters: id,
    get: op('读取原始记录、taskId 和 updatedAt；用 GET /tasks/{taskId} 核对关联任务详情'),
    patch: op(
      '修改记录，需 expectedUpdatedAt；纯关联只发送 expectedUpdatedAt+taskId，其余字段省略保留',
      {
        type: 'object',
        required: ['expectedUpdatedAt'],
        properties: {
          ...recordProperties,
          expectedUpdatedAt: { type: 'number' },
          restore: { type: 'boolean' },
        },
      },
    ),
    delete: op('软删除记录，需 expectedUpdatedAt', free),
  },
  '/timelog/records/{id}/fill': {
    parameters: id,
    post: op('填充相邻空档，需 date direction spanIndex expectedUpdatedAt', free),
  },
  '/timelog/timer': { get: op('当前计时：plannedEndAt 非空为倒计时；elapsedMs 为有效时长') },
  '/timelog/timer/start': {
    post: op('开始同一活动计时器，可指定开始及未来结束时刻', {
      type: 'object',
      required: ['activityId'],
      properties: {
        activityId: { type: 'string' },
        note: { type: 'string' },
        startAt: { type: 'number', description: 'UTC epoch 毫秒，不晚于现在' },
        fromPreviousRecord: {
          type: 'boolean',
          description: '从上一条记录末尾开始；不能与 startAt 同用',
        },
        endAt: { type: ['number', 'null'], description: '未来 UTC epoch 毫秒；null/缺省正向计时' },
        taskId: { ...taskLink, type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
      },
      additionalProperties: false,
    }),
  },
  '/timelog/timer/configure': {
    post: op(
      '调整运行或暂停中的原计时；纯关联仅发送 timerId+taskId 并携带 If-Match，可比较完整 timer 快照；无活动/ID不匹配/已经到期返回409',
      {
        type: 'object',
        required: ['timerId'],
        properties: {
          timerId: { type: 'string' },
          startAt: { type: 'number' },
          fromPreviousRecord: { type: 'boolean' },
          endAt: {
            type: ['number', 'null'],
            description: '未来 UTC epoch 截止；null 清除截止并转正向计时',
          },
          taskId: taskLink,
          note: { type: 'string' },
          tags: { type: 'array', items: { type: 'string' } },
        },
        additionalProperties: false,
      },
    ),
  },
  '/timelog/timer/next': {
    post: op('结束当前计时并从同一时刻开始下一个活动', {
      type: 'object',
      required: ['timerId', 'activityId'],
      properties: { timerId: { type: 'string' }, activityId: { type: 'string' } },
      additionalProperties: false,
    }),
  },
  ...Object.fromEntries(
    ['pause', 'resume', 'stop', 'cancel'].map((action) => [
      '/timelog/timer/' + action,
      {
        post: op('计时操作，需匹配 timerId；倒计时暂停后继续会顺延截止时刻', free),
      },
    ]),
  ),
  '/timelog/settings': {
    get: op('读取记录偏好与倒计时预设 timerPresets（分钟）'),
    patch: op('替换倒计时预设；设置同步到已配对设备', {
      type: 'object',
      required: ['expectedUpdatedAt', 'timerPresets'],
      properties: {
        expectedUpdatedAt: { type: 'number' },
        timerPresets: {
          type: 'array',
          maxItems: 30,
          items: { type: 'integer', minimum: 1, maximum: 10080 },
        },
      },
      additionalProperties: false,
    }),
  },
  '/timelog/timeline': { get: op('按日程时区展开时间线，date=YYYY-MM-DD') },
  '/timelog/stats': { get: op('记录统计，date=YYYY-MM-DD') },
  '/timelog/goals': {
    get: {
      ...op('读取目标；经验的 periodKey/progress/target/met 为 null，不参与判定'),
      parameters: [
        {
          in: 'query',
          name: 'status',
          schema: { type: 'string', enum: ['all', 'active', 'completed'], default: 'all' },
          description: 'active 为进行，completed 为已归档；归档与当期达标独立',
        },
      ],
    },
    post: op('创建目标；kind=experience 保存标题 name 和介绍 description，无周期及判定', goalInput),
  },
  '/timelog/goals/{id}': {
    parameters: id,
    get: op('读取目标，行为规则按 date 返回 review 或 null'),
    patch: op('更新/归档/恢复目标，需 expectedUpdatedAt；archived 省略保留现状', goalInput),
    delete: op('删除目标，需 expectedUpdatedAt', free),
  },
  '/timelog/backup': { get: op('导出兼容 Open Timelog 的备份') },
};
