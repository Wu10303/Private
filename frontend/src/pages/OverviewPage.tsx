import { useMemo, useState } from 'react';
import { Alert, App, Button, Card, Checkbox, Col, Empty, Row, Space } from 'antd';
import {
  BulbOutlined,
  CalendarOutlined,
  FileAddOutlined,
  SendOutlined,
} from '@ant-design/icons';
import { Link, useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import { useQuery } from '@tanstack/react-query';
import PageHeader from '../components/PageHeader';
import { ErrorBlock, LoadingBlock } from '../components/DataState';
import { ColorTag, PriorityTag } from '../components/Tags';
import { api } from '../api';
import {
  qk,
  useInvalidateAll,
  usePublishes,
  useSchedules,
  useTasks,
} from '../api/hooks';
import {
  errorMessage,
  fmtCompact,
  fmtCompletion,
  fmtNumber,
  isReviewed,
  isTaskOverdue,
  publishDateStr,
} from '../utils/format';
import type { Task } from '../types';

const PRIORITY_RANK: Record<string, number> = { 高: 0, 中: 1, 低: 2 };

function ts(v?: string | null): number {
  if (!v) return 0;
  const t = dayjs(v).valueOf();
  return Number.isFinite(t) ? t : 0;
}

export default function OverviewPage() {
  const navigate = useNavigate();
  const { message } = App.useApp();
  const invalidate = useInvalidateAll();
  const dashboardQ = useQuery({
    queryKey: qk.dashboard('overview'),
    queryFn: () => api.getDashboard(),
  });
  const publishesQ = usePublishes();
  const tasksQ = useTasks();
  const schedulesQ = useSchedules();

  const [togglingId, setTogglingId] = useState<string | null>(null);
  const today = useMemo(() => dayjs(), []);
  const todayStr = today.format('YYYY-MM-DD');

  const dashboard = dashboardQ.data;
  const publishes = publishesQ.data ?? [];
  const tasks = tasksQ.data ?? [];
  const schedules = schedulesQ.data ?? [];

  const recentPublishes = useMemo(
    () =>
      [...publishes]
        .sort(
          (a, b) =>
            ts(b.publish_at) - ts(a.publish_at) ||
            ts(b.created_at) - ts(a.created_at) ||
            String(b.id).localeCompare(String(a.id)),
        )
        .slice(0, 5),
    [publishes],
  );

  const reviewTodo = useMemo(
    () =>
      publishes
        .filter((p) => p.status === '已发布' && !isReviewed(p))
        .sort(
          (a, b) =>
            ts(b.publish_at) - ts(a.publish_at) ||
            ts(b.created_at) - ts(a.created_at),
        )
        .slice(0, 5),
    [publishes],
  );

  const missingSnapshot = useMemo(
    () => publishes.filter((p) => p.status === '已发布' && p.snapshot_count === 0),
    [publishes],
  );

  const dueTasks = useMemo(() => {
    return tasks
      .filter((t) => t.status === '待办' && t.due_date && t.due_date <= todayStr)
      .sort(
        (a, b) =>
          a.due_date.localeCompare(b.due_date) ||
          (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9),
      );
  }, [tasks, todayStr]);

  const upcomingSchedules = useMemo(() => {
    const end = dayjs().add(6, 'day').format('YYYY-MM-DD');
    return schedules
      .filter(
        (s) => s.status !== '已取消' && s.shoot_date && s.shoot_date >= todayStr && s.shoot_date <= end,
      )
      .sort((a, b) =>
        `${a.shoot_date} ${a.start_time || '99:99'}`.localeCompare(
          `${b.shoot_date} ${b.start_time || '99:99'}`,
        ),
      );
  }, [schedules, todayStr]);

  const handleToggleTask = async (t: Task, checked: boolean) => {
    setTogglingId(t.id);
    try {
      await api.updateTaskStatus(t.id, checked ? '已完成' : '待办');
      invalidate();
      message.success(checked ? `已完成待办「${t.title}」` : `已将「${t.title}」恢复为待办`);
    } catch (err) {
      message.error(errorMessage(err));
    } finally {
      setTogglingId(null);
    }
  };

  const loading =
    dashboardQ.isLoading || publishesQ.isLoading || tasksQ.isLoading || schedulesQ.isLoading;
  const anyError =
    dashboardQ.error ?? publishesQ.error ?? tasksQ.error ?? schedulesQ.error;

  const header = (
    <PageHeader
      title="总览"
      subtitle="今天的工作一目了然：选题、脚本、拍摄、发布与数据复盘"
      extra={
        <Space wrap size={8}>
          <Button icon={<BulbOutlined />} onClick={() => navigate('/topics?new=1')}>
            记灵感
          </Button>
          <Button icon={<FileAddOutlined />} onClick={() => navigate('/scripts?new=1')}>
            新建脚本
          </Button>
          <Button icon={<CalendarOutlined />} onClick={() => navigate('/planner?new=1')}>
            安排拍摄
          </Button>
          <Button type="primary" icon={<SendOutlined />} onClick={() => navigate('/publishes?new=1')}>
            记录发布
          </Button>
        </Space>
      }
    />
  );

  if (loading) {
    return (
      <div className="page">
        {header}
        <LoadingBlock rows={10} />
      </div>
    );
  }

  if (anyError || !dashboard) {
    return (
      <div className="page">
        {header}
        <ErrorBlock
          error={anyError}
          onRetry={() => {
            void dashboardQ.refetch();
            void publishesQ.refetch();
            void tasksQ.refetch();
            void schedulesQ.refetch();
          }}
        />
      </div>
    );
  }

  const summary = dashboard.summary;
  const sd = dashboard.status_distribution;
  const sumValues = (m: Record<string, number>) =>
    Object.values(m).reduce((acc, n) => acc + (Number(n) || 0), 0);

  const flowSteps = [
    {
      key: 'topics',
      label: '选题库',
      total: sumValues(sd.topics),
      note: `灵感 ${sd.topics['灵感'] ?? 0} · 制作中 ${sd.topics['制作中'] ?? 0}`,
      to: '/topics',
    },
    {
      key: 'scripts',
      label: '脚本库',
      total: sumValues(sd.scripts),
      note: `待拍 ${sd.scripts['待拍'] ?? 0} · 待发布 ${sd.scripts['待发布'] ?? 0}`,
      to: '/scripts',
    },
    {
      key: 'schedules',
      label: '拍摄排期',
      total: sumValues(sd.schedules),
      note: `计划中 ${sd.schedules['计划中'] ?? 0} · 已拍摄 ${sd.schedules['已拍摄'] ?? 0}`,
      to: '/planner',
    },
    {
      key: 'publishes',
      label: '发布复盘',
      total: sumValues(sd.publishes),
      note: `待发布 ${sd.publishes['待发布'] ?? 0} · 已发布 ${sd.publishes['已发布'] ?? 0}`,
      to: '/publishes',
    },
  ];

  return (
    <div className="page">
      {header}

      {missingSnapshot.length > 0 ? (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          message={`有 ${missingSnapshot.length} 条已发布作品还没有录入指标快照`}
          description={
            <span>
              {missingSnapshot.slice(0, 3).map((p) => p.title).join('、')}
              {missingSnapshot.length > 3 ? ` 等 ${missingSnapshot.length} 条` : ''}
              ，录入数据后即可在数据看板中统计表现。
            </span>
          }
          action={
            <Button size="small" type="primary" onClick={() => navigate('/publishes?nosnapshot=1')}>
              去补录
            </Button>
          }
        />
      ) : null}

      <div className="section-label">
        近 30 天数据
        <span className="muted" style={{ fontWeight: 400, marginLeft: 8 }}>
          {dashboard.filters.from} ~ {dashboard.filters.to}
        </span>
      </div>
      <div className="kpi-grid" style={{ marginBottom: 16 }}>
        <div className="kpi-card">
          <div className="kpi-label">近 30 天发布</div>
          <div className="kpi-value">{fmtNumber(summary.published_count)} 条</div>
          <div className="kpi-sub">已录快照 {fmtNumber(summary.with_snapshot_count)} 条</div>
        </div>
        <div className="kpi-card accent">
          <div className="kpi-label">近 30 天播放</div>
          <div className="kpi-value">{fmtCompact(summary.total_plays)}</div>
          <div className="kpi-sub">精确：{fmtNumber(summary.total_plays)}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">近 30 天互动</div>
          <div className="kpi-value">{fmtNumber(summary.total_interactions)}</div>
          <div className="kpi-sub">互动率 {summary.interaction_rate_display}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">近 30 天涨粉</div>
          <div className="kpi-value">{fmtNumber(summary.total_followers_gained)}</div>
          <div className="kpi-sub">最新快照涨粉合计</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">平均完播率</div>
          <div className="kpi-value">{fmtCompletion(summary.avg_completion_rate)}</div>
          <div className="kpi-sub">近 30 天有数据作品均值</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">待拍脚本</div>
          <div className="kpi-value">{sd.scripts['待拍'] ?? 0} 个</div>
          <div className="kpi-sub">
            草稿 {sd.scripts['草稿'] ?? 0} · 待剪 {sd.scripts['待剪'] ?? 0}
          </div>
        </div>
      </div>

      <Row gutter={[16, 16]}>
        <Col xs={24} xl={14}>
          <Card
            className="table-card"
            title="内容流程"
            extra={
              <Button type="link" size="small" onClick={() => navigate('/analytics')}>
                查看数据看板
              </Button>
            }
            style={{ marginBottom: 16 }}
          >
            <div className="flow-grid">
              {flowSteps.map((step) => (
                <Link key={step.key} to={step.to} className="flow-step">
                  <div className="flow-label">{step.label}</div>
                  <div className="flow-total">{fmtNumber(step.total)}</div>
                  <div className="flow-note">{step.note}</div>
                </Link>
              ))}
            </div>
          </Card>

          <Card
            className="table-card"
            title="最近发布"
            extra={
              <Button type="link" size="small" onClick={() => navigate('/publishes')}>
                查看全部
              </Button>
            }
          >
            {recentPublishes.length === 0 ? (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="还没有发布记录"
                style={{ margin: '20px 0' }}
              >
                <Button type="primary" size="small" onClick={() => navigate('/publishes?new=1')}>
                  记录第一条发布
                </Button>
              </Empty>
            ) : (
              <div className="recent-list">
                {recentPublishes.map((p) => (
                  <Link
                    key={p.id}
                    to={`/publishes/${encodeURIComponent(p.id)}`}
                    className="recent-row"
                  >
                    <div className="recent-main">
                      <div className="recent-title">{p.title}</div>
                      <div className="recent-meta">
                        <ColorTag value={p.status} />
                        {p.content_type ? <span className="type-chip">{p.content_type}</span> : null}
                        <span className="muted">{p.topic_title || '—'}</span>
                      </div>
                    </div>
                    <div className="recent-right">
                      <div className="recent-date">{publishDateStr(p) || '未发布'}</div>
                      <div className="recent-plays">
                        {p.latest_snapshot
                          ? `${fmtCompact(p.latest_snapshot.plays)} 播放`
                          : '未录快照'}
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </Card>
        </Col>

        <Col xs={24} xl={10}>
          <Card
            className="table-card"
            title={
              <span>
                今日与逾期待办
                <span className="muted" style={{ fontWeight: 400, fontSize: 13, marginLeft: 8 }}>
                  {dueTasks.length} 项
                </span>
              </span>
            }
            extra={
              <Button type="link" size="small" onClick={() => navigate('/planner')}>
                待办清单
              </Button>
            }
            style={{ marginBottom: 16 }}
          >
            {dueTasks.length === 0 ? (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="今天没有到期或逾期的待办，节奏很稳"
                style={{ margin: '18px 0' }}
              />
            ) : (
              <div className="task-list">
                {dueTasks.map((t) => {
                  const overdue = isTaskOverdue(t);
                  return (
                    <div key={t.id} className="todo-item">
                      <Checkbox
                        checked={false}
                        disabled={togglingId === t.id}
                        onChange={(e) => handleToggleTask(t, e.target.checked)}
                      />
                      <div className="todo-item-main">
                        <div className="todo-title">{t.title}</div>
                        <div className="todo-meta">
                          <span className={overdue ? 'overdue-text' : ''}>
                            截止 {t.due_date}
                            {overdue ? '（已逾期）' : ''}
                          </span>
                          <PriorityTag value={t.priority} />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          <Card
            className="table-card"
            title={
              <span>
                待复盘
                <span className="muted" style={{ fontWeight: 400, fontSize: 13, marginLeft: 8 }}>
                  {reviewTodo.length > 0 ? `最近 ${reviewTodo.length} 条` : ''}
                </span>
              </span>
            }
            extra={
              <Button type="link" size="small" onClick={() => navigate('/publishes')}>
                发布复盘
              </Button>
            }
            style={{ marginBottom: 16 }}
          >
            {reviewTodo.length === 0 ? (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="已发布内容都已完成复盘"
                style={{ margin: '18px 0' }}
              />
            ) : (
              <div className="mini-list">
                {reviewTodo.map((p) => (
                  <div key={p.id} className="mini-row">
                    <div className="mini-main">
                      <div className="mini-title">{p.title}</div>
                      <div className="mini-sub">
                        {publishDateStr(p) || '—'} · 快照 {p.snapshot_count} 条
                      </div>
                    </div>
                    <Button
                      size="small"
                      onClick={() => navigate(`/publishes/${encodeURIComponent(p.id)}`)}
                    >
                      去复盘
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card
            className="table-card"
            title={
              <span>
                未来 7 天排期
                <span className="muted" style={{ fontWeight: 400, fontSize: 13, marginLeft: 8 }}>
                  {upcomingSchedules.length} 项
                </span>
              </span>
            }
            extra={
              <Button type="link" size="small" onClick={() => navigate('/planner')}>
                拍摄日历
              </Button>
            }
          >
            {upcomingSchedules.length === 0 ? (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="未来 7 天没有拍摄安排"
                style={{ margin: '18px 0' }}
              >
                <Button size="small" onClick={() => navigate('/planner?new=1')}>
                  安排拍摄
                </Button>
              </Empty>
            ) : (
              <div className="mini-list">
                {upcomingSchedules.map((s) => (
                  <div key={s.id} className="mini-row">
                    <div className="date-badge">
                      <span className="date-badge-day">{s.shoot_date.slice(5)}</span>
                      <span className="date-badge-week">{dayjs(s.shoot_date).format('ddd')}</span>
                    </div>
                    <div className="mini-main">
                      <div className="mini-title">{s.title}</div>
                      <div className="mini-sub">
                        {s.start_time
                          ? `${s.start_time}${s.end_time ? ` - ${s.end_time}` : ''}`
                          : '全天'}
                        {s.location ? ` · ${s.location}` : ''}
                      </div>
                    </div>
                    <ColorTag value={s.status} />
                  </div>
                ))}
              </div>
            )}
          </Card>
        </Col>
      </Row>
    </div>
  );
}
