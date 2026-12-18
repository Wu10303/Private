import { useEffect, useRef, useState } from 'react';
import { App, Form, Input, Modal, Select, Row, Col } from 'antd';
import { api } from '../api';
import { errorMessage } from '../utils/format';
import type { Script, ScriptInput, ScriptStatus, Topic } from '../types';
import { SCRIPT_STATUSES } from '../types';

interface FormValues {
  topic_id: string;
  title: string;
  status: ScriptStatus;
  cover_text: string;
  caption: string;
  hashtags: string[];
  bgm: string;
  notes: string;
}

const DEFAULTS: FormValues = {
  topic_id: '',
  title: '',
  status: '草稿',
  cover_text: '',
  caption: '',
  hashtags: [],
  bgm: '',
  notes: '',
};

interface Props {
  open: boolean;
  topics: Topic[];
  defaultTopicId?: string | null;
  onCancel: () => void;
  onSaved: (script: Script) => void;
}

export default function ScriptCreateModal({ open, topics, defaultTopicId, onCancel, onSaved }: Props) {
  const [form] = Form.useForm<FormValues>();
  const { message } = App.useApp();
  const [submitting, setSubmitting] = useState(false);
  const lastAutoTitle = useRef('');

  useEffect(() => {
    if (!open) return;
    form.resetFields();
    const topic = topics.find((t) => t.id === defaultTopicId) ?? null;
    form.setFieldsValue({
      ...DEFAULTS,
      topic_id: topic?.id ?? '',
      title: topic?.title ?? '',
    });
    lastAutoTitle.current = topic?.title ?? '';
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, defaultTopicId, form]);

  const handleTopicChange = (topicId: string) => {
    const topic = topics.find((t) => t.id === topicId);
    if (!topic) return;
    const currentTitle = (form.getFieldValue('title') as string | undefined) ?? '';
    if (!currentTitle.trim() || currentTitle === lastAutoTitle.current) {
      form.setFieldsValue({ title: topic.title });
    }
    lastAutoTitle.current = topic.title;
  };

  const handleOk = async () => {
    let values: FormValues;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    setSubmitting(true);
    try {
      const input: ScriptInput = {
        topic_id: values.topic_id,
        title: values.title.trim(),
        status: values.status,
        duration_sec: 0,
        cover_text: values.cover_text ?? '',
        caption: values.caption ?? '',
        hashtags: (values.hashtags ?? []).map((t) => t.trim()).filter(Boolean),
        bgm: values.bgm ?? '',
        shot_list: [],
        notes: values.notes ?? '',
      };
      const saved = await api.createScript(input);
      message.success('脚本已创建，可继续编辑分镜');
      onSaved(saved);
    } catch (err) {
      message.error(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      title="新建脚本"
      okText="创建脚本"
      cancelText="取消"
      confirmLoading={submitting}
      onOk={handleOk}
      onCancel={() => {
        if (!submitting) onCancel();
      }}
      width={640}
      maskClosable={false}
    >
      <Form form={form} layout="vertical" initialValues={DEFAULTS} preserve>
        <Row gutter={16}>
          <Col span={14}>
            <Form.Item
              name="topic_id"
              label="所属选题"
              rules={[{ required: true, message: '请选择所属选题' }]}
              extra="内容类型与标签将沿用所属选题"
            >
              <Select
                showSearch
                optionFilterProp="label"
                placeholder="选择所属选题"
                onChange={handleTopicChange}
                options={topics.map((t) => ({
                  value: t.id,
                  label: `${t.title}（${t.content_type}）`,
                }))}
              />
            </Form.Item>
          </Col>
          <Col span={10}>
            <Form.Item name="status" label="脚本状态" rules={[{ required: true, message: '请选择脚本状态' }]}>
              <Select options={SCRIPT_STATUSES.map((v) => ({ value: v, label: v }))} />
            </Form.Item>
          </Col>
        </Row>
        <Form.Item
          name="title"
          label="脚本标题"
          rules={[
            { required: true, whitespace: true, message: '请填写脚本标题' },
            { max: 200, message: '标题最多 200 个字符' },
          ]}
        >
          <Input placeholder="例如：凌晨六点的图书馆抢座实录" maxLength={200} showCount />
        </Form.Item>
        <Row gutter={16}>
          <Col span={12}>
            <Form.Item name="cover_text" label="封面文案">
              <Input placeholder="封面上的大字文案" maxLength={10000} />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item name="bgm" label="BGM / 配乐">
              <Input placeholder="如：轻快电子、校园民谣" maxLength={10000} />
            </Form.Item>
          </Col>
        </Row>
        <Form.Item name="caption" label="发布文案">
          <Input.TextArea rows={2} placeholder="发布时配的文案" maxLength={10000} showCount />
        </Form.Item>
        <Form.Item
          name="hashtags"
          label="话题标签"
          rules={[
            {
              validator: (_, value: string[] | undefined) => {
                const list = value ?? [];
                if (list.length > 30) return Promise.reject(new Error('话题最多 30 个'));
                if (list.some((t) => t.trim().length > 50)) return Promise.reject(new Error('单个话题最多 50 个字符'));
                return Promise.resolve();
              },
            },
          ]}
          extra="输入后按回车添加，将按原样保存（可不带 #）"
        >
          <Select mode="tags" open={false} suffixIcon={null} tokenSeparators={[',', '，']} placeholder="如：期末周、校园vlog" maxCount={30} />
        </Form.Item>
        <Form.Item name="notes" label="备注">
          <Input.TextArea rows={2} placeholder="拍摄想法、节奏要求等" maxLength={10000} showCount />
        </Form.Item>
      </Form>
    </Modal>
  );
}
