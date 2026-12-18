import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  Alert,
  Button,
  Card,
  Col,
  DatePicker,
  Empty,
  Row,
  Segmented,
  Select,
  Space,
  Table,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { EChartsCoreOption } from 'echarts/core';
import { ReloadOutlined, RightOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import dayjs, { type Dayjs } from 'dayjs';
import { useQuery } from '@tanstack/react-query';
import PageHeader from '../components/PageHeader';
import EChart from '../components/EChart';
import { EmptyBlock, ErrorBlock, LoadingBlock } from '../components/DataState';
import { api } from '../api';
import { qk, usePublishes } from '../api/hooks';
import { CONTENT_TYPES, type ContentTypePerformance } from '../types';
import { CHART_FONT, CHART_PALETTE } from '../constants';
import {
  fmtCompact,
  fmtCompletion,
  fmtNumber,
  publishDateStr,
} from '../utils/format';

const { RangePicker } = DatePicker;

type RangeKey = '7d' | '30d' | '90d' | 'all' | 'custom';

const RANGE_OPTIONS: Array<{ label: string; value: RangeKey }> = [
  { label: '近 7 天', value: '7d' },
  { label: '近 30 天', value: '30d' },
  { label: '近 90 天', value: '90d' },
  { label: '全部', value: 'all' },
  { label: '自定义', value: 'custom' },
];

function KpiCard({
  label,
  value,
  sub,
  accent,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  accent?: boolean;
}) {
  return (
    <div className={accent ? 'kpi-card accent' : 'kpi-card'}>
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      {sub ? <div className="kpi-sub">{sub}</div> : null}
    </div>
  );
}

export default function AnalyticsPage() {
  const navigate = useNavigate();
  const today = useMemo(() => dayjs(), []);
  const publishesQ = usePublishes();

  const [rangeKey, setRangeKey] = useState<RangeKey>('30d');
  const [contentType, setContentType] = useState<string>('');
  const [customRange, setCustomRange] = useState<[Dayjs | null, Dayjs | null] | null>(null);

  const range = useMemo<{ from: string; to: string } | null>(() => {
    if (rangeKey === 'custom') {
      if (!customRange || !customRange[0] || !customRange[1]) return null;
      return {
        from: customRange[0].format('YYYY-MM-DD'),
        to: customRange[1].format('YYYY-MM-DD'),
      };
    }
    if (rangeKey === 'all') {
      const dates = (publishesQ.data ?? [])
        .filter((p) => p.status === '已发布' && p.publish_at)
        .map((p) => publishDateStr(p))
        .filter(Boolean)
        .sort();
      return {
        from: dates[0] ?? today.subtract(29, 'day').format('YYYY-MM-DD'),
        to: today.format('YYYY-MM-DD'),
      };
    }
    const days = rangeKey === '7d' ? 7 : rangeKey === '90d' ? 90 : 30;
    return {
      from: today.subtract(days - 1, 'day').format('YYYY-MM-DD'),
      to: today.format('YYYY-MM-DD'),
    };
  }, [rangeKey, customRange, publishesQ.data, today]);

  const queryParams = useMemo(() => {
    if (!range) return null;
    return {
      from: range.from,
      to: range.to,
      ...(contentType ? { content_type: contentType } : {}),
    };
  }, [range, contentType]);

  const allReady = rangeKey !== 'all' || !publishesQ.isLoading;
  const dashboardQ = useQuery({
    queryKey: qk.dashboard(queryParams ? JSON.stringify(queryParams) : 'none'),
    queryFn: () => api.getDashboard(queryParams ?? undefined),
    enabled: Boolean(queryParams) && allReady,
    placeholderData: (prev) => prev,
  });
  const data = dashboardQ.data;
  const summary = data?.summary;

  const trendOption = useMemo<EChartsCoreOption | null>(() => {
    if (!data || data.trend.length === 0) return null;
    const trend = data.trend;
    const hasData = trend.some(
      (t) =>
        t.publish_count > 0 ||
        t.plays > 0 ||
        t.likes > 0 ||
        t.comments > 0 ||
        t.shares > 0 ||
        t.favorites > 0 ||
        t.followers_gained > 0 ||
        t.interactions > 0 ||
        t.interaction_rate !== null,
    );
    if (!hasData) return null;
    const isWeek = data.filters.granularity === 'week';
    return {
      textStyle: { fontFamily: CHART_FONT },
      color: CHART_PALETTE,
      grid: { left: 8, right: 12, top: 44, bottom: 4, containLabel: true },
      legend: {
        top: 0,
        right: 0,
        itemWidth: 14,
        itemHeight: 8,
        textStyle: { color: '#4b5563', fontFamily: CHART_FONT },
      },
      tooltip: {
        trigger: 'axis',
        confine: true,
        axisPointer: { type: 'shadow' },
        textStyle: { fontFamily: CHART_FONT, fontSize: 12 },
        formatter: (params: unknown) => {
          const arr = (Array.isArray(params) ? params : [params]) as Array<{ dataIndex?: number }>;
          const idx = arr[0]?.dataIndex;
          if (idx === undefined) return '';
          const t = trend[idx];
          if (!t) return '';
          const title = isWeek ? `${t.period} ~ ${t.period_end}` : t.period;
          return [
            `<div style="font-weight:600;margin-bottom:4px">${title}</div>`,
            `发布条数：${t.publish_count} 条`,
            `播放量：${fmtNumber(t.plays)}`,
            `互动数：${fmtNumber(t.interactions)}`,
            `互动率：${t.interaction_rate_display}`,
            `涨粉：${fmtNumber(t.followers_gained)}`,
          ].join('<br/>');
        },
      },
      xAxis: {
        type: 'category',
        data: trend.map((t) => t.period.slice(5)),
        axisTick: { show: false },
        axisLine: { lineStyle: { color: '#e5e7eb' } },
        axisLabel: { color: '#6b7280', fontSize: 11 },
      },
      yAxis: [
        {
          type: 'value',
          name: '播放量',
          nameTextStyle: { color: '#6b7280', fontSize: 11 },
          axisLabel: { color: '#6b7280', fontSize: 11, formatter: (v: number) => fmtCompact(v) },
          splitLine: { lineStyle: { color: '#eef0f6' } },
        },
        {
          type: 'value',
          name: '互动率',
          nameTextStyle: { color: '#6b7280', fontSize: 11 },
          axisLabel: { color: '#6b7280', fontSize: 11, formatter: (v: number) => `${v}%` },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: '播放量',
          type: 'bar',
          yAxisIndex: 0,
          barMaxWidth: 18,
          itemStyle: { color: '#6366f1', borderRadius: [4, 4, 0, 0] },
          data: trend.map((t) => t.plays),
        },
        {
          name: '互动率',
          type: 'line',
          yAxisIndex: 1,
          smooth: true,
          symbol: 'circle',
          symbolSize: 6,
          connectNulls: false,
          lineStyle: { color: '#f59e0b', width: 2 },
          itemStyle: { color: '#f59e0b' },
          data: trend.map((t) =>
            t.interaction_rate === null ? null : Number((t.interaction_rate * 100).toFixed(2)),
          ),
        },
      ],
    };
  }, [data]);

  const typeOption = useMemo<EChartsCoreOption>(() => {
    const list = data?.content_type_performance ?? [];
    return {
      textStyle: { fontFamily: CHART_FONT },
      grid: { left: 8, right: 12, top: 40, bottom: 4, containLabel: true },
      legend: {
        top: 0,
        right: 0,
        itemWidth: 14,
        itemHeight: 8,
        textStyle: { color: '#4b5563', fontFamily: CHART_FONT },
      },
      tooltip: {
        trigger: 'axis',
        confine: true,
        axisPointer: { type: 'shadow' },
        textStyle: { fontFamily: CHART_FONT, fontSize: 12 },
        formatter: (params: unknown) => {
          const arr = (Array.isArray(params) ? params : [params]) as Array<{ dataIndex?: number }>;
          const idx = arr[0]?.dataIndex;
          if (idx === undefined) return '';
          const c = list[idx];
          if (!c) return '';
          return [
            `<div style="font-weight:600;margin-bottom:4px">${c.content_type}</div>`,
            `发布条数：${c.published_count} 条（有快照 ${c.with_snapshot_count} 条）`,
            `总播放：${fmtNumber(c.total_plays)}`,
            `总互动：${fmtNumber(c.total_interactions)}`,
            `互动率：${c.interaction_rate_display}`,
            `涨粉：${fmtNumber(c.total_followers_gained)}`,
          ].join('<br/>');
        },
      },
      xAxis: {
        type: 'category',
        data: list.map((c) => c.content_type),
        axisTick: { show: false },
        axisLine: { lineStyle: { color: '#e5e7eb' } },
        axisLabel: { color: '#4b5563' },
      },
      yAxis: [
        {
          type: 'value',
          axisLabel: { color: '#6b7280', fontSize: 11, formatter: (v: number) => fmtCompact(v) },
          splitLine: { lineStyle: { color: '#eef0f6' } },
        },
        {
          type: 'value',
          axisLabel: { color: '#6b7280', fontSize: 11, formatter: (v: number) => `${v}%` },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: '总播放',
          type: 'bar',
          barMaxWidth: 26,
          itemStyle: { color: CHART_PALETTE[0], borderRadius: [4, 4, 0, 0] },
          data: list.map((c) => c.total_plays),
        },
        {
          name: '总互动',
          type: 'bar',
          barMaxWidth: 26,
          itemStyle: { color: CHART_PALETTE[1], borderRadius: [4, 4, 0, 0] },
          data: list.map((c) => c.total_interactions),
        },
        {
          name: '互动率',
          type: 'line',
          yAxisIndex: 1,
          smooth: true,
          symbol: 'circle',
          symbolSize: 6,
          connectNulls: false,
          lineStyle: { color: '#f59e0b', width: 2 },
          itemStyle: { color: '#f59e0b' },
          data: list.map((c) =>
            c.interaction_rate === null ? null : Number((c.interaction_rate * 100).toFixed(2)),
          ),
        },
      ],
    };
  }, [data]);

  const top5 = data?.top5 ?? [];
  const top5Option = useMemo<EChartsCoreOption>(() => {
    return {
      textStyle: { fontFamily: CHART_FONT },
      grid: { left: 8, right: 56, top: 8, bottom: 4, containLabel: true },
      tooltip: {
        trigger: 'axis',
        confine: true,
        axisPointer: { type: 'shadow' },
        textStyle: { fontFamily: CHART_FONT, fontSize: 12 },
        formatter: (params: unknown) => {
          const arr = (Array.isArray(params) ? params : [params]) as Array<{ dataIndex?: number }>;
          const idx = arr[0]?.dataIndex;
          if (idx === undefined) return '';
          const t = top5[idx];
          if (!t) return '';
          return [
            `<div style="font-weight:600;margin-bottom:4px">#${t.rank} ${t.title}</div>`,
            `内容类型：${t.content_type || '—'}`,
            `播放量：${fmtNumber(t.plays)}`,
            `互动数：${fmtNumber(t.interactions)}（互动率 ${t.interaction_rate_display}）`,
            `完播率：${fmtCompletion(t.completion_rate)}`,
            '<div style="margin-top:4px;color:#6b7280">点击查看发布详情</div>',
          ].join('<br/>');
        },
      },
      xAxis: {
        type: 'value',
        axisLabel: { color: '#6b7280', fontSize: 11, formatter: (v: number) => fmtCompact(v) },
        splitLine: { lineStyle: { color: '#eef0f6' } },
      },
      yAxis: {
        type: 'category',
        inverse: true,
        data: top5.map((t) => (t.title.length > 12 ? `${t.title.slice(0, 12)}…` : t.title)),
        axisTick: { show: false },
        axisLine: { show: false },
        axisLabel: { color: '#374151', width: 130, overflow: 'truncate' },
      },
      series: [
        {
          name: '播放量',
          type: 'bar',
          barMaxWidth: 22,
          label: {
            show: true,
            position: 'right',
            color: '#4b5563',
            fontSize: 11,
            formatter: (p: unknown) => fmtCompact(Number((p as { value?: unknown }).value)),
          },
          data: top5.map((t) => ({
            value: t.plays,
            itemStyle: { color: CHART_PALETTE[(t.rank - 1) % CHART_PALETTE.length], borderRadius: [0, 4, 4, 0] },
          })),
        },
      ],
    };
  }, [top5]);

  const typeColumns: ColumnsType<ContentTypePerformance> = [
    {
      title: '内容类型',
      dataIndex: 'content_type',
      key: 'content_type',
      render: (v: string) => <span className="type-chip">{v}</span>,
    },
    { title: '发布', dataIndex: 'published_count', key: 'published_count', align: 'right', width: 64 },
    {
      title: '有快照',
      dataIndex: 'with_snapshot_count',
      key: 'with_snapshot_count',
      align: 'right',
      width: 74,
    },
    {
      title: '总播放',
      dataIndex: 'total_plays',
      key: 'total_plays',
      align: 'right',
      render: (v: number) => fmtNumber(v),
    },
    {
      title: '总互动',
      dataIndex: 'total_interactions',
      key: 'total_interactions',
      align: 'right',
      render: (v: number) => fmtNumber(v),
    },
    {
      title: '互动率',
      dataIndex: 'interaction_rate_display',
      key: 'interaction_rate_display',
      align: 'right',
      render: (v: string) => <span className="rate-strong">{v}</span>,
    },
    {
      title: '涨粉',
      dataIndex: 'total_followers_gained',
      key: 'total_followers_gained',
      align: 'right',
      render: (v: number) => fmtNumber(v),
    },
  ];

  const statusGroups = useMemo(() => {
    const sd = data?.status_distribution;
    if (!sd) return [];
    return [
      { key: 'topics', label: '选题', to: '/topics', entries: Object.entries(sd.topics) },
      { key: 'scripts', label: '脚本', to: '/scripts', entries: Object.entries(sd.scripts) },
      { key: 'schedules', label: '拍摄排期', to: '/planner', entries: Object.entries(sd.schedules) },
      { key: 'tasks', label: '待办', to: '/planner', entries: Object.entries(sd.tasks) },
      { key: 'publishes', label: '发布记录', to: '/publishes', entries: Object.entries(sd.publishes) },
    ];
  }, [data]);

  const rangeText = data ? `${data.filters.from} ~ ${data.filters.to}` : '';

  return (
    <div className="page">
      <PageHeader
        title="数据看板"
        subtitle="按发布日期统计已发布内容的播放、互动与完播表现，辅助复盘选题方向"
        extra={
          <Button
            icon={<ReloadOutlined />}
            loading={dashboardQ.isFetching}
            onClick={() => dashboardQ.refetch()}
          >
            刷新数据
          </Button>
        }
      />

      <Card className="table-card" style={{ marginBottom: 16 }}>
        <div className="toolbar" style={{ marginBottom: 0 }}>
          <Space wrap size={10}>
            <Segmented<RangeKey>
              value={rangeKey}
              onChange={(v) => setRangeKey(v)}
              options={RANGE_OPTIONS}
            />
            <Select
              allowClear
              placeholder="全部内容类型"
              value={contentType || undefined}
              onChange={(v) => setContentType(v ?? '')}
              style={{ width: 140 }}
              options={CONTENT_TYPES.map((v) => ({ value: v, label: v }))}
            />
            {rangeKey === 'custom' ? (
              <RangePicker
                value={customRange}
                allowClear
                onChange={(dates) => {
                  if (!dates || !dates[0] || !dates[1]) setCustomRange(null);
                  else setCustomRange([dates[0], dates[1]]);
                }}
              />
            ) : null}
          </Space>
          <span className="toolbar-count">
            {data ? (
              <>
                {rangeText} · {data.filters.granularity === 'week' ? '按周聚合' : '按日聚合'} ·{' '}
                {data.filters.days} 天
              </>
            ) : null}
          </span>
        </div>
      </Card>

      {rangeKey === 'custom' && !queryParams ? (
        <Card className="table-card">
          <EmptyBlock description="请选择自定义统计区间的开始与结束日期">
            <Button
              onClick={() => {
                const end = dayjs();
                setCustomRange([end.subtract(29, 'day'), end]);
              }}
            >
              默认近 30 天
            </Button>
          </EmptyBlock>
        </Card>
      ) : dashboardQ.isLoading && !data ? (
        <LoadingBlock rows={10} />
      ) : dashboardQ.isError && !data ? (
        <ErrorBlock error={dashboardQ.error} onRetry={() => dashboardQ.refetch()} />
      ) : data && summary ? (
        <>
          {data.missing_snapshot.count > 0 ? (
            <Alert
              type="warning"
              showIcon
              style={{ marginBottom: 16 }}
              message={`有 ${data.missing_snapshot.count} 条已发布内容在当前筛选范围内尚未录入指标快照`}
              description={
                <span>
                  {data.missing_snapshot.items.slice(0, 3).map((it) => it.title).join('、')}
                  {data.missing_snapshot.count > 3
                    ? ` 等 ${data.missing_snapshot.count} 条`
                    : ''}
                  。未录快照的发布仅计入发布条数，指标按 0 统计。
                </span>
              }
              action={
                <Button size="small" type="primary" onClick={() => navigate('/publishes?nosnapshot=1')}>
                  去补录
                </Button>
              }
            />
          ) : null}

          <div className="kpi-grid" style={{ marginBottom: 16 }}>
            <KpiCard
              label="已发布作品"
              value={`${fmtNumber(summary.published_count)} 条`}
              sub={`已录快照 ${fmtNumber(summary.with_snapshot_count)} 条 · 缺快照 ${fmtNumber(summary.missing_snapshot_count)} 条`}
            />
            <KpiCard
              label="总播放"
              value={fmtCompact(summary.total_plays)}
              sub={`精确：${fmtNumber(summary.total_plays)}`}
              accent
            />
            <KpiCard
              label="总互动"
              value={fmtNumber(summary.total_interactions)}
              sub={`赞 ${fmtNumber(summary.total_likes)} · 评 ${fmtNumber(summary.total_comments)} · 藏 ${fmtNumber(summary.total_favorites)} · 转 ${fmtNumber(summary.total_shares)}`}
            />
            <KpiCard
              label="互动率"
              value={summary.interaction_rate_display}
              sub="互动数 / 播放量（最新快照求和后计算）"
            />
            <KpiCard
              label="平均完播率"
              value={fmtCompletion(summary.avg_completion_rate)}
              sub="有最新快照且填写完播率的均值"
            />
            <KpiCard
              label="涨粉数"
              value={fmtNumber(summary.total_followers_gained)}
              sub="各作品最新快照涨粉合计"
            />
          </div>

          <Card
            className="table-card"
            style={{ marginBottom: 16 }}
            title={
              <span>
                发布趋势
                <span className="muted" style={{ fontWeight: 400, fontSize: 13, marginLeft: 8 }}>
                  {data.filters.granularity === 'week' ? '按周聚合（周一起算）' : '按日聚合'}
                  {data.filters.content_type ? ` · ${data.filters.content_type}` : ''}
                </span>
              </span>
            }
          >
            {trendOption ? (
              <EChart option={trendOption} height={320} />
            ) : (
              <EmptyBlock compact description="当前区间暂无可展示的趋势数据" />
            )}
          </Card>

          <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
            <Col xs={24} xl={14}>
              <Card className="table-card" title="内容类型表现">
                <EChart option={typeOption} height={220} />
                <Table<ContentTypePerformance>
                  rowKey="content_type"
                  size="small"
                  style={{ marginTop: 12 }}
                  columns={typeColumns}
                  dataSource={data.content_type_performance}
                  pagination={false}
                  scroll={{ x: 620 }}
                />
              </Card>
            </Col>
            <Col xs={24} xl={10}>
              <Card
                className="table-card"
                title="播放 Top 5"
                extra={
                  <span className="muted" style={{ fontSize: 12 }}>
                    点击查看发布详情
                  </span>
                }
              >
                {top5.length === 0 ? (
                  <EmptyBlock compact description="筛选范围内还没有带指标快照的已发布内容" />
                ) : (
                  <>
                    <EChart
                      option={top5Option}
                      height={Math.max(150, top5.length * 42 + 20)}
                      onClick={(p) => {
                        if (typeof p.dataIndex === 'number') {
                          const item = top5[p.dataIndex];
                          if (item) navigate(`/publishes/${encodeURIComponent(item.publish_id)}`);
                        }
                      }}
                    />
                    <div className="top-list">
                      {top5.map((t) => (
                        <button
                          key={t.publish_id}
                          type="button"
                          className="top-row"
                          onClick={() => navigate(`/publishes/${encodeURIComponent(t.publish_id)}`)}
                        >
                          <span className={`top-rank rank-${t.rank}`}>{t.rank}</span>
                          <span className="top-info">
                            <span className="top-title">{t.title}</span>
                            <span className="top-sub">
                              {t.content_type || '—'} · {t.publish_date || '—'} · 互动率{' '}
                              {t.interaction_rate_display}
                            </span>
                          </span>
                          <span className="top-plays">{fmtCompact(t.plays)} 播放</span>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </Card>
            </Col>
          </Row>

          <Card
            className="table-card"
            title={
              <span>
                当前工作台状态分布
                <span className="muted" style={{ fontWeight: 400, fontSize: 13, marginLeft: 8 }}>
                  全库实时计数，不受日期与内容类型筛选影响
                </span>
              </span>
            }
          >
            {statusGroups.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无状态数据" />
            ) : (
              <div className="stat-groups">
                {statusGroups.map((g) => (
                  <div key={g.key} className="stat-group">
                    <div className="stat-group-head">
                      <span>{g.label}</span>
                      <Button
                        type="link"
                        size="small"
                        className="link-btn"
                        onClick={() => navigate(g.to)}
                      >
                        查看 <RightOutlined />
                      </Button>
                    </div>
                    <div className="stat-chips">
                      {g.entries.map(([label, n]) => {
                        const cls = [
                          'stat-chip',
                          label === '逾期' && n > 0 ? 'danger' : '',
                          label === '待拍' && n > 0 ? 'accent' : '',
                        ]
                          .filter(Boolean)
                          .join(' ');
                        return (
                          <span key={label} className={cls}>
                            {label} <b>{n}</b>
                          </span>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div className="hint-text" style={{ marginTop: 14 }}>
              统计口径：仅统计状态为「已发布」且填写了发布时间的记录；每条发布取最新一条快照参与汇总；互动数 =
              点赞 + 评论 + 收藏 + 转发，互动率 = 互动数 / 播放量；无快照的记录指标按 0 处理。当前共{' '}
              {data.trend.length} 个趋势区间。
            </div>
          </Card>
        </>
      ) : (
        <Card className="table-card">
          <EmptyBlock description="暂无看板数据" />
        </Card>
      )}
    </div>
  );
}
