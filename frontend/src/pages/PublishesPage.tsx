import { useEffect, useMemo, useState } from 'react';
import { App, Button, Card, Input, Popconfirm, Select, Space, Switch, Table, Tag, Tooltip } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  DeleteOutlined,
  EditOutlined,
  EyeOutlined,
  PlusOutlined,
  SearchOutlined,
  SendOutlined,
} from '@ant-design/icons';
import { useNavigate, useSearchParams } from 'react-router-dom';
import dayjs from 'dayjs';
import PageHeader from '../components/PageHeader';
import PublishFormModal from '../components/PublishFormModal';
import { ColorTag } from '../components/Tags';
import { EmptyBlock, ErrorBlock, LoadingBlock } from '../components/DataState';
import { api } from '../api';
import { useInvalidateAll, usePublishes, useScripts } from '../api/hooks';
import {
  errorMessage,
  fmtCompact,
  fmtNumber,
  isReviewed,
  publishDateStr,
  snapshotMetrics,
} from '../utils/format';
import type { PublishRecord } from '../types';
import { CONTENT_TYPES, PUBLISH_STATUSES } from '../types';

function sortValue(v?: string | null): number {
  if (!v) return 0;
  const t = dayjs(v).valueOf();
  return Number.isFinite(t) ? t : 0;
}

export default function PublishesPage() {
  const { message, modal } = App.useApp();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const publishesQ = usePublishes();
  const scriptsQ = useScripts();
  const invalidate = useInvalidateAll();

  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [reviewedFilter, setReviewedFilter] = useState('');
  const [sortBy, setSortBy] = useState('publish_desc');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<PublishRecord | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [defaultScriptId, setDefaultScriptId] = useState<string | null>(null);

  const publishes = publishesQ.data ?? [];
  const scripts = scriptsQ.data ?? [];
  const newParam = searchParams.get('new');
  const scriptIdParam = searchParams.get('script_id');
  const onlyNoSnapshot = searchParams.get('nosnapshot') === '1';

  const setOnlyNoSnapshot = (v: boolean) => {
    const next = new URLSearchParams(searchParams);
    if (v) next.set('nosnapshot', '1');
    else next.delete('nosnapshot');
    setSearchParams(next, { replace: true });
  };

  useEffect(() => {
    if (newParam !== '1') return;
    if (scriptsQ.isLoading) return;
    const next = new URLSearchParams(searchParams);
    next.delete('new');
    next.delete('script_id');
    setSearchParams(next, { replace: true });
    if (scripts.length === 0) {
      modal.confirm({
        title: '还没有可发布的脚本',
        content: '发布记录必须关联一个脚本，先创建脚本后再新建发布记录。',
        okText: '去新建脚本',
        cancelText: '取消',
        onOk: () => navigate('/scripts?new=1'),
      });
      return;
    }
    setEditing(null);
    setDefaultScriptId(scriptIdParam);
    setFormOpen(true);
  }, [newParam, scriptIdParam, scriptsQ.isLoading, scripts.length, searchParams, setSearchParams, modal, navigate]);

  const openCreate = () => {
    if (scriptsQ.isLoading) return;
    if (scripts.length === 0) {
      modal.confirm({
        title: '还没有可发布的脚本',
        content: '发布记录必须关联一个脚本，先创建脚本后再新建发布记录。',
        okText: '去新建脚本',
        cancelText: '取消',
        onOk: () => navigate('/scripts?new=1'),
      });
      return;
    }
    setEditing(null);
    setDefaultScriptId(null);
    setFormOpen(true);
  };

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    let list = publishes.filter((p) => {
      if (kw) {
        const hay = [
          p.title,
          p.caption,
          p.cover_text,
          p.video_url,
          p.review_good,
          p.review_improve,
          p.review_reusable,
          p.hashtags.join(' '),
          p.script_title,
          p.topic_title,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      if (statusFilter && p.status !== statusFilter) return false;
      if (typeFilter && p.content_type !== typeFilter) return false;
      if (reviewedFilter === 'yes' && !isReviewed(p)) return false;
      if (reviewedFilter === 'no' && isReviewed(p)) return false;
      if (onlyNoSnapshot && !(p.status === '已发布' && p.snapshot_count === 0)) return false;
      return true;
    });
    list = [...list];
    const byPublishDesc = (a: PublishRecord, b: PublishRecord) =>
      sortValue(b.publish_at) - sortValue(a.publish_at) || sortValue(b.created_at) - sortValue(a.created_at);
    if (sortBy === 'publish_desc') list.sort(byPublishDesc);
    else if (sortBy === 'publish_asc') {
      list.sort((a, b) => {
        const av = sortValue(a.publish_at);
        const bv = sortValue(b.publish_at);
        if (av === 0 && bv !== 0) return 1;
        if (bv === 0 && av !== 0) return -1;
        return av - bv || sortValue(a.created_at) - sortValue(b.created_at);
      });
    } else if (sortBy === 'plays_desc') {
      list.sort(
        (a, b) =>
          (b.latest_snapshot?.plays ?? -1) - (a.latest_snapshot?.plays ?? -1) || byPublishDesc(a, b),
      );
    } else if (sortBy === 'plays_asc') {
      list.sort(
        (a, b) =>
          (a.latest_snapshot?.plays ?? Number.MAX_SAFE_INTEGER) -
            (b.latest_snapshot?.plays ?? Number.MAX_SAFE_INTEGER) || byPublishDesc(a, b),
      );
    } else if (sortBy === 'created_desc') {
      list.sort((a, b) => sortValue(b.created_at) - sortValue(a.created_at));
    }
    return list;
  }, [publishes, keyword, statusFilter, typeFilter, reviewedFilter, onlyNoSnapshot, sortBy]);

  const hasFilter = Boolean(keyword || statusFilter || typeFilter || reviewedFilter || onlyNoSnapshot);

  const resetFilters = () => {
    setKeyword('');
    setStatusFilter('');
    setTypeFilter('');
    setReviewedFilter('');
    if (onlyNoSnapshot) setOnlyNoSnapshot(false);
  };

  const handleDelete = async (p: PublishRecord) => {
    setDeletingId(p.id);
    try {
      await api.deletePublish(p.id);
      invalidate();
      message.success(p.snapshot_count > 0 ? `发布记录已删除，同时删除了 ${p.snapshot_count} 条快照` : '发布记录已删除');
    } catch (err) {
      message.error(errorMessage(err));
    } finally {
      setDeletingId(null);
    }
  };

  const columns: ColumnsType<PublishRecord> = [
    {
      title: '标题',
      dataIndex: 'title',
      key: 'title',
      width: 180,
      render: (_, p) => (
        <div className="cell-main">
          <Button
            type="link"
            className="link-btn cell-title-link"
            onClick={() => navigate(`/publishes/${encodeURIComponent(p.id)}`)}
          >
            {p.title}
          </Button>
          {p.caption ? <div className="cell-sub">{p.caption}</div> : null}
        </div>
      ),
    },
    {
      title: '关联脚本 / 选题',
      key: 'script',
      width: 150,
      render: (_, p) => (
        <div className="cell-main">
          <div className="cell-title">{p.script_title || '—'}</div>
          <div className="cell-sub">{p.topic_title || '—'}</div>
        </div>
      ),
    },
    {
      title: '内容类型',
      dataIndex: 'content_type',
      key: 'content_type',
      width: 84,
      render: (v: string) => (v ? <span className="type-chip">{v}</span> : <span className="muted">—</span>),
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 74,
      render: (v: string) => <ColorTag value={v} />,
    },
    {
      title: '发布日期',
      dataIndex: 'publish_at',
      key: 'publish_at',
      width: 92,
      render: (_, p) => {
        const d = publishDateStr(p);
        return d ? <span>{d}</span> : <span className="muted">未发布</span>;
      },
    },
    {
      title: '最新播放',
      key: 'plays',
      width: 114,
      align: 'right',
      render: (_, p) => {
        const m = snapshotMetrics(p.latest_snapshot);
        if (!p.latest_snapshot) return <span className="muted">未录快照</span>;
        return (
          <Tooltip
            title={`赞 ${fmtNumber(m.likes)} · 评 ${fmtNumber(m.comments)} · 藏 ${fmtNumber(m.favorites)} · 转 ${fmtNumber(m.shares)}`}
          >
            <div className="cell-main" style={{ alignItems: 'flex-end' }}>
              <div className="cell-title">{fmtNumber(m.plays)}</div>
              <div className="cell-sub">
                赞{fmtCompact(m.likes)} 评{fmtCompact(m.comments)} 藏{fmtCompact(m.favorites)} 转{fmtCompact(m.shares)}
              </div>
            </div>
          </Tooltip>
        );
      },
    },
    {
      title: '互动率',
      key: 'rate',
      width: 72,
      align: 'right',
      render: (_, p) => {
        if (!p.latest_snapshot) return <span className="muted">—</span>;
        const m = snapshotMetrics(p.latest_snapshot);
        return <span>{m.rateDisplay}</span>;
      },
    },
    {
      title: '快照',
      dataIndex: 'snapshot_count',
      key: 'snapshot_count',
      width: 56,
      align: 'center',
      render: (v: number) => (v > 0 ? v : <span className="muted">0</span>),
    },
    {
      title: '复盘',
      key: 'review',
      width: 74,
      render: (_, p) =>
        isReviewed(p) ? (
          <Tag color="green" className="tag-reset">
            已复盘
          </Tag>
        ) : (
          <Tag className="tag-reset">待复盘</Tag>
        ),
    },
    {
      title: '操作',
      key: 'actions',
      width: 168,
      fixed: 'right',
      render: (_, p) => (
        <Space size={0} wrap>
          <Button
            type="link"
            size="small"
            icon={<EyeOutlined />}
            onClick={() => navigate(`/publishes/${encodeURIComponent(p.id)}`)}
          >
            查看
          </Button>
          <Button
            type="link"
            size="small"
            icon={<EditOutlined />}
            onClick={() => {
              setEditing(p);
              setFormOpen(true);
            }}
          >
            编辑
          </Button>
          <Popconfirm
            title="删除发布记录"
            description={
              p.snapshot_count > 0
                ? `将同时级联删除该记录下的 ${p.snapshot_count} 条指标快照，操作不可恢复。确认删除？`
                : '确认删除该发布记录？操作不可恢复。'
            }
            okText="确认删除"
            cancelText="取消"
            okButtonProps={{ danger: true, loading: deletingId === p.id }}
            onConfirm={() => handleDelete(p)}
          >
            <Button type="link" size="small" danger icon={<DeleteOutlined />} loading={deletingId === p.id}>
              删除
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <div className="page">
      <PageHeader
        title="发布复盘"
        subtitle="记录每条内容的发布与数据快照，沉淀可复用的经验"
        extra={
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            新建发布记录
          </Button>
        }
      />

      {publishesQ.isLoading ? (
        <LoadingBlock rows={6} />
      ) : publishesQ.isError ? (
        <ErrorBlock error={publishesQ.error} onRetry={() => publishesQ.refetch()} />
      ) : (
        <Card className="table-card">
          {onlyNoSnapshot ? (
            <div className="filter-banner">
              <span>
                <Tag color="orange" className="tag-reset">
                  未录快照
                </Tag>
                当前仅显示已发布但还没有指标快照的记录（{filtered.length} 条）
              </span>
              <Button type="link" size="small" onClick={() => setOnlyNoSnapshot(false)}>
                取消该筛选
              </Button>
            </div>
          ) : null}
          <div className="toolbar">
            <Space wrap size={10}>
              <Input
                allowClear
                prefix={<SearchOutlined className="muted" />}
                placeholder="搜索标题 / 脚本 / 选题 / 复盘"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                style={{ width: 230 }}
              />
              <Select
                allowClear
                placeholder="全部状态"
                value={statusFilter || undefined}
                onChange={(v) => setStatusFilter(v ?? '')}
                style={{ width: 112 }}
                options={PUBLISH_STATUSES.map((v) => ({ value: v, label: v }))}
              />
              <Select
                allowClear
                placeholder="全部类型"
                value={typeFilter || undefined}
                onChange={(v) => setTypeFilter(v ?? '')}
                style={{ width: 118 }}
                options={CONTENT_TYPES.map((v) => ({ value: v, label: v }))}
              />
              <Select
                allowClear
                placeholder="复盘状态"
                value={reviewedFilter || undefined}
                onChange={(v) => setReviewedFilter(v ?? '')}
                style={{ width: 118 }}
                options={[
                  { value: 'yes', label: '已复盘' },
                  { value: 'no', label: '待复盘' },
                ]}
              />
              <Select
                value={sortBy}
                onChange={setSortBy}
                style={{ width: 152 }}
                options={[
                  { value: 'publish_desc', label: '发布日期 ↓' },
                  { value: 'publish_asc', label: '发布日期 ↑' },
                  { value: 'plays_desc', label: '最新播放 ↓' },
                  { value: 'plays_asc', label: '最新播放 ↑' },
                  { value: 'created_desc', label: '创建时间 ↓' },
                ]}
              />
              <span className="switch-label">
                <Switch size="small" checked={onlyNoSnapshot} onChange={setOnlyNoSnapshot} />
                仅看未录快照
              </span>
              {hasFilter ? (
                <Button type="link" onClick={resetFilters} style={{ paddingInline: 4 }}>
                  重置筛选
                </Button>
              ) : null}
            </Space>
            <span className="toolbar-count">
              共 {filtered.length} 条{publishes.length !== filtered.length ? ` / ${publishes.length}` : ''}
            </span>
          </div>

          {publishes.length === 0 ? (
            <EmptyBlock description="还没有发布记录，发布第一条内容后开始记录数据吧">
              <Button type="primary" icon={<SendOutlined />} onClick={openCreate}>
                新建发布记录
              </Button>
            </EmptyBlock>
          ) : (
            <Table<PublishRecord>
              rowKey="id"
              size="middle"
              columns={columns}
              dataSource={filtered}
              scroll={{ x: 1040 }}
              pagination={{
                pageSize: 10,
                showSizeChanger: true,
                pageSizeOptions: [10, 20, 50],
                showTotal: (total) => `共 ${total} 条`,
              }}
              locale={{
                emptyText: (
                  <EmptyBlock compact description={onlyNoSnapshot ? '没有未录快照的发布记录' : '没有符合条件的发布记录'}>
                    <Button size="small" onClick={resetFilters}>
                      重置筛选
                    </Button>
                  </EmptyBlock>
                ),
              }}
            />
          )}
        </Card>
      )}

      <PublishFormModal
        open={formOpen}
        publish={editing}
        scripts={scripts}
        defaultScriptId={defaultScriptId}
        onCancel={() => {
          setFormOpen(false);
          setEditing(null);
          setDefaultScriptId(null);
        }}
        onSaved={() => {
          setFormOpen(false);
          setEditing(null);
          setDefaultScriptId(null);
          invalidate();
        }}
      />
    </div>
  );
}
