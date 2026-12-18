import { useEffect, useState } from 'react';
import { App, Col, DatePicker, Form, Input, InputNumber, Modal, Radio, Row } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { api } from '../api';
import { ApiError } from '../api/http';
import { errorMessage } from '../utils/format';
import type { Checkpoint, MetricSnapshot, SnapshotInput } from '../types';
import { SNAPSHOT_CHECKPOINTS } from '../types';

interface FormValues {
  checkpoint: Checkpoint;
  captured_at: Dayjs;
  plays: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  favorites: number | null;
  followers_gained: number | null;
  completion_rate: number | null;
  notes: string;
}

interface Props {
  open: boolean;
  publishId: string;
  snapshot?: MetricSnapshot | null;
  existingSnapshots: MetricSnapshot[];
  onCancel: () => void;
  onSaved: (snapshot: MetricSnapshot) => void;
}

function toFormValues(snapshot: MetricSnapshot | null | undefined): FormValues {
  if (snapshot) {
    return {
      checkpoint: snapshot.checkpoint,
      captured_at: dayjs(snapshot.captured_at),
      plays: snapshot.plays,
      likes: snapshot.likes,
      comments: snapshot.comments,
      shares: snapshot.shares,
      favorites: snapshot.favorites,
      followers_gained: snapshot.followers_gained,
      completion_rate: snapshot.completion_rate,
      notes: snapshot.notes,
    };
  }
  return {
    checkpoint: '24h',
    captured_at: dayjs(),
    plays: 0,
    likes: 0,
    comments: 0,
    shares: 0,
    favorites: 0,
    followers_gained: 0,
    completion_rate: null,
    notes: '',
  };
}

export default function SnapshotFormModal({
  open,
  publishId,
  snapshot,
  existingSnapshots,
  onCancel,
  onSaved,
}: Props) {
  const [form] = Form.useForm<FormValues>();
  const { message, modal } = App.useApp();
  const [submitting, setSubmitting] = useState(false);
  const editing = Boolean(snapshot);

  useEffect(() => {
    if (!open) return;
    form.resetFields();
    form.setFieldsValue(toFormValues(snapshot));
  }, [open, snapshot, form]);

  const buildInput = (values: FormValues): SnapshotInput => ({
    checkpoint: values.checkpoint,
    captured_at: values.captured_at.toISOString(),
    plays: Number(values.plays ?? 0),
    likes: Number(values.likes ?? 0),
    comments: Number(values.comments ?? 0),
    shares: Number(values.shares ?? 0),
    favorites: Number(values.favorites ?? 0),
    followers_gained: Number(values.followers_gained ?? 0),
    completion_rate:
      values.completion_rate === null || values.completion_rate === undefined || Number.isNaN(Number(values.completion_rate))
        ? null
        : Number(values.completion_rate),
    notes: values.notes ?? '',
  });

  const doCreate = async (input: SnapshotInput, overwrite: boolean) => {
    setSubmitting(true);
    try {
      const saved = await api.createSnapshot(publishId, input, overwrite);
      message.success(overwrite ? `已覆盖「${input.checkpoint}」节点快照` : `已添加「${input.checkpoint}」节点快照`);
      onSaved(saved);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'SNAPSHOT_CHECKPOINT_EXISTS') {
        modal.confirm({
          title: '该节点快照已存在',
          content: `已存在「${input.checkpoint}」节点的快照，是否整条覆盖原有快照（保留原创建时间）？`,
          okText: '覆盖',
          cancelText: '取消',
          onOk: () => doCreate(input, true),
        });
      } else {
        message.error(errorMessage(err));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleOk = async () => {
    let values: FormValues;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    const input = buildInput(values);
    if (snapshot) {
      setSubmitting(true);
      try {
        const saved = await api.updateSnapshot(publishId, snapshot.id, input);
        message.success('指标快照已更新');
        onSaved(saved);
      } catch (err) {
        message.error(errorMessage(err));
      } finally {
        setSubmitting(false);
      }
      return;
    }
    const dup = existingSnapshots.find((s) => s.checkpoint === input.checkpoint);
    if (dup) {
      modal.confirm({
        title: `已存在「${input.checkpoint}」节点快照`,
        content: `该发布记录已有「${input.checkpoint}」节点的快照（采集于 ${
          dayjs(dup.captured_at).isValid() ? dayjs(dup.captured_at).format('YYYY-MM-DD HH:mm') : dup.captured_at
        }）。继续将整条覆盖原有快照（保留原创建时间），是否覆盖？`,
        okText: '覆盖',
        cancelText: '取消',
        onOk: () => doCreate(input, true),
      });
      return;
    }
    await doCreate(input, false);
  };

  const numberProps = { min: 0, precision: 0, style: { width: '100%' } };

  return (
    <Modal
      open={open}
      title={editing ? '编辑指标快照' : '添加指标快照'}
      okText={editing ? '保存修改' : '保存快照'}
      cancelText="取消"
      confirmLoading={submitting}
      onOk={handleOk}
      onCancel={() => {
        if (!submitting) onCancel();
      }}
      width={640}
      maskClosable={false}
    >
      <Form form={form} layout="vertical" preserve>
        <Row gutter={16}>
          <Col span={14}>
            <Form.Item name="checkpoint" label="快照节点" rules={[{ required: true, message: '请选择快照节点' }]}>
              <Radio.Group optionType="button" buttonStyle="solid" options={SNAPSHOT_CHECKPOINTS.map((v) => ({ value: v, label: v }))} />
            </Form.Item>
          </Col>
          <Col span={10}>
            <Form.Item name="captured_at" label="采集时间" rules={[{ required: true, message: '请选择采集时间' }]}>
              <DatePicker showTime={{ format: 'HH:mm' }} format="YYYY-MM-DD HH:mm" style={{ width: '100%' }} allowClear={false} />
            </Form.Item>
          </Col>
        </Row>
        <Row gutter={16}>
          <Col span={8}>
            <Form.Item name="plays" label="播放" rules={[{ required: true, message: '请填写播放量' }]}>
              <InputNumber {...numberProps} />
            </Form.Item>
          </Col>
          <Col span={8}>
            <Form.Item name="likes" label="点赞" rules={[{ required: true, message: '请填写点赞数' }]}>
              <InputNumber {...numberProps} />
            </Form.Item>
          </Col>
          <Col span={8}>
            <Form.Item name="comments" label="评论" rules={[{ required: true, message: '请填写评论数' }]}>
              <InputNumber {...numberProps} />
            </Form.Item>
          </Col>
        </Row>
        <Row gutter={16}>
          <Col span={8}>
            <Form.Item name="favorites" label="收藏" rules={[{ required: true, message: '请填写收藏数' }]}>
              <InputNumber {...numberProps} />
            </Form.Item>
          </Col>
          <Col span={8}>
            <Form.Item name="shares" label="转发" rules={[{ required: true, message: '请填写转发数' }]}>
              <InputNumber {...numberProps} />
            </Form.Item>
          </Col>
          <Col span={8}>
            <Form.Item name="followers_gained" label="涨粉" rules={[{ required: true, message: '请填写涨粉数' }]}>
              <InputNumber {...numberProps} />
            </Form.Item>
          </Col>
        </Row>
        <Row gutter={16}>
          <Col span={8}>
            <Form.Item
              name="completion_rate"
              label="完播率（%）"
              rules={[
                {
                  validator: (_, value: number | null | undefined) => {
                    if (value === null || value === undefined) return Promise.resolve();
                    if (Number(value) < 0 || Number(value) > 100) {
                      return Promise.reject(new Error('完播率需在 0–100 之间'));
                    }
                    return Promise.resolve();
                  },
                },
              ]}
            >
              <InputNumber min={0} max={100} step={0.1} style={{ width: '100%' }} placeholder="可留空" />
            </Form.Item>
          </Col>
          <Col span={16}>
            <Form.Item name="notes" label="备注">
              <Input placeholder="如：晚上数据" maxLength={10000} />
            </Form.Item>
          </Col>
        </Row>
        <div className="muted" style={{ fontSize: 12 }}>
          快照指标均为发布后至采集时刻的累计值；同一发布记录每个节点唯一。互动率 =（点赞 + 评论 + 收藏 + 转发）/ 播放。
        </div>
      </Form>
    </Modal>
  );
}
