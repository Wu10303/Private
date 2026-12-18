import { useEffect, useMemo, useState } from 'react';
import {
  App,
  Button,
  Calendar,
  Card,
  Checkbox,
  Col,
  Empty,
  Popconfirm,
  Row,
  Segmented,
  Space,
  Table,
  Tooltip,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { Dayjs } from 'dayjs';
import dayjs from 'dayjs';
import {
  CalendarOutlined,
  CheckOutlined,
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  UnorderedListOutlined,
} from '@ant-design/icons';
import { useSearchParams } from 'react-router-dom';
import PageHeader from '../components/PageHeader';
import ScheduleFormModal from '../components/ScheduleFormModal';
import TaskFormModal from '../components/TaskFormModal';
import { PriorityTag, ColorTag as StatusTag } from '../components/Tags';
import { EmptyBlock, ErrorBlock, LoadingBlock } from '../components/DataState';
import { api } from '../api';
import { useInvalidateAll, usePublishes, useSchedules, useScripts, useTasks, useTopics } from '../api/hooks';
import { RELATED_TYPE_LABELS } from '../constants';
import { errorMessage, fmtDateTime, isTaskOverdue, todayStr } from '../utils/format';
import type { Schedule, Task } from '../types';

type TaskFilter = 'todo' | 'overdue' | 'today' | 'week' | 'done';

function timeRange(s: Schedule): string {
  if (s.start_time && s.end_time) return `${s.start_time}–${s.end_time}`;
  if (s.start_time) return s.start_time;
  if (s.end_time) return `–${s.end_time}`;
  return '全天';
}

export default function PlannerPage() {
  const { message } = App.useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const schedulesQ = useSchedules();
  const tasksQ = useTasks();
  const scriptsQ = useScripts();
  const topicsQ = useTopics();
  const publishesQ = usePublishes();
  const invalidate = useInvalidateAll();

  const [calendarValue, setCalendarValue] = useState<Dayjs>(dayjs());
  const [taskFilter, setTaskFilter] = useState<TaskFilter>('todo');
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<Schedule | null>(null);
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deletingScheduleId, setDeletingScheduleId] = useState<string | null>(null);
  const [deletingTaskId, setDeletingTaskId] = useState<string | null>(null);
  const [updatingScheduleId, setUpdatingScheduleId] = useState<string | null>(null);

  const schedules = schedulesQ.data ?? [];
  const tasks = tasksQ.data ?? [];
  const scripts = scriptsQ.data ?? [];
  const topics = topicsQ.data ?? [];
  const publishes = publishesQ.data ?? [];

  const newParam = searchParams.get('new');
  useEffect(() => {
    if (newParam !== '1') return;
    const next = new URLSearchParams(searchParams);
    next.delete('new');
    setSearchParams(next, { replace: true });
    setEditingSchedule(null);
    setScheduleModalOpen(true);
  }, [newParam, searchParams, setSearchParams]);

  const today = todayStr();

  const schedulesByDate = useMemo(() => {
    const map = new Map<string, Schedule[]>();
    schedules.forEach((s) => {
      const list = map.get(s.shoot_date) ?? [];
      list.push(s);
      map.set(s.shoot_date, list);
    });
    map.forEach((list) => {
      list.sort((a, b) => (a.start_time || '99:99').localeCompare(b.start_time || '99:99'));
    });
    return map;
  }, [schedules]);

  const monthKey = calendarValue.format('YYYY-MM');
  const monthSchedules = useMemo(
    () => schedules.filter((s) => s.shoot_date.startsWith(monthKey)),
    [schedules, monthKey],
  );

  const relatedLabel = (t: Task): string => {
    if (!t.related_type || !t.related_id) return '';
    const typeLabel = RELATED_TYPE_LABELS[t.related_type] ?? t.related_type;
    let name = t.related_id;
    if (t.related_type === 'topic') name = topics.find((x) => x.id === t.related_id)?.title ?? `${t.related_id}（已删除）`;
    else if (t.related_type === 'script') name = scripts.find((x) => x.id === t.related_id)?.title ?? `${t.related_id}（已删除）`;
    else if (t.related_type === 'schedule') {
      const s = schedules.find((x) => x.id === t.related_id);
      name = s ? `${s.shoot_date} ${s.title}` : `${t.related_id}（已删除）`;
    } else if (t.related_type === 'publish') {
      name = publishes.find((x) => x.id === t.related_id)?.title ?? `${t.related_id}（已删除）`;
    }
    return `${typeLabel}：${name}`;
  };

  const openCreateSchedule = (date?: string) => {
    setEditingSchedule(null);
    if (date) setCalendarValue(dayjs(date));
    setScheduleModalOpen(true);
  };

  const openEditSchedule = (s: Schedule) => {
    setEditingSchedule(s);
    setScheduleModalOpen(true);
  };

  const openCreateTask = () => {
    setEditingTask(null);
    setTaskModalOpen(true);
  };

  const openEditTask = (t: Task) => {
    setEditingTask(t);
    setTaskModalOpen(true);
  };

  const handleToggleTask = async (t: Task, checked: boolean) => {
    setTogglingId(t.id);
    try {
      await api.updateTaskStatus(t.id, checked ? '已完成' : '待办');
      invalidate();
      message.success(checked ? '待办已完成' : '已恢复为待办');
    } catch (err) {
      message.error(errorMessage(err));
    } finally {
      setTogglingId(null);
    }
  };

  const handleDeleteTask = async (t: Task) => {
    setDeletingTaskId(t.id);
    try {
      await api.deleteTask(t.id);
      invalidate();
      message.success('待办已删除');
    } catch (err) {
      message.error(errorMessage(err));
    } finally {
      setDeletingTaskId(null);
    }
  };

  const handleScheduleStatus = async (s: Schedule, status: Schedule['status']) => {
    setUpdatingScheduleId(s.id);
    try {
      await api.updateScheduleStatus(s.id, status);
      invalidate();
      message.success(status === '已拍摄' ? '已标记为已拍摄' : `排期状态已更新为「${status}」`);
    } catch (err) {
      message.error(errorMessage(err));
    } finally {
      setUpdatingScheduleId(null);
    }
  };

  const handleDeleteSchedule = async (s: Schedule) => {
    setDeletingScheduleId(s.id);
    try {
      await api.deleteSchedule(s.id);
      invalidate();
      message.success('排期已删除');
    } catch (err) {
      message.error(errorMessage(err));
    } finally {
      setDeletingScheduleId(null);
    }
  };

  const taskBuckets = useMemo(() => {
    const weekEnd = dayjs().add(6, 'day').format('YYYY-MM-DD');
    const overdue: Task[] = [];
    const todayTasks: Task[] = [];
    const weekTasks: Task[] = [];
    const laterTasks: Task[] = [];
    const doneTasks: Task[] = [];
    tasks.forEach((t) => {
      if (t.status === '已完成') {
        doneTasks.push(t);
        return;
      }
      if (!t.due_date) laterTasks.push(t);
      else if (t.due_date < today) overdue.push(t);
      else if (t.due_date === today) todayTasks.push(t);
      else if (t.due_date <= weekEnd) weekTasks.push(t);
      else laterTasks.push(t);
    });
    const byDue = (a: Task, b: Task) => (a.due_date || '9999-99-99').localeCompare(b.due_date || '9999-99-99');
    overdue.sort(byDue);
    todayTasks.sort(byDue);
    weekTasks.sort(byDue);
    laterTasks.sort(byDue);
    doneTasks.sort((a, b) => dayjs(b.completed_at || b.updated_at).valueOf() - dayjs(a.completed_at || a.updated_at).valueOf());
    return { overdue, today: todayTasks, week: weekTasks, later: laterTasks, done: doneTasks };
  }, [tasks, today]);

  const visibleGroups = useMemo(() => {
    const { overdue, today: td, week, later, done } = taskBuckets;
    if (taskFilter === 'overdue') return [{ key: 'overdue', label: '逾期', items: overdue, tone: 'danger' as const }];
    if (taskFilter === 'today') return [{ key: 'today', label: '今天', items: td, tone: 'normal' as const }];
    if (taskFilter === 'week') return [{ key: 'week', label: '未来 7 天', items: week, tone: 'normal' as const }];
    if (taskFilter === 'done') return [{ key: 'done', label: '已完成', items: done, tone: 'normal' as const }];
    return [
      { key: 'overdue', label: '逾期', items: overdue, tone: 'danger' as const },
      { key: 'today', label: '今天', items: td, tone: 'normal' as const },
      { key: 'week', label: '未来 7 天', items: week, tone: 'normal' as const },
      { key: 'later', label: '以后 / 无截止日期', items: later, tone: 'normal' as const },
    ];
  }, [taskBuckets, taskFilter]);

  const visibleTaskCount = visibleGroups.reduce((sum, g) => sum + g.items.length, 0);

  const scheduleColumns: ColumnsType<Schedule> = [
    {
      title: '日期',
      dataIndex: 'shoot_date',
      key: 'shoot_date',
      width: 108,
      render: (v: string) => (
        <div className="cell-main">
          <div className="cell-title">{dayjs(v).format('MM-DD')}</div>
          <div className="cell-sub">{dayjs(v).format('dddd')}</div>
        </div>
      ),
    },
    {
      title: '时间',
      key: 'time',
      width: 104,
      render: (_, s) => <span>{timeRange(s)}</span>,
    },
    {
      title: '排期 / 地点',
      key: 'title',
      render: (_, s) => (
        <div className="cell-main">
          <div className="cell-title">{s.title}</div>
          <div className="cell-sub">{[s.location, s.script_title ? `脚本：${s.script_title}` : ''].filter(Boolean).join(' · ') || '—'}</div>
        </div>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 86,
      render: (v: string) => <StatusTag value={v} />,
    },
    {
      title: '操作',
      key: 'actions',
      width: 210,
      render: (_, s) => (
        <Space size={0} wrap>
          <Button type="link" size="small" icon={<EditOutlined />} onClick={() => openEditSchedule(s)}>
            编辑
          </Button>
          {s.status === '计划中' ? (
            <Button
              type="link"
              size="small"
              icon={<CheckOutlined />}
              loading={updatingScheduleId === s.id}
              onClick={() => handleScheduleStatus(s, '已拍摄')}
            >
              已拍摄
            </Button>
          ) : null}
          <Popconfirm
            title="删除排期"
            description={`确认删除排期「${s.title}」？`}
            okText="删除"
            cancelText="取消"
            okButtonProps={{ danger: true }}
            onConfirm={() => handleDeleteSchedule(s)}
          >
            <Button type="link" size="small" danger icon={<DeleteOutlined />} loading={deletingScheduleId === s.id}>
              删除
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  const loading = schedulesQ.isLoading || tasksQ.isLoading;
  const hasError = schedulesQ.isError || tasksQ.isError;

  return (
    <div className="page">
      <PageHeader
        title="拍摄排期"
        subtitle="用日历安排拍摄计划，用待办清单推进每一条内容"
        extra={
          <Space wrap>
            <Button icon={<UnorderedListOutlined />} onClick={openCreateTask}>
              新建待办
            </Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => openCreateSchedule()}>
              新建排期
            </Button>
          </Space>
        }
      />

      {loading ? (
        <LoadingBlock rows={8} />
      ) : hasError ? (
        <ErrorBlock
          error={schedulesQ.error ?? tasksQ.error}
          onRetry={() => {
            void schedulesQ.refetch();
            void tasksQ.refetch();
          }}
        />
      ) : (
        <Row gutter={[16, 16]}>
          <Col xs={24} xl={15}>
            <Card className="table-card calendar-card" title="拍摄日历">
              <Calendar
                fullscreen
                value={calendarValue}
                onSelect={(date, info) => {
                  if (info.source === 'date') setCalendarValue(date);
                }}
                onPanelChange={(date) => setCalendarValue(date)}
                cellRender={(current, info) => {
                  if (info.type !== 'date') return info.originNode;
                  const dateStr = current.format('YYYY-MM-DD');
                  const list = schedulesByDate.get(dateStr) ?? [];
                  if (list.length === 0) return null;
                  const shown = list.slice(0, 2);
                  const restCount = list.length - shown.length;
                  return (
                    <div className="cal-cell">
                      {shown.map((s) => (
                        <div
                          key={s.id}
                          className={`cal-item ${s.status === '已拍摄' ? 'done' : s.status === '已取消' ? 'cancel' : 'plan'}`}
                          title={`${timeRange(s)} ${s.title}（${s.status}）`}
                          onClick={(e) => {
                            e.stopPropagation();
                            openEditSchedule(s);
                          }}
                        >
                          {s.start_time ? `${s.start_time} ` : ''}
                          {s.title}
                        </div>
                      ))}
                      {restCount > 0 ? <div className="cal-more">+{restCount} 项</div> : null}
                    </div>
                  );
                }}
              />
            </Card>

            <Card
              className="table-card"
              style={{ marginTop: 16 }}
              title={
                <span>
                  {calendarValue.format('YYYY 年 M 月')}排期
                  <span className="muted" style={{ fontWeight: 400, fontSize: 13, marginLeft: 8 }}>
                    共 {monthSchedules.length} 条
                  </span>
                </span>
              }
              extra={
                <Button size="small" icon={<CalendarOutlined />} onClick={() => openCreateSchedule(calendarValue.format('YYYY-MM-DD'))}>
                  在此月新建排期
                </Button>
              }
            >
              {monthSchedules.length === 0 ? (
                <EmptyBlock compact description="本月还没有拍摄排期">
                  <Button size="small" type="primary" onClick={() => openCreateSchedule(calendarValue.format('YYYY-MM-DD'))}>
                    新建排期
                  </Button>
                </EmptyBlock>
              ) : (
                <Table<Schedule>
                  rowKey="id"
                  size="small"
                  columns={scheduleColumns}
                  dataSource={monthSchedules}
                  pagination={false}
                  scroll={{ x: 660 }}
                />
              )}
            </Card>
          </Col>

          <Col xs={24} xl={9}>
            <Card
              className="table-card"
              title={
                <span>
                  待办清单
                  <span className="muted" style={{ fontWeight: 400, fontSize: 13, marginLeft: 8 }}>
                    共 {visibleTaskCount} 项
                  </span>
                </span>
              }
              extra={
                <Button size="small" icon={<PlusOutlined />} onClick={openCreateTask}>
                  新建待办
                </Button>
              }
            >
              <Segmented<TaskFilter>
                block
                value={taskFilter}
                onChange={(v) => setTaskFilter(v)}
                options={[
                  { value: 'todo', label: `待办 ${taskBuckets.overdue.length + taskBuckets.today.length + taskBuckets.week.length + taskBuckets.later.length}` },
                  { value: 'overdue', label: '逾期' },
                  { value: 'today', label: '今天' },
                  { value: 'week', label: '7天内' },
                  { value: 'done', label: '已完成' },
                ]}
              />
              <div className="task-list">
                {visibleTaskCount === 0 ? (
                  <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="这里没有待办事项" style={{ margin: '28px 0' }} />
                ) : (
                  visibleGroups.map((group) =>
                    group.items.length === 0 ? null : (
                      <div key={group.key} className="todo-section">
                        <div className="todo-section-title">
                          <span className={group.tone === 'danger' ? 'overdue-text' : ''}>{group.label}</span>
                          <span className="todo-count">{group.items.length}</span>
                        </div>
                        {group.items.map((t) => {
                          const overdue = isTaskOverdue(t);
                          const done = t.status === '已完成';
                          const rel = relatedLabel(t);
                          return (
                            <div key={t.id} className={`todo-item${done ? ' done' : ''}`}>
                              <Checkbox
                                checked={done}
                                disabled={togglingId === t.id}
                                onChange={(e) => handleToggleTask(t, e.target.checked)}
                              />
                              <div className="todo-item-main">
                                <div className={`todo-title${done ? ' done' : ''}`}>{t.title}</div>
                                <div className="todo-meta">
                                  {t.due_date ? (
                                    <span className={overdue ? 'overdue-text' : ''}>
                                      截止 {t.due_date}
                                      {overdue ? '（已逾期）' : ''}
                                    </span>
                                  ) : (
                                    <span className="muted">无截止日期</span>
                                  )}
                                  <PriorityTag value={t.priority} />
                                  {done && t.completed_at ? (
                                    <span className="muted">完成于 {fmtDateTime(t.completed_at)}</span>
                                  ) : null}
                                  {rel ? <span className="soft-label">{rel}</span> : null}
                                </div>
                                {t.notes ? <div className="todo-notes">{t.notes}</div> : null}
                              </div>
                              <div className="todo-actions">
                                <Tooltip title="编辑">
                                  <Button
                                    type="text"
                                    size="small"
                                    icon={<EditOutlined />}
                                    onClick={() => openEditTask(t)}
                                  />
                                </Tooltip>
                                <Popconfirm
                                  title="删除待办"
                                  description={`确认删除待办「${t.title}」？`}
                                  okText="删除"
                                  cancelText="取消"
                                  okButtonProps={{ danger: true }}
                                  onConfirm={() => handleDeleteTask(t)}
                                >
                                  <Tooltip title="删除">
                                    <Button
                                      type="text"
                                      size="small"
                                      danger
                                      icon={<DeleteOutlined />}
                                      loading={deletingTaskId === t.id}
                                    />
                                  </Tooltip>
                                </Popconfirm>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ),
                  )
                )}
              </div>
            </Card>
          </Col>
        </Row>
      )}

      <ScheduleFormModal
        open={scheduleModalOpen}
        schedule={editingSchedule}
        scripts={scripts}
        defaultDate={calendarValue.format('YYYY-MM-DD')}
        onCancel={() => setScheduleModalOpen(false)}
        onSaved={() => {
          setScheduleModalOpen(false);
          setEditingSchedule(null);
          invalidate();
        }}
      />
      <TaskFormModal
        open={taskModalOpen}
        task={editingTask}
        onCancel={() => setTaskModalOpen(false)}
        onSaved={() => {
          setTaskModalOpen(false);
          setEditingTask(null);
          invalidate();
        }}
      />
    </div>
  );
}
