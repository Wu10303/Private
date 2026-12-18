import { useEffect, useMemo, useState } from 'react';
import { App, Button, Card, Input, Popconfirm, Select, Space, Table, Tooltip } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  DeleteOutlined,
  EditOutlined,
  ImportOutlined,
  PlusOutlined,
  SearchOutlined,
  FileTextOutlined,
} from '@ant-design/icons';
import { useNavigate, useSearchParams } from 'react-router-dom';
import dayjs from 'dayjs';
import PageHeader from '../components/PageHeader';
import ScriptCreateModal from '../components/ScriptCreateModal';
import ScriptImportWizard from '../components/ScriptImportWizard';
import { ColorTag } from '../components/Tags';
import { EmptyBlock, ErrorBlock, LoadingBlock } from '../components/DataState';
import { api } from '../api';
import { useInvalidateAll, useScripts, useTopics } from '../api/hooks';
import { errorMessage, fmtDateTime, fmtSeconds, shotDuration } from '../utils/format';
import type { Script, ScriptImportResult } from '../types';
import { CONTENT_TYPES, SCRIPT_STATUSES } from '../types';

function scriptEstimatedDuration(s: Script): number {
  if (s.shot_list.length > 0) return shotDuration(s.shot_list);
  return Number(s.duration_sec) || 0;
}

export default function ScriptsPage() {
  const { message, modal } = App.useApp();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const scriptsQ = useScripts();
  const topicsQ = useTopics();
  const invalidate = useInvalidateAll();

  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [topicFilter, setTopicFilter] = useState('');
  const [sortBy, setSortBy] = useState('updated_desc');
  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const newParam = searchParams.get('new');
  const topicParam = searchParams.get('topic');
  const topics = topicsQ.data ?? [];
  const scripts = scriptsQ.data ?? [];

  useEffect(() => {
    if (topicParam) {
      setTopicFilter(topicParam);
    }
  }, [topicParam]);

  useEffect(() => {
    if (newParam !== '1') return;
    if (topicsQ.isLoading) return;
    const next = new URLSearchParams(searchParams);
    next.delete('new');
    setSearchParams(next, { replace: true });
    if (topics.length === 0) {
      modal.confirm({
        title: '还没有选题',
        content: '脚本必须挂在一个选题下，先创建选题后再新建脚本。',
        okText: '去新建选题',
        cancelText: '取消',
        onOk: () => navigate('/topics?new=1'),
      });
      return;
    }
    setCreateOpen(true);
  }, [newParam, topicsQ.isLoading, topics.length, searchParams, setSearchParams, modal, navigate]);

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    let list = scripts.filter((s) => {
      if (kw) {
        const hay = [s.title, s.cover_text, s.caption, s.bgm, s.notes, s.topic_title, s.hashtags.join(' ')]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      if (statusFilter && s.status !== statusFilter) return false;
      if (typeFilter && s.topic_content_type !== typeFilter) return false;
      if (topicFilter && s.topic_id !== topicFilter) return false;
      return true;
    });
    list = [...list];
    if (sortBy === 'updated_desc') {
      list.sort((a, b) => dayjs(b.updated_at).valueOf() - dayjs(a.updated_at).valueOf());
    } else if (sortBy === 'updated_asc') {
      list.sort((a, b) => dayjs(a.updated_at).valueOf() - dayjs(b.updated_at).valueOf());
    } else if (sortBy === 'title') {
      list.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'));
    } else if (sortBy === 'duration_desc') {
      list.sort((a, b) => scriptEstimatedDuration(b) - scriptEstimatedDuration(a));
    } else if (sortBy === 'duration_asc') {
      list.sort((a, b) => scriptEstimatedDuration(a) - scriptEstimatedDuration(b));
    }
    return list;
  }, [scripts, keyword, statusFilter, typeFilter, topicFilter, sortBy]);

  const hasFilter = Boolean(keyword || statusFilter || typeFilter || topicFilter);

  const resetFilters = () => {
    setKeyword('');
    setStatusFilter('');
    setTypeFilter('');
    setTopicFilter('');
    if (searchParams.get('topic')) {
      const next = new URLSearchParams(searchParams);
      next.delete('topic');
      setSearchParams(next, { replace: true });
    }
  };

  const openCreate = () => {
    if (topicsQ.isLoading) return;
    if (topics.length === 0) {
      modal.confirm({
        title: '还没有选题',
        content: '脚本必须挂在一个选题下，先创建选题后再新建脚本。',
        okText: '去新建选题',
        cancelText: '取消',
        onOk: () => navigate('/topics?new=1'),
      });
      return;
    }
    setCreateOpen(true);
  };

  const handleDelete = async (s: Script) => {
    setDeletingId(s.id);
    try {
      await api.deleteScript(s.id);
      invalidate();
      message.success('脚本已删除，关联排期已解除关联');
    } catch (err) {
      message.error(errorMessage(err));
    } finally {
      setDeletingId(null);
    }
  };

  const handleImported = (result: ScriptImportResult) => {
    invalidate();
    setImportOpen(false);
    modal.success({
      title: '脚本导入成功',
      width: 460,
      content: (
        <div className="import-result">
          <p>
            成功导入 <strong>{result.imported}</strong> 条脚本。
          </p>
          <p>
            新建选题 <strong>{result.topics_created}</strong> 个，命中导入前已有选题{' '}
            <strong>{result.topics_matched}</strong> 次（按脚本条数计）。
          </p>
        </div>
      ),
    });
  };

  const columns: ColumnsType<Script> = [
    {
      title: '标题',
      dataIndex: 'title',
      key: 'title',
      width: 240,
      render: (_, s) => (
        <div className="cell-main">
          <Button
            type="link"
            className="link-btn cell-title-link"
            onClick={() => navigate(`/scripts/${encodeURIComponent(s.id)}`)}
          >
            {s.title}
          </Button>
          {s.cover_text ? <div className="cell-sub">封面：{s.cover_text}</div> : null}
        </div>
      ),
    },
    {
      title: '所属选题',
      dataIndex: 'topic_title',
      key: 'topic_title',
      width: 166,
      render: (v: string) => v || <span className="muted">—</span>,
    },
    {
      title: '内容类型',
      dataIndex: 'topic_content_type',
      key: 'topic_content_type',
      width: 88,
      render: (v: string) => (v ? <span className="type-chip">{v}</span> : <span className="muted">—</span>),
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 78,
      render: (v: string) => <ColorTag value={v} />,
    },
    {
      title: '预计时长',
      key: 'duration',
      width: 92,
      align: 'right',
      sorter: false,
      render: (_, s) => (
        <Tooltip title={`分镜合计 ${fmtSeconds(shotDuration(s.shot_list))}`}>
          <span>{fmtSeconds(scriptEstimatedDuration(s))}</span>
        </Tooltip>
      ),
    },
    {
      title: '分镜数',
      key: 'shots',
      width: 68,
      align: 'center',
      render: (_, s) => s.shot_list.length,
    },
    {
      title: '更新时间',
      dataIndex: 'updated_at',
      key: 'updated_at',
      width: 124,
      render: (v: string) => <span className="cell-time">{fmtDateTime(v)}</span>,
    },
    {
      title: '操作',
      key: 'actions',
      width: 184,
      fixed: 'right',
      render: (_, s) => {
        const blocked = s.publish_count > 0;
        return (
          <Space size={2}>
            <Button
              type="link"
              size="small"
              icon={<EditOutlined />}
              onClick={() => navigate(`/scripts/${encodeURIComponent(s.id)}`)}
            >
              编辑
            </Button>
            {blocked ? (
              <Tooltip title={`该脚本已关联 ${s.publish_count} 条发布记录，无法删除`}>
                <Button type="link" size="small" danger icon={<DeleteOutlined />} disabled>
                  删除
                </Button>
              </Tooltip>
            ) : (
              <Popconfirm
                title="删除脚本"
                description={`确认删除脚本「${s.title}」？关联排期会解除关联，操作不可恢复。`}
                okText="删除"
                cancelText="取消"
                okButtonProps={{ danger: true, loading: deletingId === s.id }}
                onConfirm={() => handleDelete(s)}
              >
                <Button type="link" size="small" danger icon={<DeleteOutlined />} loading={deletingId === s.id}>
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
        title="脚本库"
        subtitle="管理分镜脚本、封面文案与话题，随时准备开拍"
        extra={
          <Space wrap>
            <Button icon={<ImportOutlined />} onClick={() => setImportOpen(true)}>
              批量导入
            </Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
              新建脚本
            </Button>
          </Space>
        }
      />

      {scriptsQ.isLoading || topicsQ.isLoading ? (
        <LoadingBlock rows={6} />
      ) : scriptsQ.isError ? (
        <ErrorBlock error={scriptsQ.error} onRetry={() => scriptsQ.refetch()} />
      ) : (
        <Card className="table-card">
          <div className="toolbar">
            <Space wrap size={10}>
              <Input
                allowClear
                prefix={<SearchOutlined className="muted" />}
                placeholder="搜索标题 / 选题 / 文案 / 话题"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                style={{ width: 230 }}
              />
              <Select
                allowClear
                placeholder="全部状态"
                value={statusFilter || undefined}
                onChange={(v) => setStatusFilter(v ?? '')}
                style={{ width: 118 }}
                options={SCRIPT_STATUSES.map((v) => ({ value: v, label: v }))}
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
                showSearch
                optionFilterProp="label"
                placeholder="全部选题"
                value={topicFilter || undefined}
                onChange={(v) => setTopicFilter(v ?? '')}
                style={{ width: 180 }}
                options={topics.map((t) => ({ value: t.id, label: t.title }))}
              />
              <Select
                value={sortBy}
                onChange={setSortBy}
                style={{ width: 150 }}
                options={[
                  { value: 'updated_desc', label: '按更新时间 ↓' },
                  { value: 'updated_asc', label: '按更新时间 ↑' },
                  { value: 'duration_desc', label: '按时长 ↓' },
                  { value: 'duration_asc', label: '按时长 ↑' },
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
              共 {filtered.length} 条{scripts.length !== filtered.length ? ` / ${scripts.length}` : ''}
            </span>
          </div>

          {scripts.length === 0 ? (
            <EmptyBlock description="还没有脚本，从选题创建或批量导入吧">
              <Space>
                <Button icon={<ImportOutlined />} onClick={() => setImportOpen(true)}>
                  批量导入
                </Button>
                <Button type="primary" icon={<FileTextOutlined />} onClick={openCreate}>
                  新建脚本
                </Button>
              </Space>
            </EmptyBlock>
          ) : (
            <Table<Script>
              rowKey="id"
              size="middle"
              columns={columns}
              dataSource={filtered}
              scroll={{ x: 1020 }}
              pagination={{
                pageSize: 10,
                showSizeChanger: true,
                pageSizeOptions: [10, 20, 50],
                showTotal: (total) => `共 ${total} 条`,
              }}
              locale={{
                emptyText: (
                  <EmptyBlock compact description="没有符合条件的脚本">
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

      <ScriptCreateModal
        open={createOpen}
        topics={topics}
        defaultTopicId={topicFilter || null}
        onCancel={() => setCreateOpen(false)}
        onSaved={(script) => {
          setCreateOpen(false);
          invalidate();
          navigate(`/scripts/${encodeURIComponent(script.id)}`);
        }}
      />
      <ScriptImportWizard open={importOpen} onCancel={() => setImportOpen(false)} onImported={handleImported} />
    </div>
  );
}
