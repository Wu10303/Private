import { useEffect, useMemo, useState } from 'react';
import { App, Button, Card, Input, Popconfirm, Select, Space, Table, Tooltip } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  DeleteOutlined,
  EditOutlined,
  FileAddOutlined,
  PlusOutlined,
  SearchOutlined,
  BulbOutlined,
} from '@ant-design/icons';
import { useNavigate, useSearchParams } from 'react-router-dom';
import dayjs from 'dayjs';
import PageHeader from '../components/PageHeader';
import TopicFormModal from '../components/TopicFormModal';
import { PriorityTag, TagList, ColorTag } from '../components/Tags';
import { EmptyBlock, ErrorBlock, LoadingBlock } from '../components/DataState';
import { useInvalidateAll, useTopics } from '../api/hooks';
import { api } from '../api';
import { errorMessage, fmtDateTime } from '../utils/format';
import type { ID, Topic } from '../types';
import { CONTENT_TYPES, TOPIC_STATUSES } from '../types';

const PRIORITY_RANK: Record<string, number> = { 高: 0, 中: 1, 低: 2 };

export default function TopicsPage() {
  const { message } = App.useApp();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const topicsQ = useTopics();
  const invalidate = useInvalidateAll();

  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [typeFilter, setTypeFilter] = useState<string>('');
  const [priorityFilter, setPriorityFilter] = useState<string>('');
  const [sortBy, setSortBy] = useState('updated_desc');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Topic | null>(null);
  const [creatingId, setCreatingId] = useState<ID | null>(null);
  const [deletingId, setDeletingId] = useState<ID | null>(null);

  const statusParam = searchParams.get('status');
  const newParam = searchParams.get('new');

  useEffect(() => {
    if (statusParam && (TOPIC_STATUSES as readonly string[]).includes(statusParam)) {
      setStatusFilter(statusParam);
    }
  }, [statusParam]);

  useEffect(() => {
    if (newParam === '1') {
      setEditing(null);
      setModalOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete('new');
      setSearchParams(next, { replace: true });
    }
  }, [newParam, searchParams, setSearchParams]);

  const topics = topicsQ.data ?? [];

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    let list = topics.filter((t) => {
      if (kw) {
        const hay = [t.title, t.hook, t.notes, t.tags.join(' ')].join(' ').toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      if (statusFilter && t.status !== statusFilter) return false;
      if (typeFilter && t.content_type !== typeFilter) return false;
      if (priorityFilter && t.priority !== priorityFilter) return false;
      return true;
    });
    list = [...list];
    if (sortBy === 'updated_desc') {
      list.sort((a, b) => dayjs(b.updated_at).valueOf() - dayjs(a.updated_at).valueOf());
    } else if (sortBy === 'updated_asc') {
      list.sort((a, b) => dayjs(a.updated_at).valueOf() - dayjs(b.updated_at).valueOf());
    } else if (sortBy === 'priority') {
      list.sort(
        (a, b) =>
          (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9) ||
          dayjs(b.updated_at).valueOf() - dayjs(a.updated_at).valueOf(),
      );
    } else if (sortBy === 'title') {
      list.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'));
    }
    return list;
  }, [topics, keyword, statusFilter, typeFilter, priorityFilter, sortBy]);

  const hasFilter = Boolean(keyword || statusFilter || typeFilter || priorityFilter);

  const resetFilters = () => {
    setKeyword('');
    setStatusFilter('');
    setTypeFilter('');
    setPriorityFilter('');
  };

  const handleCreateScript = async (topic: Topic) => {
    setCreatingId(topic.id);
    try {
      const script = await api.createScriptFromTopic(topic.id);
      invalidate();
      message.success(
        topic.status === '灵感'
          ? `已创建脚本「${script.title}」，选题状态已更新为「已立项」`
          : `已创建脚本「${script.title}」`,
      );
      navigate(`/scripts/${encodeURIComponent(script.id)}`);
    } catch (err) {
      message.error(errorMessage(err));
    } finally {
      setCreatingId(null);
    }
  };

  const handleDelete = async (topic: Topic) => {
    setDeletingId(topic.id);
    try {
      await api.deleteTopic(topic.id);
      invalidate();
      message.success('选题已删除');
    } catch (err) {
      message.error(errorMessage(err));
    } finally {
      setDeletingId(null);
    }
  };

  const columns: ColumnsType<Topic> = [
    {
      title: '标题',
      dataIndex: 'title',
      key: 'title',
      width: 220,
      render: (_, t) => (
        <div className="cell-main">
          <div className="cell-title">{t.title}</div>
          {t.hook ? <div className="cell-sub">{t.hook}</div> : null}
        </div>
      ),
    },
    {
      title: '内容类型',
      dataIndex: 'content_type',
      key: 'content_type',
      width: 92,
      render: (v: string) => <span className="type-chip">{v}</span>,
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 80,
      render: (v: string) => <ColorTag value={v} />,
    },
    {
      title: '优先级',
      dataIndex: 'priority',
      key: 'priority',
      width: 72,
      render: (v: string) => <PriorityTag value={v} />,
    },
    {
      title: '标签',
      dataIndex: 'tags',
      key: 'tags',
      width: 150,
      render: (tags: string[]) => <TagList tags={tags} max={3} />,
    },
    {
      title: '关联脚本数',
      dataIndex: 'script_count',
      key: 'script_count',
      width: 88,
      align: 'center',
      render: (v: number, t) =>
        v > 0 ? (
          <Button
            type="link"
            size="small"
            className="link-btn"
            onClick={() => navigate(`/scripts?topic=${encodeURIComponent(t.id)}`)}
          >
            {v}
          </Button>
        ) : (
          <span className="muted">0</span>
        ),
    },
    {
      title: '更新时间',
      dataIndex: 'updated_at',
      key: 'updated_at',
      width: 126,
      render: (v: string) => <span className="cell-time">{fmtDateTime(v)}</span>,
    },
    {
      title: '操作',
      key: 'actions',
      width: 216,
      fixed: 'right',
      render: (_, t) => {
        const disabledDelete = t.script_count > 0;
        return (
          <Space size={2} wrap>
            <Button
              type="link"
              size="small"
              icon={<EditOutlined />}
              onClick={() => {
                setEditing(t);
                setModalOpen(true);
              }}
            >
              编辑
            </Button>
            <Button
              type="link"
              size="small"
              icon={<FileAddOutlined />}
              loading={creatingId === t.id}
              onClick={() => handleCreateScript(t)}
            >
              创建脚本
            </Button>
            {disabledDelete ? (
              <Tooltip title={`该选题下仍有 ${t.script_count} 个关联脚本，无法删除`}>
                <Button type="link" size="small" danger icon={<DeleteOutlined />} disabled>
                  删除
                </Button>
              </Tooltip>
            ) : (
              <Popconfirm
                title="删除选题"
                description={`确认删除选题「${t.title}」？删除后不可恢复。`}
                okText="删除"
                cancelText="取消"
                okButtonProps={{ danger: true, loading: deletingId === t.id }}
                onConfirm={() => handleDelete(t)}
              >
                <Button type="link" size="small" danger icon={<DeleteOutlined />} loading={deletingId === t.id}>
                  删除
                </Button>
              </Popconfirm>
            )}
          </Space>
        );
      },
    },
  ];

  return (
    <div className="page">
      <PageHeader
        title="选题库"
        subtitle="收集灵感、跟进立项，把好点子变成可拍的内容"
        extra={
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              setEditing(null);
              setModalOpen(true);
            }}
          >
            新建选题
          </Button>
        }
      />

      {topicsQ.isLoading ? (
        <LoadingBlock rows={6} />
      ) : topicsQ.isError ? (
        <ErrorBlock error={topicsQ.error} onRetry={() => topicsQ.refetch()} />
      ) : (
        <Card className="table-card">
          <div className="toolbar">
            <Space wrap size={10}>
              <Input
                allowClear
                prefix={<SearchOutlined className="muted" />}
                placeholder="搜索标题 / 概述 / 标签"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                style={{ width: 230 }}
              />
              <Select
                allowClear
                placeholder="全部状态"
                value={statusFilter || undefined}
                onChange={(v) => setStatusFilter(v ?? '')}
                style={{ width: 124 }}
                options={TOPIC_STATUSES.map((v) => ({ value: v, label: v }))}
              />
              <Select
                allowClear
                placeholder="全部类型"
                value={typeFilter || undefined}
                onChange={(v) => setTypeFilter(v ?? '')}
                style={{ width: 124 }}
                options={CONTENT_TYPES.map((v) => ({ value: v, label: v }))}
              />
              <Select
                allowClear
                placeholder="全部优先级"
                value={priorityFilter || undefined}
                onChange={(v) => setPriorityFilter(v ?? '')}
                style={{ width: 122 }}
                options={['高', '中', '低'].map((v) => ({ value: v, label: v }))}
              />
              <Select
                value={sortBy}
                onChange={setSortBy}
                style={{ width: 148 }}
                options={[
                  { value: 'updated_desc', label: '按更新时间 ↓' },
                  { value: 'updated_asc', label: '按更新时间 ↑' },
                  { value: 'priority', label: '按优先级' },
                  { value: 'title', label: '按标题' },
                ]}
              />
              {hasFilter ? (
                <Button type="link" onClick={resetFilters} style={{ paddingInline: 4 }}>
                  重置筛选
                </Button>
              ) : null}
            </Space>
            <span className="toolbar-count">
              共 {filtered.length} 条{topics.length !== filtered.length ? ` / ${topics.length}` : ''}
            </span>
          </div>

          {topics.length === 0 ? (
            <EmptyBlock description="还没有选题，先记下第一个灵感吧">
              <Button
                type="primary"
                icon={<BulbOutlined />}
                onClick={() => {
                  setEditing(null);
                  setModalOpen(true);
                }}
              >
                新建选题
              </Button>
            </EmptyBlock>
          ) : (
            <Table<Topic>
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
                  <EmptyBlock compact description="没有符合条件的选题">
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

      <TopicFormModal
        open={modalOpen}
        topic={editing}
        onCancel={() => setModalOpen(false)}
        onSaved={() => {
          setModalOpen(false);
          setEditing(null);
          invalidate();
        }}
      />
    </div>
  );
}
