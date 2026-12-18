import { useEffect, useMemo, useState } from 'react';
import { App, Col, DatePicker, Form, Input, Modal, Radio, Row, Select } from 'antd';
import type { DefaultOptionType } from 'antd/es/select';
import dayjs, { type Dayjs } from 'dayjs';
import { api } from '../api';
import { usePublishes, useSchedules, useScripts, useTopics } from '../api/hooks';
import { RELATED_TYPE_LABELS } from '../constants';
import { errorMessage } from '../utils/format';
import type { Priority, RelatedType, Task, TaskInput, TaskStatus } from '../types';
import { RELATED_TYPES, TASK_STATUSES } from '../types';

interface FormValues {
  title: string;
  due_date?: Dayjs | null;
  priority: Priority;
  status: TaskStatus;
  related?: string;
  notes: string;
}

interface Props {
  open: boolean;
  task?: Task | null;
  defaultDate?: string;
  onCancel: () => void;
  onSaved: (task: Task) => void;
}

const DEFAULTS: FormValues = {
  title: '',
  due_date: null,
  priority: '中',
  status: '待办',
  related: undefined,
  notes: '',
};

export default function TaskFormModal({ open, task, defaultDate, onCancel, onSaved }: Props) {
  const [form] = Form.useForm<FormValues>();
  const { message } = App.useApp();
  const [submitting, setSubmitting] = useState(false);
  const topicsQ = useTopics();
  const scriptsQ = useScripts();
  const schedulesQ = useSchedules();
  const publishesQ = usePublishes();
  const editing = Boolean(task);

  const relationOptions = useMemo<DefaultOptionType[]>(() => {
    const topics = topicsQ.data ?? [];
    const scripts = scriptsQ.data ?? [];
    const schedules = schedulesQ.data ?? [];
    const publishes = publishesQ.data ?? [];
    const groups: DefaultOptionType[] = [
      {
        label: RELATED_TYPE_LABELS.topic,
        options: topics.map((t) => ({ value: `topic:${t.id}`, label: t.title })),
      },
      {
        label: RELATED_TYPE_LABELS.script,
        options: scripts.map((s) => ({ value: `script:${s.id}`, label: s.title })),
      },
      {
        label: RELATED_TYPE_LABELS.schedule,
        options: schedules.map((s) => ({
          value: `schedule:${s.id}`,
          label: `${s.shoot_date} ${s.title}`,
        })),
      },
      {
        label: RELATED_TYPE_LABELS.publish,
        options: publishes.map((p) => ({ value: `publish:${p.id}`, label: p.title })),
      },
    ];
    return groups.filter((g) => Array.isArray(g.options) && g.options.length > 0);
  }, [topicsQ.data, scriptsQ.data, schedulesQ.data, publishesQ.data]);

  const relationValue = task && task.related_type && task.related_id ? `${task.related_type}:${task.related_id}` : undefined;
  const mergedOptions = useMemo<DefaultOptionType[]>(() => {
    if (relationValue && !relationOptions.some((g) => (g.options ?? []).some((o: { value?: unknown }) => o?.value === relationValue))) {
      const type = task?.related_type as RelatedType;
      return [
        ...relationOptions,
        {
          label: '已失效的关联（保留原值）',
          options: [{ value: relationValue, label: `${RELATED_TYPE_LABELS[type] ?? type}：${task?.related_id}` }],
        },
      ];
    }
    return relationOptions;
  }, [relationOptions, relationValue, task]);

  useEffect(() => {
    if (!open) return;
    form.resetFields();
    if (task) {
      form.setFieldsValue({
        title: task.title,
        due_date: task.due_date ? dayjs(task.due_date) : null,
        priority: task.priority,
        status: task.status,
        related: relationValue,
        notes: task.notes,
      });
    } else {
      form.setFieldsValue({
        ...DEFAULTS,
        due_date: defaultDate ? dayjs(defaultDate) : null,
      });
    }
  }, [open, task, defaultDate, relationValue, form]);

  const handleOk = async () => {
    let values: FormValues;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    setSubmitting(true);
    try {
      let related_type: RelatedType | null = null;
      let related_id: string | null = null;
      if (values.related) {
        const idx = values.related.indexOf(':');
        const t = values.related.slice(0, idx);
        const rid = values.related.slice(idx + 1);
        if ((RELATED_TYPES as readonly string[]).includes(t) && rid) {
          related_type = t as RelatedType;
          related_id = rid;
        }
      }
      const input: TaskInput = {
        title: values.title.trim(),
        due_date: values.due_date ? values.due_date.format('YYYY-MM-DD') : null,
        priority: values.priority,
        status: values.status,
        related_type,
        related_id,
        notes: values.notes ?? '',
      };
      const saved = task ? await api.updateTask(task.id, input) : await api.createTask(input);
      message.success(editing ? '待办已更新' : '待办已创建');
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
      title={editing ? '编辑待办' : '新建待办'}
      okText={editing ? '保存修改' : '创建待办'}
      cancelText="取消"
      confirmLoading={submitting}
      onOk={handleOk}
      onCancel={() => {
        if (!submitting) onCancel();
      }}
      width={600}
      maskClosable={false}
    >
      <Form form={form} layout="vertical" initialValues={DEFAULTS} preserve>
        <Form.Item
          name="title"
          label="待办内容"
          rules={[
            { required: true, whitespace: true, message: '请填写待办内容' },
            { max: 200, message: '内容最多 200 个字符' },
          ]}
        >
          <Input placeholder="例如：剪辑图书馆脚本" maxLength={200} showCount autoFocus />
        </Form.Item>
        <Row gutter={16}>
          <Col span={10}>
            <Form.Item name="due_date" label="截止日期（可选）">
              <DatePicker style={{ width: '100%' }} format="YYYY-MM-DD" placeholder="不设截止日期" />
            </Form.Item>
          </Col>
          <Col span={14}>
            <Form.Item name="priority" label="优先级" rules={[{ required: true, message: '请选择优先级' }]}>
              <Radio.Group optionType="button" buttonStyle="solid" options={['高', '中', '低']} />
            </Form.Item>
          </Col>
        </Row>
        <Form.Item name="status" label="状态" rules={[{ required: true, message: '请选择状态' }]}>
          <Radio.Group optionType="button" buttonStyle="solid" options={TASK_STATUSES.map((v) => ({ value: v, label: v }))} />
        </Form.Item>
        <Form.Item name="related" label="关联内容（可选）" extra="可关联选题、脚本、排期或发布记录；留空表示不关联">
          <Select allowClear showSearch optionFilterProp="label" placeholder="选择关联内容" options={mergedOptions} />
        </Form.Item>
        <Form.Item name="notes" label="备注">
          <Input.TextArea rows={2} placeholder="补充说明" maxLength={10000} showCount />
        </Form.Item>
      </Form>
    </Modal>
  );
}
