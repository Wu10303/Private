import { useEffect, useState } from 'react';
import { App, Form, Input, Modal, Radio, Select, Row, Col } from 'antd';
import { api } from '../api';
import { errorMessage } from '../utils/format';
import type { Topic, TopicInput, TopicStatus } from '../types';
import { CONTENT_TYPES, TOPIC_STATUSES } from '../types';

interface FormValues {
  title: string;
  content_type: string;
  status: TopicStatus;
  priority: TopicInput['priority'];
  tags: string[];
  hook: string;
  notes: string;
}

const DEFAULTS: FormValues = {
  title: '',
  content_type: '校园日常',
  status: '灵感',
  priority: '中',
  tags: [],
  hook: '',
  notes: '',
};

interface Props {
  open: boolean;
  topic?: Topic | null;
  onCancel: () => void;
  onSaved: (topic: Topic) => void;
}

export default function TopicFormModal({ open, topic, onCancel, onSaved }: Props) {
  const [form] = Form.useForm<FormValues>();
  const { message } = App.useApp();
  const [submitting, setSubmitting] = useState(false);
  const editing = Boolean(topic);

  useEffect(() => {
    if (!open) return;
    form.resetFields();
    if (topic) {
      form.setFieldsValue({
        title: topic.title,
        content_type: topic.content_type,
        status: topic.status,
        priority: topic.priority,
        tags: topic.tags,
        hook: topic.hook,
        notes: topic.notes,
      });
    } else {
      form.setFieldsValue(DEFAULTS);
    }
  }, [open, topic, form]);

  const handleOk = async () => {
    let values: FormValues;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    setSubmitting(true);
    try {
      const input: TopicInput = {
        title: values.title.trim(),
        content_type: values.content_type,
        status: values.status,
        priority: values.priority,
        tags: (values.tags ?? []).map((t) => t.trim()).filter(Boolean),
        hook: values.hook ?? '',
        notes: values.notes ?? '',
      };
      const saved = topic ? await api.updateTopic(topic.id, input) : await api.createTopic(input);
      message.success(editing ? '选题已更新' : '选题已创建');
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
      title={editing ? '编辑选题' : '新建选题'}
      okText={editing ? '保存修改' : '创建选题'}
      cancelText="取消"
      confirmLoading={submitting}
      onOk={handleOk}
      onCancel={() => {
        if (!submitting) onCancel();
      }}
      width={640}
      maskClosable={false}
    >
      <Form form={form} layout="vertical" initialValues={DEFAULTS} requiredMark preserve>
        <Form.Item
          name="title"
          label="标题"
          rules={[
            { required: true, whitespace: true, message: '请填写选题标题' },
            { max: 200, message: '标题最多 200 个字符' },
          ]}
        >
          <Input placeholder="例如：期末周图书馆抢座实录" maxLength={200} showCount autoFocus />
        </Form.Item>
        <Row gutter={16}>
          <Col span={8}>
            <Form.Item
              name="content_type"
              label="内容类型"
              rules={[{ required: true, message: '请选择内容类型' }]}
            >
              <Select
                options={CONTENT_TYPES.map((v) => ({ value: v, label: v }))}
                placeholder="选择内容类型"
              />
            </Form.Item>
          </Col>
          <Col span={8}>
            <Form.Item name="status" label="状态" rules={[{ required: true, message: '请选择状态' }]}>
              <Select options={TOPIC_STATUSES.map((v) => ({ value: v, label: v }))} />
            </Form.Item>
          </Col>
          <Col span={8}>
            <Form.Item name="priority" label="优先级" rules={[{ required: true, message: '请选择优先级' }]}>
              <Radio.Group optionType="button" buttonStyle="solid" options={['高', '中', '低']} />
            </Form.Item>
          </Col>
        </Row>
        <Form.Item
          name="tags"
          label="标签"
          rules={[
            {
              validator: (_, value: string[] | undefined) => {
                const list = value ?? [];
                if (list.length > 30) return Promise.reject(new Error('标签最多 30 个'));
                if (list.some((t) => t.trim().length > 50)) return Promise.reject(new Error('单个标签最多 50 个字符'));
                return Promise.resolve();
              },
            },
          ]}
          extra="输入后按回车添加标签，最多 30 个"
        >
          <Select
            mode="tags"
            open={false}
            suffixIcon={null}
            tokenSeparators={[',', '，']}
            placeholder="如：校园、vlog、期末周"
            maxCount={30}
          />
        </Form.Item>
        <Form.Item name="hook" label="钩子 / 一句话概述" rules={[{ max: 10000, message: '最多 10000 个字符' }]}>
          <Input.TextArea rows={2} placeholder="一句话说明这条内容最吸引人的点" maxLength={10000} showCount />
        </Form.Item>
        <Form.Item name="notes" label="备注" rules={[{ max: 10000, message: '最多 10000 个字符' }]}>
          <Input.TextArea rows={3} placeholder="拍摄想法、参考、注意事项等" maxLength={10000} showCount />
        </Form.Item>
      </Form>
    </Modal>
  );
}
