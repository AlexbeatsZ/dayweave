import { z } from 'zod';
import { extraPaths } from './extra-contract.js';
import {
  dateSchema,
  taskSchema,
  listSchema,
  maxSubtasks,
  planGroupSchema,
  stateFields,
  subtaskSchema,
} from './model.js';
import { eventInputSchema, eventChangesSchema, recurrenceInputSchema } from './event-contract.js';
import { calendarEventSchema } from './event-model.js';
import {
  usageEventSchema,
  usagePageSchema,
  usageQuerySchema,
  usageSettingsSchema,
} from './usage/domain.js';

/** An API failure with its HTTP status; every route reports errors through it. */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export function fail(status: number, message: string): never {
  throw new ApiError(status, message);
}
export const taskInputSchema = taskSchema
  .pick({
    title: true,
    notes: true,
    estimatedMinutes: true,
    actualMinutes: true,
    difficulty: true,
    listId: true,
    dates: true,
    tags: true,
    subtasks: true,
    pinned: true,
    order: true,
  })
  .partial()
  .required({ title: true })
  .extend({
    id: taskSchema.shape.id
      .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-(0|[1-9]\d*)$/i)
      .refine((value) => Number.isSafeInteger(Number(value.slice(value.lastIndexOf('-') + 1))))
      .optional(),
    subtasks: z
      .array(subtaskSchema.pick({ id: true, title: true, done: true }))
      .max(maxSubtasks)
      .optional(),
  })
  .strict();
export const taskPatchSchema = taskInputSchema
  .omit({ id: true })
  .partial()
  .extend({
    difficulty: taskSchema.shape.difficulty.removeDefault().optional(),
  })
  .strict();
export const taskPatchScopeSchema = z.enum(['single', 'all']).default('single');
export const repeatInputSchema = z
  .object({
    cron: z.string().min(9).max(120),
    dateOffsets: z.array(z.number().int().min(0).max(365)).min(1).max(366),
  })
  .strict();
export const generationWindowInputSchema = z
  .object({ through: dateSchema.meta({ format: 'date' }) })
  .strict();
export const subtaskInputSchema = subtaskSchema
  .pick({ title: true, done: true })
  .partial()
  .extend({
    id: z.string().min(1).max(100).optional(),
    planGroupId: z.string().min(1).max(100).nullable().optional(),
  })
  .strict();
export const completionInputSchema = z
  .object({ planGroupId: z.string().min(1).max(100).nullable().optional() })
  .strict();
export const planGroupInputSchema = planGroupSchema
  .pick({
    date: true,
    title: true,
    minutes: true,
    from: true,
    until: true,
    note: true,
    order: true,
  })
  .partial()
  .required({ date: true, title: true })
  .strict();
export const planGroupPatchSchema = planGroupInputSchema.omit({ date: true }).partial().strict();
export const listInputSchema = listSchema
  .omit({ id: true })
  .partial()
  .required({ name: true })
  .strict();
export const settingsPatchSchema = stateFields.shape.settings
  .omit({ focusMinutes: true, breakMinutes: true })
  .extend({ timeZone: stateFields.shape.settings.shape.timeZone.removeDefault() })
  .partial()
  .strict();

const json = (schema: z.ZodType) =>
  z.toJSONSchema(schema, { target: 'openapi-3.0', unrepresentable: 'any', io: 'output' });
const response = {
  description: '成功。JSON 包含 data 与 revision；ETag 可用于后续 If-Match。',
  content: {
    'application/json': {
      schema: {
        type: 'object',
        required: ['data', 'revision'],
        properties: { data: {}, revision: { type: 'string' } },
      },
    },
  },
  headers: { ETag: { schema: { type: 'string' }, description: '当前会话中的状态版本' } },
};
function operation(
  summary: string,
  schema?: z.ZodType,
  pathId: boolean | string[] = false,
  output?: z.ZodType,
) {
  return {
    summary,
    ...(pathId
      ? {
          parameters: (pathId === true ? ['id'] : pathId).map((name) => ({
            in: 'path',
            name,
            required: true,
            schema: { type: 'string' },
          })),
        }
      : {}),
    ...(schema
      ? {
          requestBody: {
            required: true,
            content: { 'application/json': { schema: json(schema) } },
          },
        }
      : {}),
    responses: {
      '200': output
        ? {
            ...response,
            content: {
              'application/json': {
                schema: {
                  ...response.content['application/json'].schema,
                  properties: { data: json(output), revision: { type: 'string' } },
                },
              },
            },
          }
        : response,
      '400': { description: '参数或 JSON 无效' },
      '401': { description: '缺少或错误的 Bearer 令牌' },
      '403': { description: '拒绝跨站或非本机请求' },
      '404': { description: '未找到对象' },
      '409': {
        description: '版本或操作冲突。error.reason=TIME_OVERLAP 表示新增时间占用重叠，请调整区间。',
      },
    },
  };
}
const taskPatchOperation = operation(
  '更新本次任务，或经确认修改系列属性',
  taskPatchSchema,
  true,
  taskSchema,
);
const generationWindowOperation = operation(
  '请求中心扩展 Cron、日历规则（RRULE）待办和日程的生成窗口',
  generationWindowInputSchema,
);
export const openapi = {
  openapi: '3.0.3',
  info: {
    title: 'Dayweave AI API',
    version: '2.14.0',
    description:
      '时织 Windows/macOS 本机接口。应用运行时可用；实际地址与令牌见设置或用户数据目录 api.json。默认不对局域网开放。所有写入先持久化再通知界面；DELETE 任务为软删除。',
  },
  servers: [
    {
      url: 'http://127.0.0.1:49731/api/v1',
      description: '默认地址；被占用时使用 api.json 的实际地址',
    },
  ],
  security: [{ bearerAuth: [] }],
  components: {
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer' } },
    parameters: {
      IfMatch: {
        in: 'header',
        name: 'If-Match',
        required: false,
        schema: { type: 'string' },
        description: '可选的 ETag；过期时返回 409，避免盲目覆盖其他修改。',
      },
    },
    schemas: {
      Task: json(taskSchema),
      Event: json(calendarEventSchema),
      List: json(listSchema),
      PlanGroup: json(planGroupSchema),
      State: json(stateFields),
    },
  },
  paths: {
    ...extraPaths,
    '/sync/discover': { get: operation('发现局域网中心') },
    '/sync/pair': {
      post: operation(
        '通过原配对流程连接中心',
        z.object({ invitation: z.string().min(1), endpoint: z.string().optional() }).strict(),
      ),
    },
    '/sync/disconnect': { post: operation('通过原流程断开同步') },
    '/sync/endpoint': {
      patch: operation('设置中心入口', z.object({ endpoint: z.string().min(1) }).strict()),
    },
    '/sync/ensure-tasks': {
      post: { ...generationWindowOperation },
    },
    '/server/status': { get: operation('读取无头服务器进程、profile、同步与采集状态') },
    '/server/storage': {
      get: operation('查询正式数据、同步历史、恢复备份、升级回滚和可回收空间'),
      post: operation('执行恢复备份或清理，必须显式指定 action=backup|cleanup 和 dryRun 布尔值'),
    },
    '/server/shutdown': { post: operation('停止无头服务器，响应发出后关闭原 Runtime') },
    '/sync/status': { get: operation('读取同步角色、连接和待处理状态') },
    '/sync/invite': { post: operation('创建同步配对邀请') },
    '/sync/hub': { post: operation('启用原同步中心') },
    '/sync/now': { post: operation('立即执行原同步流程') },
    '/sync/peers/{id}': {
      delete: {
        ...operation('撤销已配对设备'),
        parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string' } }],
      },
    },
    '/usage/status': { get: operation('读取自动记录设置、设备、采集与同步状态') },
    '/usage/query': {
      post: operation(
        '分页查询原始自动记录。inputState 缺省表示输入状态未知，foregroundOnly 表示仅前台观察。时间为 epoch 毫秒，next 作为后续 before',
        usageQuerySchema,
        false,
        usagePageSchema,
      ),
    },
    '/usage/settings': {
      get: operation('读取自动记录设置'),
      patch: operation('增量修改自动记录设置', usageSettingsSchema.partial().strict()),
    },
    '/usage/applications': { get: operation('读取已观察到的应用目录') },
    '/usage/import': {
      post: operation('通过原自动记录存储导入记录', usageEventSchema.array().max(100000)),
    },
    '/usage/sync': { post: operation('立即同步自动记录') },
    '/health': {
      get: operation(
        '检查应用状态与版本；capabilities.taskRecordLinks 支持任务/计时关联，timeOverlapProtection 表示写入时禁止新增时间占用重叠',
      ),
    },
    '/openapi.json': { get: operation('读取当前 OpenAPI 文档') },
    '/tasks': {
      get: {
        ...operation('按手动顺序列出任务'),
        parameters: [
          {
            in: 'query',
            name: 'view',
            schema: {
              type: 'string',
              default: 'all',
              description: 'all/today/upcoming/inbox/completed/trash 或 list:<id>、tag:<tag>',
            },
          },
          {
            in: 'query',
            name: 'date',
            schema: { type: 'string', format: 'date' },
            description: '精确业务日（today/upcoming）',
          },
          { in: 'query', name: 'q', schema: { type: 'string' } },
          {
            in: 'query',
            name: 'limit',
            schema: { type: 'integer', minimum: 1, maximum: 500, default: 100 },
          },
          { in: 'query', name: 'offset', schema: { type: 'integer', minimum: 0, default: 0 } },
        ],
      },
      post: operation(
        '创建任务；可指定随机UUID前缀+整数后缀的id，同ID（含已删除）返回409；完成用 /complete',
        taskInputSchema,
      ),
    },
    '/tasks/{id}': {
      get: operation('读取单个任务，含已完成和回收站状态', undefined, true),
      patch: {
        ...taskPatchOperation,
        description:
          '默认只更新目标实例。scope=all&confirm=true 在同一次事务中更新同前缀的未删除任务及已有重复模板。仅传播请求中相对目标原值有变化的 title、notes、estimatedMinutes、difficulty、listId、tags。其他可编辑字段只更新目标实例。响应返回该实例。',
        parameters: [
          ...(taskPatchOperation.parameters ?? []),
          {
            in: 'query',
            name: 'scope',
            schema: json(taskPatchScopeSchema),
            description: 'single 只改目标实例。all 包含同系列的独立修改以及重复模板。',
          },
          {
            in: 'query',
            name: 'confirm',
            schema: { type: 'boolean' },
            description: 'scope=all 时必须为 true，否则返回 400。',
          },
        ],
      },
      delete: operation('将任务移入回收站', undefined, true),
    },
    '/tasks/{id}/complete': {
      post: operation(
        '幂等完成任务及现存子任务；空子任务列表也可完成，完成时间由服务端本次操作生成，不接受回填',
        completionInputSchema,
        true,
      ),
    },
    '/tasks/{id}/reopen': { post: operation('重新打开已完成任务', completionInputSchema, true) },
    '/tasks/{id}/restore': { post: operation('从回收站恢复任务', undefined, true) },
    '/tasks/{id}/repeat': {
      put: operation('保存待办系列的五字段 Cron 与日期偏移，支持离线编辑', repeatInputSchema, true),
      delete: operation('停用该系列的 Cron，保留已生成实例和发生台账', undefined, true),
    },
    '/tasks/{id}/subtasks': {
      post: operation('按稳定 ID 增量新增子任务', subtaskInputSchema, true),
    },
    '/tasks/{id}/subtasks/{subtaskId}': {
      patch: operation('增量修改子任务标题或完成状态', subtaskInputSchema.omit({ id: true }), [
        'id',
        'subtaskId',
      ]),
      delete: operation('软删除子任务', undefined, ['id', 'subtaskId']),
    },
    '/repeat-rules': { get: operation('读取待办的 Cron 规则、模板与发生台账') },
    '/events': {
      get: operation('读取独立日程，支持 date 日期过滤'),
      post: operation('创建日程实例', eventInputSchema),
    },
    '/events/{id}': {
      get: operation('读取日程实例', undefined, true),
      patch: operation(
        '修改单次日程，scope=all&confirm=true 可显式批量修改系列属性',
        eventChangesSchema,
        true,
      ),
      delete: operation('取消日程并保留原始发生标识与排除记录', undefined, true),
    },
    '/events/{id}/recurrence': {
      put: operation(
        '配置同系列 RRULE、RDATE、EXDATE，保留已生成实例',
        recurrenceInputSchema,
        true,
      ),
      delete: operation('停止日程系列的后续生成', undefined, true),
    },
    '/tasks/{id}/recurrence': {
      put: operation(
        '保存待办系列的日历规则（RRULE、RDATE、EXDATE）与日期偏移，支持离线编辑',
        recurrenceInputSchema,
        true,
      ),
      delete: operation('停用该系列的日历规则，保留已生成实例和发生台账', undefined, true),
    },
    '/recurrences': { get: operation('读取待办和日程的日历规则（RRULE）、模板与发生台账') },
    '/arrangements/migration': { get: operation('读取课程迁移计数及无法确定语义的待核对任务') },
    '/repeat-rules/generate': {
      post: {
        ...generationWindowOperation,
        responses: {
          ...generationWindowOperation.responses,
          '503': { description: '未连接同步中心，或中心未能完成生成请求' },
        },
      },
    },
    '/plan-groups/presets': { get: operation('读取上午、下午、晚上预设时段的标题和具体范围') },
    '/plan-groups': {
      get: {
        ...operation('列出某个业务日的计划分组（默认今天），按顺序'),
        parameters: [{ in: 'query', name: 'date', schema: { type: 'string', format: 'date' } }],
      },
      post: operation('在某天的日计划中新建分组', planGroupInputSchema),
    },
    '/plan-groups/{id}': {
      patch: operation(
        '修改时段标题、开始/结束时刻、计划时长、备注或顺序',
        planGroupPatchSchema,
        true,
      ),
      delete: operation('删除分组；其中任务保留在当天、变为未分组', undefined, true),
    },
    '/lists': { get: operation('列出清单'), post: operation('创建清单', listInputSchema) },
    '/lists/{id}': {
      patch: operation('更新清单名称、颜色与排序', listInputSchema.partial(), true),
      delete: operation('删除清单并将任务移到默认清单', undefined, true),
    },
    '/settings': {
      get: operation('读取偏好'),
      patch: operation(
        '更新外观（theme 明暗、colorSource default/custom/system、themeColor #RRGGBB）、日程偏好与 ICS 日历订阅（calendarFeeds 整体替换）',
        settingsPatchSchema,
      ),
    },
    '/stats': { get: operation('读取近七天统计与累计值') },
    '/export': { get: operation('导出完整 v2 JSON 数据（不含 API 令牌）') },
    '/import': { post: operation('合并导入 v2 或迁移 v1 JSON 数据', stateFields) },
  },
};
for (const path of Object.values(openapi.paths))
  for (const [method, value] of Object.entries(path)) {
    if (method !== 'get') {
      const operation = value as { parameters?: unknown[] };
      operation.parameters = [
        ...(operation.parameters ?? []),
        { $ref: '#/components/parameters/IfMatch' },
      ];
    }
  }
