import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, Empty, Input, InputNumber, Progress, Select, Space, Switch, Table, Tag, Typography, message } from 'antd'
import type { TableColumnsType } from 'antd'
import { CheckOutlined, ReloadOutlined, SendOutlined, StopOutlined } from '@ant-design/icons'
import type { VideoAttemptDecisionRequest, VideoAttemptRead, VideoAttemptsTaskRequest } from '../../../../services/generated'
import { FilmService } from '../../../../services/generated'

type ReferenceMode = VideoAttemptsTaskRequest['reference_mode']
type VideoRatio = VideoAttemptsTaskRequest['ratio']
type AttemptDecision = VideoAttemptDecisionRequest['status']

type ChapterShotVideoAttemptWorkbenchProps = {
  shotId: string
  onShotRefresh?: () => Promise<unknown>
}

const REFERENCE_MODE_OPTIONS: Array<{ value: ReferenceMode; label: string }> = [
  { value: 'text_only', label: 'text_only' },
  { value: 'first', label: 'first' },
  { value: 'last', label: 'last' },
  { value: 'key', label: 'key' },
  { value: 'first_last', label: 'first_last' },
  { value: 'first_last_key', label: 'first_last_key' },
]

const RATIO_OPTIONS: Array<{ value: VideoRatio; label: string }> = [
  { value: '9:16', label: '9:16' },
  { value: '16:9', label: '16:9' },
  { value: '1:1', label: '1:1' },
]

const TERMINAL_TASK_STATUSES = new Set(['success', 'failed', 'cancelled', 'canceled'])

/** 将任务进度规整为 Ant Design Progress 可稳定渲染的百分比。 */
function toProgressPercent(progress: number | null | undefined): number {
  if (typeof progress !== 'number' || Number.isNaN(progress)) return 0
  if (progress <= 1) return Math.round(Math.max(0, Math.min(1, progress)) * 100)
  return Math.round(Math.max(0, Math.min(100, progress)))
}

/** 按运行状态判断是否需要短轮询，保证新建尝试后列表能自动推进。 */
function isRunningAttempt(attempt: VideoAttemptRead): boolean {
  return !TERMINAL_TASK_STATUSES.has(attempt.status.toLowerCase())
}

/** 将后端选择状态映射成明确的操作员视觉反馈。 */
function getLinkStatusTag(status: string): { color: string; label: string } {
  if (status === 'accepted') return { color: 'green', label: 'accepted' }
  if (status === 'rejected') return { color: 'red', label: 'rejected' }
  return { color: 'default', label: 'todo' }
}

/** 单镜头视频抽卡工作台：创建候选视频尝试，并允许操作员采用或拒绝具体结果。 */
export function ChapterShotVideoAttemptWorkbench({
  shotId,
  onShotRefresh,
}: ChapterShotVideoAttemptWorkbenchProps) {
  const [referenceMode, setReferenceMode] = useState<ReferenceMode>('text_only')
  const [ratio, setRatio] = useState<VideoRatio>('9:16')
  const [prompt, setPrompt] = useState('')
  const [attemptsCount, setAttemptsCount] = useState(4)
  const [autoApplySelected, setAutoApplySelected] = useState(false)
  const [attempts, setAttempts] = useState<VideoAttemptRead[]>([])
  const [loading, setLoading] = useState(false)
  const [creating, setCreating] = useState(false)
  const [decisionLoadingByTaskId, setDecisionLoadingByTaskId] = useState<Record<string, boolean>>({})

  const hasRunningAttempts = useMemo(() => attempts.some(isRunningAttempt), [attempts])

  const refreshShotQuietly = useCallback(async () => {
    if (!onShotRefresh) return
    try {
      await onShotRefresh()
    } catch {
      // 页面级刷新失败不阻断抽卡工作台自己的状态回读。
    }
  }, [onShotRefresh])

  const loadAttempts = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!shotId) return
      if (!options?.silent) setLoading(true)
      try {
        const res = await FilmService.listVideoAttemptTasksApiV1FilmTasksVideoAttemptsShotIdGet({ shotId })
        setAttempts(res.data ?? [])
      } catch {
        if (!options?.silent) message.error('视频尝试列表加载失败')
      } finally {
        if (!options?.silent) setLoading(false)
      }
    },
    [shotId],
  )

  useEffect(() => {
    void loadAttempts()
  }, [loadAttempts])

  useEffect(() => {
    if (!hasRunningAttempts) return
    const timer = window.setInterval(() => {
      void loadAttempts({ silent: true })
    }, 5000)
    return () => window.clearInterval(timer)
  }, [hasRunningAttempts, loadAttempts])

  const createAttempts = useCallback(async () => {
    const trimmedPrompt = prompt.trim()
    if (referenceMode === 'text_only' && !trimmedPrompt) {
      message.warning('text_only 模式需要填写提示词')
      return
    }
    setCreating(true)
    try {
      const res = await FilmService.createVideoAttemptTasksApiV1FilmTasksVideoAttemptsPost({
        requestBody: {
          shot_id: shotId,
          reference_mode: referenceMode,
          ratio,
          prompt: trimmedPrompt ? trimmedPrompt : null,
          attempts_count: attemptsCount,
          auto_apply_selected: autoApplySelected,
        },
      })
      const createdCount = res.data?.task_ids?.length ?? attemptsCount
      message.success(`已创建 ${createdCount} 个视频尝试任务`)
      await loadAttempts({ silent: true })
      await refreshShotQuietly()
    } catch {
      message.error('创建视频尝试失败')
    } finally {
      setCreating(false)
    }
  }, [attemptsCount, autoApplySelected, loadAttempts, prompt, ratio, referenceMode, refreshShotQuietly, shotId])

  const decideAttempt = useCallback(
    async (attempt: VideoAttemptRead, status: AttemptDecision) => {
      if (status === 'accepted' && !attempt.file_id) {
        message.warning('该尝试还没有生成文件，不能采用')
        return
      }
      setDecisionLoadingByTaskId((prev) => ({ ...prev, [attempt.task_id]: true }))
      try {
        await FilmService.decideVideoAttemptTaskApiV1FilmTasksVideoAttemptsTaskIdDecisionPost({
          taskId: attempt.task_id,
          requestBody: { status },
        })
        message.success(status === 'accepted' ? '已采用该视频尝试' : '已拒绝该视频尝试')
        await loadAttempts({ silent: true })
        await refreshShotQuietly()
      } catch {
        message.error(status === 'accepted' ? '采用失败' : '拒绝失败')
      } finally {
        setDecisionLoadingByTaskId((prev) => ({ ...prev, [attempt.task_id]: false }))
      }
    },
    [loadAttempts, refreshShotQuietly],
  )

  const columns: TableColumnsType<VideoAttemptRead> = useMemo(
    () => [
      {
        title: '序号',
        width: 84,
        render: (_, record) => (
          <span className="font-medium">
            {record.attempt_index ?? '-'}
            {record.attempt_count ? <span className="text-slate-400">/{record.attempt_count}</span> : null}
          </span>
        ),
      },
      {
        title: '任务状态',
        width: 180,
        render: (_, record) => (
          <div className="space-y-1">
            <Tag color={isRunningAttempt(record) ? 'processing' : record.status === 'success' ? 'green' : 'default'}>
              {record.status}
            </Tag>
            <Progress percent={toProgressPercent(record.progress)} size="small" />
          </div>
        ),
      },
      {
        title: '选择状态',
        width: 120,
        render: (_, record) => {
          const meta = getLinkStatusTag(record.link_status)
          return <Tag color={meta.color}>{meta.label}</Tag>
        },
      },
      {
        title: 'file_id',
        dataIndex: 'file_id',
        ellipsis: true,
        render: (fileId: VideoAttemptRead['file_id']) => (
          fileId ? <Typography.Text copyable>{fileId}</Typography.Text> : <span className="text-slate-400">未生成</span>
        ),
      },
      {
        title: '错误',
        dataIndex: 'error',
        ellipsis: true,
        render: (error: VideoAttemptRead['error']) => (
          error ? <Typography.Text type="danger">{error}</Typography.Text> : <span className="text-slate-400">-</span>
        ),
      },
      {
        title: '操作',
        width: 170,
        fixed: 'right',
        render: (_, record) => {
          const decisionLoading = !!decisionLoadingByTaskId[record.task_id]
          const acceptedDisabled = !record.file_id || record.link_status === 'accepted'
          return (
            <Space size={6}>
              <Button
                size="small"
                type="primary"
                icon={<CheckOutlined />}
                loading={decisionLoading}
                disabled={acceptedDisabled}
                onClick={() => void decideAttempt(record, 'accepted')}
              >
                采用
              </Button>
              <Button
                size="small"
                danger
                icon={<StopOutlined />}
                loading={decisionLoading}
                disabled={record.link_status === 'rejected'}
                onClick={() => void decideAttempt(record, 'rejected')}
              >
                拒绝
              </Button>
            </Space>
          )
        },
      },
    ],
    [decideAttempt, decisionLoadingByTaskId],
  )

  return (
    <div className="rounded-2xl border border-slate-200 bg-white px-4 py-4 shadow-sm space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-medium text-slate-900">视频抽卡工作台</div>
          <div className="mt-1 text-[11px] text-slate-500">
            为当前镜头批量创建视频尝试，生成完成后从候选中采用一个写回镜头视频。
          </div>
        </div>
        <Button
          size="small"
          icon={<ReloadOutlined />}
          loading={loading}
          onClick={() => void loadAttempts()}
        >
          刷新列表
        </Button>
      </div>

      <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-3">
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-6">
          <div className="lg:col-span-2">
            <div className="mb-1 text-xs text-gray-600">reference_mode</div>
            <Select
              value={referenceMode}
              onChange={setReferenceMode}
              options={REFERENCE_MODE_OPTIONS}
              className="w-full"
            />
          </div>
          <div>
            <div className="mb-1 text-xs text-gray-600">ratio</div>
            <Select value={ratio} onChange={setRatio} options={RATIO_OPTIONS} className="w-full" />
          </div>
          <div>
            <div className="mb-1 text-xs text-gray-600">attempts_count</div>
            <InputNumber
              min={1}
              max={8}
              value={attemptsCount}
              onChange={(value) => setAttemptsCount(typeof value === 'number' ? value : 1)}
              className="w-full"
            />
          </div>
          <div>
            <div className="mb-1 text-xs text-gray-600">auto_apply_selected</div>
            <Switch checked={autoApplySelected} onChange={setAutoApplySelected} />
          </div>
          <div className="flex items-end">
            <Button
              type="primary"
              icon={<SendOutlined />}
              loading={creating}
              block
              onClick={() => void createAttempts()}
            >
              创建尝试
            </Button>
          </div>
          <div className="lg:col-span-6">
            <div className="mb-1 text-xs text-gray-600">prompt</div>
            <Input.TextArea
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              autoSize={{ minRows: 3, maxRows: 8 }}
              placeholder="text_only 模式建议填写完整视频提示词；其他模式可留空使用后端自动提示词。"
            />
          </div>
        </div>
      </div>

      <Table<VideoAttemptRead>
        size="small"
        rowKey="task_id"
        columns={columns}
        dataSource={attempts}
        loading={loading}
        pagination={false}
        scroll={{ x: 900 }}
        locale={{ emptyText: <Empty description="暂无视频尝试" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
      />
    </div>
  )
}
