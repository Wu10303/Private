import { useState } from 'react';
import {
  App,
  Alert,
  Button,
  Card,
  Col,
  Descriptions,
  Empty,
  Popconfirm,
  Row,
  Space,
  Table,
  Tag,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  ArrowLeftOutlined,
  DeleteOutlined,
  EditOutlined,
  ExportOutlined,
  PlusOutlined,
} from '@ant-design/icons';
import { useNavigate, useParams } from 'react-router-dom';
import dayjs from 'dayjs';
import PageHeader from '../components/PageHeader';
import PublishFormModal from '../components/PublishFormModal';
import SnapshotFormModal from '../components/SnapshotFormModal';
import { ColorTag, TagList } from '../components/Tags';
import { ErrorBlock, LoadingBlock } from '../components/DataState';
import { api } from '../api';
import { useInvalidateAll, usePublish, useScripts } from '../api/hooks';
import {
  errorMessage,
  fmtCompletion,
  fmtDateTime,
  fmtNumber,
  fmtRate,
  isReviewed,
  publishDateStr,
  snapshotMetrics,
  sortSnapshotsDesc,
} from '../utils/format';
import type { MetricSnapshot } from '../types';

export default function PublishDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { message } = App.useApp();
  const publishQ = usePublish(id);
  const scriptsQ = useScripts();
  const invalidate = useInvalidateAll();

  const [editOpen, setEditOpen] = useState(false);
  const [snapshotOpen, setSnapshotOpen] = useState(false);
  const [editingSnapshot, setEditingSnapshot] = useState<MetricSnapshot | null>(null);
  const [deletingSnapshotId, setDeletingSnapshotId] = useState<string | null>(null);
  const [deletingPublish, setDeletingPublish] = useState(false);

  const publish = publishQ.data;
  const scripts = scriptsQ.data ?? [];

  if (publishQ.isLoading) {
    return (
      <div className="page">
        <LoadingBlock rows={8} />
      </div>
    );
  }

  if (publishQ.isError || !publish) {
    return (
      <div className="page">
        <PageHeader
          title="发布记录详情"
          extra={
            <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/publishes')}>
              返回发布复盘
            </Button>
          }
        />
        <ErrorBlock error={publishQ.error} onRetry={() => publishQ.refetch()} />
      </div>
    );
  }

  const latest = publish.latest_snapshot;
  const latestMetrics = snapshotMetrics(latest);
  const sortedSnapshots = sortSnapshotsDesc(publish.snapshots);
  const safeUrl = /^https?:\/\//i.test(publish.video_url) ? publish.video_url : '';

  const openAddSnapshot = () => {
    setEditingSnapshot(null);
    setSnapshotOpen(true);
  };

  const openEditSnapshot = (s: MetricSnapshot) => {
    setEditingSnapshot(s);
    setSnapshotOpen(true);
  };

  const handleDeleteSnapshot = async (s: MetricSnapshot) => {
    if (!publish) return;
    setDeletingSnapshotId(s.id);
    try {
      await api.deleteSnapshot(publish.id, s.id);
      invalidate();
      message.success(`已删除「${s.checkpoint}」节点快照`);
    } catch (err) {
      message.error(errorMessage(err));
    } finally {
      setDeletingSnapshotId(null);
    }
  };

  const handleDeletePublish = async () => {
    if (!publish) return;
    setDeletingPublish(true);
    try {
      await api.deletePublish(publish.id);
      invalidate();
      message.success('发布记录已删除');
      navigate('/publishes');
    } catch (err) {
      message.error(errorMessage(err));
    } finally {
      setDeletingPublish(false);
    }
  };

  const snapshotColumns: ColumnsType<MetricSnapshot> = [
    {
      title: '节点',
      dataIndex: 'checkpoint',
      key: 'checkpoint',
      width: 78,
      render: (v: string) => <ColorTag value={v} />,
    },
    {
      title: '采集时间',
      dataIndex: 'captured_at',
      key: 'captured_at',
      width: 140,
      render: (v: string) => <span className="cell-time">{fmtDateTime(v)}</span>,
    },
    {
      title: '播放',
      dataIndex: 'plays',
      key: 'plays',
      width: 90,
      align: 'right',
      render: (v: number) => fmtNumber(v),
    },
    {
      title: '点赞',
      dataIndex: 'likes',
      key: 'likes',
      width: 80,
      align: 'right',
      render: (v: number) => fmtNumber(v),
    },
    {
      title: '评论',
      dataIndex: 'comments',
      key: 'comments',
      width: 72,
      align: 'right',
      render: (v: number) => fmtNumber(v),
    },
    {
      title: '收藏',
      dataIndex: 'favorites',
      key: 'favorites',
      width: 72,
      align: 'right',
      render: (v: number) => fmtNumber(v),
    },
    {
      title: '转发',
      dataIndex: 'shares',
      key: 'shares',
      width: 72,
      align: 'right',
      render: (v: number) => fmtNumber(v),
    },
    {
      title: '涨粉',
      dataIndex: 'followers_gained',
      key: 'followers_gained',
      width: 72,
      align: 'right',
      render: (v: number) => fmtNumber(v),
    },
    {
      title: '完播率',
      dataIndex: 'completion_rate',
      key: 'completion_rate',
      width: 82,
      align: 'right',
      render: (v: number | null) => fmtCompletion(v),
    },
    {
      title: '互动率',
      key: 'rate',
      width: 88,
      align: 'right',
      render: (_, s) => snapshotMetrics(s).rateDisplay,
    },
    {
      title: '备注',
      dataIndex: 'notes',
      key: 'notes',
      width: 120,
      render: (v: string) => v || <span className="muted">—</span>,
    },
    {
      title: '操作',
      key: 'actions',
      width: 136,
      fixed: 'right',
      render: (_, s) => (
        <Space size={0}>
          <Button type="link" size="small" icon={<EditOutlined />} onClick={() => openEditSnapshot(s)}>
            编辑
          </Button>
          <Popconfirm
            title="删除快照"
            description={`确认删除「${s.checkpoint}」节点的快照？`}
            okText="删除"
            cancelText="取消"
            okButtonProps={{ danger: true }}
            onConfirm={() => handleDeleteSnapshot(s)}
          >
            <Button type="link" size="small" danger icon={<DeleteOutlined />} loading={deletingSnapshotId === s.id}>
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
        title={
          <span className="detail-title">
            {publish.title}
            <span style={{ marginLeft: 10, verticalAlign: 'middle' }}>
              <ColorTag value={publish.status} />
            </span>
          </span>
        }
        subtitle={
          <span>
            关联脚本：{publish.script_title || '—'} · 选题：{publish.topic_title || '—'} · 创建于{' '}
            {fmtDateTime(publish.created_at)}
          </span>
        }
        extra={
          <Space wrap>
            <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/publishes')}>
              返回列表
            </Button>
            <Button icon={<EditOutlined />} onClick={() => setEditOpen(true)}>
              编辑发布记录
            </Button>
            <Popconfirm
              title="删除发布记录"
              description={
                publish.snapshot_count > 0
                  ? `将同时级联删除该记录下的 ${publish.snapshot_count} 条指标快照，操作不可恢复。确认删除？`
                  : '确认删除该发布记录？操作不可恢复。'
              }
              okText="确认删除"
              cancelText="取消"
              okButtonProps={{ danger: true }}
              onConfirm={handleDeletePublish}
            >
              <Button danger icon={<DeleteOutlined />} loading={deletingPublish}>
                删除发布记录
              </Button>
            </Popconfirm>
          </Space>
        }
      />

      <Row gutter={[16, 16]}>
        <Col xs={24} xl={13}>
          <Card className="table-card" title="发布信息">
            <Descriptions column={2} size="small" labelStyle={{ width: 92, color: '#6b7280' }}>
              <Descriptions.Item label="发布状态">
                <ColorTag value={publish.status} />
              </Descriptions.Item>
              <Descriptions.Item label="内容类型">
                {publish.content_type ? <span className="type-chip">{publish.content_type}</span> : <span className="muted">—</span>}
              </Descriptions.Item>
              <Descriptions.Item label="发布日期">
                {publish.publish_at ? `${publishDateStr(publish)} ${dayjs(publish.publish_at).format('HH:mm')}` : <span className="muted">未填写</span>}
              </Descriptions.Item>
              <Descriptions.Item label="更新时间">{fmtDateTime(publish.updated_at)}</Descriptions.Item>
              <Descriptions.Item label="关联脚本" span={2}>
                {publish.script_id ? (
                  <Button
                    type="link"
                    size="small"
                    className="link-btn"
                    onClick={() => navigate(`/scripts/${encodeURIComponent(publish.script_id)}`)}
                  >
                    {publish.script_title || publish.script_id}
                  </Button>
                ) : (
                  <span className="muted">—</span>
                )}
                <span className="muted" style={{ marginLeft: 12 }}>
                  选题：{publish.topic_title || '—'}
                </span>
              </Descriptions.Item>
              <Descriptions.Item label="视频链接" span={2}>
                {publish.video_url ? (
                  safeUrl ? (
                    <a href={safeUrl} target="_blank" rel="noopener noreferrer" className="ext-link">
                      {publish.video_url} <ExportOutlined />
                    </a>
                  ) : (
                    <span>{publish.video_url}</span>
                  )
                ) : (
                  <span className="muted">未填写</span>
                )}
              </Descriptions.Item>
              <Descriptions.Item label="封面文案" span={2}>
                {publish.cover_text || <span className="muted">未填写</span>}
              </Descriptions.Item>
              <Descriptions.Item label="发布文案" span={2}>
                {publish.caption ? <div className="pre-wrap">{publish.caption}</div> : <span className="muted">未填写</span>}
              </Descriptions.Item>
              <Descriptions.Item label="话题标签" span={2}>
                <TagList tags={publish.hashtags} max={30} hash />
              </Descriptions.Item>
            </Descriptions>
          </Card>
        </Col>

        <Col xs={24} xl={11}>
          <Card
            className="table-card"
            title={`最新快照数据${latest ? `（${latest.checkpoint}）` : ''}`}
            extra={
              <Button size="small" type="primary" icon={<PlusOutlined />} onClick={openAddSnapshot}>
                添加指标快照
              </Button>
            }
          >
            {latest ? (
              <>
                <div className="snapshot-grid">
                  <div className="snapshot-cell">
                    <div className="snapshot-label">播放</div>
                    <div className="snapshot-value">{fmtNumber(latestMetrics.plays)}</div>
                  </div>
                  <div className="snapshot-cell">
                    <div className="snapshot-label">互动率</div>
                    <div className="snapshot-value accent">{latestMetrics.rateDisplay}</div>
                  </div>
                  <div className="snapshot-cell">
                    <div className="snapshot-label">点赞</div>
                    <div className="snapshot-value">{fmtNumber(latestMetrics.likes)}</div>
                  </div>
                  <div className="snapshot-cell">
                    <div className="snapshot-label">评论</div>
                    <div className="snapshot-value">{fmtNumber(latestMetrics.comments)}</div>
                  </div>
                  <div className="snapshot-cell">
                    <div className="snapshot-label">收藏</div>
                    <div className="snapshot-value">{fmtNumber(latestMetrics.favorites)}</div>
                  </div>
                  <div className="snapshot-cell">
                    <div className="snapshot-label">转发</div>
                    <div className="snapshot-value">{fmtNumber(latestMetrics.shares)}</div>
                  </div>
                  <div className="snapshot-cell">
                    <div className="snapshot-label">涨粉</div>
                    <div className="snapshot-value">{fmtNumber(latestMetrics.followers_gained)}</div>
                  </div>
                  <div className="snapshot-cell">
                    <div className="snapshot-label">完播率</div>
                    <div className="snapshot-value">{fmtCompletion(latest.completion_rate)}</div>
                  </div>
                </div>
                <div className="snapshot-foot">
                  <span>采集时间：{fmtDateTime(latest.captured_at)}</span>
                  <span>
                    互动率 =（点赞 + 评论 + 收藏 + 转发）/ 播放 ={' '}
                    {fmtNumber(latestMetrics.interactions)} / {fmtNumber(latestMetrics.plays)} = {fmtRate(latestMetrics.rate)}
                  </span>
                  {latest.notes ? <span>备注：{latest.notes}</span> : null}
                </div>
              </>
            ) : (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="还没有指标快照，记录发布后的累计数据用于复盘和看板统计"
              >
                <Button type="primary" icon={<PlusOutlined />} onClick={openAddSnapshot}>
                  添加指标快照
                </Button>
              </Empty>
            )}
            {!latest && publish.status === '待发布' ? (
              <Alert
                style={{ marginTop: 12 }}
                type="info"
                showIcon
                message="当前发布记录仍为「待发布」，待发布后记录的数据会在看板统计中按发布日期归入对应区间。"
              />
            ) : null}
          </Card>
        </Col>
      </Row>

      <Card
        className="table-card"
        style={{ marginTop: 16 }}
        title={
          <span>
            复盘记录
            {isReviewed(publish) ? (
              <Tag color="green" className="tag-reset" style={{ marginLeft: 8 }}>
                已复盘
              </Tag>
            ) : (
              <Tag className="tag-reset" style={{ marginLeft: 8 }}>
                待复盘
              </Tag>
            )}
          </span>
        }
        extra={
          <Button size="small" icon={<EditOutlined />} onClick={() => setEditOpen(true)}>
            编辑复盘
          </Button>
        }
      >
        <Row gutter={[16, 16]}>
          <Col xs={24} md={8}>
            <div className="review-section">
              <div className="review-label good">做得好</div>
              <div className="review-text">{publish.review_good || <span className="muted">未填写</span>}</div>
            </div>
          </Col>
          <Col xs={24} md={8}>
            <div className="review-section">
              <div className="review-label improve">待改进</div>
              <div className="review-text">{publish.review_improve || <span className="muted">未填写</span>}</div>
            </div>
          </Col>
          <Col xs={24} md={8}>
            <div className="review-section">
              <div className="review-label reusable">可复用钩子 / 经验</div>
              <div className="review-text">{publish.review_reusable || <span className="muted">未填写</span>}</div>
            </div>
          </Col>
        </Row>
      </Card>

      <Card
        className="table-card"
        style={{ marginTop: 16 }}
        title={
          <span>
            指标快照历史
            <span className="muted" style={{ fontWeight: 400, fontSize: 13, marginLeft: 8 }}>
              共 {publish.snapshots.length} 条，按采集时间倒序
            </span>
          </span>
        }
        extra={
          <Button size="small" type="primary" icon={<PlusOutlined />} onClick={openAddSnapshot}>
            添加指标快照
          </Button>
        }
      >
        {sortedSnapshots.length === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无指标快照">
            <Button size="small" type="primary" onClick={openAddSnapshot}>
              添加第一个快照
            </Button>
          </Empty>
        ) : (
          <Table<MetricSnapshot>
            rowKey="id"
            size="small"
            columns={snapshotColumns}
            dataSource={sortedSnapshots}
            pagination={false}
            scroll={{ x: 1180 }}
          />
        )}
      </Card>

      <PublishFormModal
        open={editOpen}
        publish={publish}
        scripts={scripts}
        onCancel={() => setEditOpen(false)}
        onSaved={() => {
          setEditOpen(false);
          invalidate();
        }}
      />
      <SnapshotFormModal
        open={snapshotOpen}
        publishId={publish.id}
        snapshot={editingSnapshot}
        existingSnapshots={publish.snapshots}
        onCancel={() => {
          setSnapshotOpen(false);
          setEditingSnapshot(null);
        }}
        onSaved={() => {
          setSnapshotOpen(false);
          setEditingSnapshot(null);
          invalidate();
        }}
      />
    </div>
  );
}
