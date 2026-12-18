import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  App,
  AutoComplete,
  Button,
  Card,
  Col,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Row,
  Select,
  Space,
  Table,
  Tag,
  Tooltip,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  ArrowDownOutlined,
  ArrowLeftOutlined,
  ArrowUpOutlined,
  CalendarOutlined,
  CopyOutlined,
  DeleteOutlined,
  PlusOutlined,
  SaveOutlined,
  SendOutlined,
} from '@ant-design/icons';
import { useBlocker, useNavigate, useParams } from 'react-router-dom';
import PageHeader from '../components/PageHeader';
import ScheduleFormModal from '../components/ScheduleFormModal';
import { ColorTag, TagList } from '../components/Tags';
import { ErrorBlock, LoadingBlock } from '../components/DataState';
import { api, sumShotDuration } from '../api';
import { useInvalidateAll, useScript, useTopics } from '../api/hooks';
import { SHOT_SIZES } from '../constants';
import { errorMessage, fmtDateTime, fmtSeconds, todayStr, uid } from '../utils/format';
import type { Script, ScriptInput, ScriptStatus, ShotItem } from '../types';
import { SCRIPT_STATUSES } from '../types';

interface ShotDraft {
  key: string;
  scene: string;
  shot_size: string;
  visual: string;
  line: string;
  on_screen_text: string;
  props: string;
  duration_sec: number | null;
  notes: string;
}

interface DraftState {
  topic_id: string;
  title: string;
  status: ScriptStatus;
  cover_text: string;
  caption: string;
  hashtags: string[];
  bgm: string;
  notes: string;
  shots: ShotDraft[];
}

function toShotDraft(s: ShotItem, index: number): ShotDraft {
  return {
    key: `s-${index}-${uid()}`,
    scene: s.scene,
    shot_size: s.shot_size,
    visual: s.visual,
    line: s.line,
    on_screen_text: s.on_screen_text,
    props: s.props,
    duration_sec: Number.isFinite(Number(s.duration_sec)) ? Number(s.duration_sec) : 0,
    notes: s.notes,
  };
}

function toDraft(script: Script): DraftState {
  return {
    topic_id: script.topic_id,
    title: script.title,
    status: script.status,
    cover_text: script.cover_text,
    caption: script.caption,
    hashtags: script.hashtags,
    bgm: script.bgm,
    notes: script.notes,
    shots: script.shot_list.map((s, i) => toShotDraft(s, i)),
  };
}

function emptyShot(): ShotDraft {
  return {
    key: `s-new-${uid()}`,
    scene: '',
    shot_size: '',
    visual: '',
    line: '',
    on_screen_text: '',
    props: '',
    duration_sec: 0,
    notes: '',
  };
}

function draftDuration(draft: DraftState): number {
  return draft.shots.reduce((sum, s) => {
    const n = Number(s.duration_sec);
    return sum + (Number.isFinite(n) && n > 0 ? n : 0);
  }, 0);
}

function toPayload(draft: DraftState): ScriptInput {
  const shot_list: ShotItem[] = draft.shots.map((s, index) => ({
    seq: index + 1,
    scene: s.scene,
    shot_size: s.shot_size,
    visual: s.visual,
    line: s.line,
    on_screen_text: s.on_screen_text,
    props: s.props,
    duration_sec: Number.isFinite(Number(s.duration_sec)) && Number(s.duration_sec) > 0 ? Number(s.duration_sec) : 0,
    notes: s.notes,
  }));
  return {
    topic_id: draft.topic_id,
    title: draft.title.trim(),
    status: draft.status,
    duration_sec: Math.round(sumShotDuration(shot_list)),
    cover_text: draft.cover_text ?? '',
    caption: draft.caption ?? '',
    hashtags: draft.hashtags.map((t) => t.trim()).filter(Boolean),
    bgm: draft.bgm ?? '',
    shot_list,
    notes: draft.notes ?? '',
  };
}

interface FieldErrors {
  title?: string;
  topic_id?: string;
  shots?: string;
}

export default function ScriptDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { message } = App.useApp();
  const scriptQ = useScript(id);
  const topicsQ = useTopics();
  const invalidate = useInvalidateAll();

  const script = scriptQ.data;
  const topics = topicsQ.data ?? [];

  const [draft, setDraft] = useState<DraftState | null>(null);
  const [baseline, setBaseline] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const loadedIdRef = useRef<string | null>(null);
  const allowLeaveRef = useRef(false);
  const baselineRef = useRef('');

  const applyBaseline = (v: string) => {
    baselineRef.current = v;
    setBaseline(v);
  };

  useEffect(() => {
    if (!script) return;
    const fresh = toDraft(script);
    const freshJson = JSON.stringify(toPayload(fresh));
    if (loadedIdRef.current !== script.id) {
      loadedIdRef.current = script.id;
      setDraft(fresh);
      baselineRef.current = freshJson;
      setBaseline(freshJson);
      setErrors({});
      allowLeaveRef.current = false;
      return;
    }
    if (baselineRef.current === freshJson) return;
    const curJson = draft ? JSON.stringify(toPayload(draft)) : '';
    if (!draft || curJson === baselineRef.current) {
      setDraft(fresh);
      baselineRef.current = freshJson;
      setBaseline(freshJson);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [script]);

  const payload = useMemo(() => (draft ? toPayload(draft) : null), [draft]);
  const payloadJson = payload ? JSON.stringify(payload) : '';
  const dirty = Boolean(draft) && payloadJson !== baseline;

  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  const blocker = useBlocker(
    useCallback(
      ({ currentLocation, nextLocation }: { currentLocation: { pathname: string }; nextLocation: { pathname: string } }) =>
        dirtyRef.current && !allowLeaveRef.current && currentLocation.pathname !== nextLocation.pathname,
      [],
    ),
  );

  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  const update = (patch: Partial<DraftState>) => {
    setDraft((cur) => (cur ? { ...cur, ...patch } : cur));
    setErrors((cur) => {
      const next: FieldErrors = { ...cur };
      if ('title' in patch) delete next.title;
      if ('topic_id' in patch) delete next.topic_id;
      return next;
    });
  };

  const updateShot = (key: string, patch: Partial<ShotDraft>) => {
    setDraft((cur) => {
      if (!cur) return cur;
      return {
        ...cur,
        shots: cur.shots.map((s) => (s.key === key ? { ...s, ...patch } : s)),
      };
    });
  };

  const addShot = () => {
    setDraft((cur) => {
      if (!cur) return cur;
      if (cur.shots.length >= 200) {
        message.warning('分镜最多 200 个');
        return cur;
      }
      return { ...cur, shots: [...cur.shots, emptyShot()] };
    });
  };

  const removeShot = (key: string) => {
    setDraft((cur) => (cur ? { ...cur, shots: cur.shots.filter((s) => s.key !== key) } : cur));
  };

  const copyShot = (index: number) => {
    setDraft((cur) => {
      if (!cur) return cur;
      if (cur.shots.length >= 200) {
        message.warning('分镜最多 200 个');
        return cur;
      }
      const src = cur.shots[index];
      if (!src) return cur;
      const copy: ShotDraft = { ...src, key: `s-copy-${uid()}` };
      const next = [...cur.shots];
      next.splice(index + 1, 0, copy);
      return { ...cur, shots: next };
    });
  };

  const moveShot = (index: number, dir: -1 | 1) => {
    setDraft((cur) => {
      if (!cur) return cur;
      const target = index + dir;
      if (target < 0 || target >= cur.shots.length) return cur;
      const next = [...cur.shots];
      const tmp = next[index];
      next[index] = next[target];
      next[target] = tmp;
      return { ...cur, shots: next };
    });
  };

  const validateDraft = (d: DraftState): FieldErrors => {
    const errs: FieldErrors = {};
    if (!d.topic_id) errs.topic_id = '请选择所属选题';
    if (!d.title.trim()) errs.title = '请填写脚本标题';
    else if (d.title.trim().length > 200) errs.title = '标题最多 200 个字符';
    if (d.shots.length > 200) errs.shots = '分镜最多 200 个';
    const badDuration = d.shots.some((s) => s.duration_sec !== null && (!Number.isFinite(Number(s.duration_sec)) || Number(s.duration_sec) < 0));
    if (badDuration) errs.shots = '分镜时长必须为不小于 0 的数字';
    return errs;
  };

  const handleSave = async () => {
    if (!draft || !script) return;
    const errs = validateDraft(draft);
    setErrors(errs);
    if (Object.keys(errs).length > 0) {
      message.error('请先修正表单中的错误项');
      return;
    }
    setSaving(true);
    try {
      const input = toPayload(draft);
      const saved = await api.updateScript(script.id, input);
      const fresh = toDraft(saved);
      loadedIdRef.current = saved.id;
      setDraft(fresh);
      applyBaseline(JSON.stringify(toPayload(fresh)));
      setErrors({});
      invalidate();
      message.success('脚本已保存');
    } catch (err) {
      message.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!script) return;
    allowLeaveRef.current = true;
    try {
      await api.deleteScript(script.id);
      invalidate();
      message.success('脚本已删除，关联排期已解除关联');
      navigate('/scripts');
    } catch (err) {
      allowLeaveRef.current = false;
      message.error(errorMessage(err));
    }
  };

  if (scriptQ.isLoading) {
    return (
      <div className="page">
        <LoadingBlock rows={8} />
      </div>
    );
  }

  if (scriptQ.isError) {
    return (
      <div className="page">
        <PageHeader
          title="脚本详情"
          extra={
            <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/scripts')}>
              返回脚本库
            </Button>
          }
        />
        <ErrorBlock error={scriptQ.error} onRetry={() => scriptQ.refetch()} />
      </div>
    );
  }

  if (!script || !draft) {
    return (
      <div className="page">
        <LoadingBlock rows={6} />
      </div>
    );
  }

  const selectedTopic = topics.find((t) => t.id === draft.topic_id);
  const inheritedType = selectedTopic?.content_type ?? script.topic_content_type;
  const inheritedTags = selectedTopic?.tags ?? script.topic_tags;
  const totalDuration = draftDuration(draft);

  const shotColumns: ColumnsType<ShotDraft> = [
    {
      title: '序号',
      key: 'seq',
      width: 54,
      align: 'center',
      fixed: 'left',
      render: (_, __, index) => <span className="seq-badge">{index + 1}</span>,
    },
    {
      title: '场景',
      key: 'scene',
      width: 120,
      render: (_, r) => (
        <Input
          size="small"
          value={r.scene}
          placeholder="场景"
          maxLength={10000}
          onChange={(e) => updateShot(r.key, { scene: e.target.value })}
        />
      ),
    },
    {
      title: '景别',
      key: 'shot_size',
      width: 108,
      render: (_, r) => (
        <AutoComplete
          size="small"
          value={r.shot_size}
          placeholder="景别"
          maxLength={10000}
          options={SHOT_SIZES.map((v) => ({ value: v }))}
          onChange={(v) => updateShot(r.key, { shot_size: v ?? '' })}
          style={{ width: '100%' }}
        />
      ),
    },
    {
      title: '画面内容',
      key: 'visual',
      width: 210,
      render: (_, r) => (
        <Input.TextArea
          size="small"
          autoSize={{ minRows: 1, maxRows: 4 }}
          value={r.visual}
          placeholder="画面描述"
          maxLength={10000}
          onChange={(e) => updateShot(r.key, { visual: e.target.value })}
        />
      ),
    },
    {
      title: '台词 / 旁白',
      key: 'line',
      width: 210,
      render: (_, r) => (
        <Input.TextArea
          size="small"
          autoSize={{ minRows: 1, maxRows: 4 }}
          value={r.line}
          placeholder="台词或旁白"
          maxLength={10000}
          onChange={(e) => updateShot(r.key, { line: e.target.value })}
        />
      ),
    },
    {
      title: '屏幕花字',
      key: 'on_screen_text',
      width: 130,
      render: (_, r) => (
        <Input
          size="small"
          value={r.on_screen_text}
          placeholder="花字"
          maxLength={10000}
          onChange={(e) => updateShot(r.key, { on_screen_text: e.target.value })}
        />
      ),
    },
    {
      title: '道具',
      key: 'props',
      width: 120,
      render: (_, r) => (
        <Input
          size="small"
          value={r.props}
          placeholder="道具"
          maxLength={10000}
          onChange={(e) => updateShot(r.key, { props: e.target.value })}
        />
      ),
    },
    {
      title: '时长(秒)',
      key: 'duration_sec',
      width: 88,
      render: (_, r) => (
        <InputNumber
          size="small"
          min={0}
          step={0.5}
          value={r.duration_sec}
          placeholder="0"
          style={{ width: '100%' }}
          onChange={(v) => updateShot(r.key, { duration_sec: v === null || v === undefined ? null : Number(v) })}
        />
      ),
    },
    {
      title: '备注',
      key: 'notes',
      width: 130,
      render: (_, r) => (
        <Input
          size="small"
          value={r.notes}
          placeholder="运镜、拍摄提示"
          maxLength={10000}
          onChange={(e) => updateShot(r.key, { notes: e.target.value })}
        />
      ),
    },
    {
      title: '操作',
      key: 'ops',
      width: 132,
      fixed: 'right',
      render: (_, r, index) => (
        <Space size={0}>
          <Tooltip title="上移">
            <Button
              type="text"
              size="small"
              icon={<ArrowUpOutlined />}
              disabled={index === 0}
              onClick={() => moveShot(index, -1)}
            />
          </Tooltip>
          <Tooltip title="下移">
            <Button
              type="text"
              size="small"
              icon={<ArrowDownOutlined />}
              disabled={index === draft.shots.length - 1}
              onClick={() => moveShot(index, 1)}
            />
          </Tooltip>
          <Tooltip title="复制分镜">
            <Button type="text" size="small" icon={<CopyOutlined />} onClick={() => copyShot(index)} />
          </Tooltip>
          <Tooltip title="删除分镜">
            <Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={() => removeShot(r.key)} />
          </Tooltip>
        </Space>
      ),
    },
  ];

  return (
    <div className="page">
      <PageHeader
        title={
          <span className="detail-title">
            {draft.title || script.title}
            {dirty ? <Tag color="orange" className="tag-reset" style={{ marginLeft: 10 }}>有未保存修改</Tag> : null}
          </span>
        }
        subtitle={
          <span>
            创建于 {fmtDateTime(script.created_at)} · 最近更新 {fmtDateTime(script.updated_at)}
          </span>
        }
        extra={
          <Space wrap>
            <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/scripts')}>
              返回列表
            </Button>
            <Button icon={<CalendarOutlined />} onClick={() => setScheduleOpen(true)}>
              安排拍摄
            </Button>
            <Button
              icon={<SendOutlined />}
              onClick={() => navigate(`/publishes?new=1&script_id=${encodeURIComponent(script.id)}`)}
            >
              创建发布记录
            </Button>
            <Button type="primary" icon={<SaveOutlined />} loading={saving} disabled={!dirty} onClick={handleSave}>
              保存修改
            </Button>
          </Space>
        }
      />

      <Row gutter={[16, 16]}>
        <Col xs={24} xl={9}>
          <Card
            className="table-card"
            title="基本信息"
            extra={
              script.publish_count > 0 ? (
                <Tooltip title={`已关联 ${script.publish_count} 条发布记录，无法删除脚本`}>
                  <Button danger size="small" icon={<DeleteOutlined />} disabled>
                    删除脚本
                  </Button>
                </Tooltip>
              ) : (
                <Popconfirm
                  title="删除脚本"
                  description="确认删除该脚本？关联排期会解除关联，操作不可恢复。"
                  okText="删除"
                  cancelText="取消"
                  okButtonProps={{ danger: true }}
                  onConfirm={handleDelete}
                >
                  <Button danger size="small" icon={<DeleteOutlined />}>
                    删除脚本
                  </Button>
                </Popconfirm>
              )
            }
          >
            <div className="form-field">
              <div className="field-label">
                所属选题 <span className="req">*</span>
              </div>
              <Select
                showSearch
                optionFilterProp="label"
                value={draft.topic_id || undefined}
                placeholder="选择所属选题"
                status={errors.topic_id ? 'error' : undefined}
                onChange={(v) => update({ topic_id: v })}
                style={{ width: '100%' }}
                options={topics.map((t) => ({ value: t.id, label: `${t.title}（${t.content_type}）` }))}
              />
              {errors.topic_id ? <div className="field-error">{errors.topic_id}</div> : null}
              <div className="inherit-box">
                <div className="inherit-row">
                  <span className="muted">带出内容类型：</span>
                  {inheritedType ? <span className="type-chip">{inheritedType}</span> : <span className="muted">—</span>}
                </div>
                <div className="inherit-row">
                  <span className="muted">带出选题标签：</span>
                  <TagList tags={inheritedTags} max={6} />
                </div>
                <div className="hint-text">内容类型与标签由所属选题带入，如需修改请前往选题库编辑选题。</div>
              </div>
            </div>

            <div className="form-field">
              <div className="field-label">
                脚本标题 <span className="req">*</span>
              </div>
              <Input
                value={draft.title}
                maxLength={200}
                showCount
                status={errors.title ? 'error' : undefined}
                placeholder="脚本标题"
                onChange={(e) => update({ title: e.target.value })}
              />
              {errors.title ? <div className="field-error">{errors.title}</div> : null}
            </div>

            <Row gutter={12}>
              <Col span={10}>
                <div className="form-field">
                  <div className="field-label">脚本状态</div>
                  <Select
                    value={draft.status}
                    style={{ width: '100%' }}
                    onChange={(v) => update({ status: v })}
                    options={SCRIPT_STATUSES.map((v) => ({ value: v, label: v }))}
                  />
                </div>
              </Col>
              <Col span={14}>
                <div className="form-field">
                  <div className="field-label">BGM / 配乐</div>
                  <Input
                    value={draft.bgm}
                    placeholder="如：轻快电子"
                    maxLength={10000}
                    onChange={(e) => update({ bgm: e.target.value })}
                  />
                </div>
              </Col>
            </Row>
            <div className="hint-text" style={{ marginTop: -6, marginBottom: 12 }}>
              提示：发布记录状态改为「已发布」时，关联脚本状态会被服务端联动更新为「已发布」。
            </div>

            <div className="form-field">
              <div className="field-label">封面文案</div>
              <Input
                value={draft.cover_text}
                placeholder="封面上的大字文案"
                maxLength={10000}
                onChange={(e) => update({ cover_text: e.target.value })}
              />
            </div>

            <div className="form-field">
              <div className="field-label">发布文案</div>
              <Input.TextArea
                rows={3}
                value={draft.caption}
                placeholder="发布时配的文案"
                maxLength={10000}
                showCount
                onChange={(e) => update({ caption: e.target.value })}
              />
            </div>

            <div className="form-field">
              <div className="field-label">话题标签</div>
              <Select
                mode="tags"
                open={false}
                suffixIcon={null}
                tokenSeparators={[',', '，']}
                value={draft.hashtags}
                placeholder="输入后按回车添加，将按原样保存（可不带 #）"
                maxCount={30}
                style={{ width: '100%' }}
                onChange={(v: string[]) => update({ hashtags: v ?? [] })}
              />
              <div className="hint-text">最多 30 个话题，每个不超过 50 个字符。</div>
            </div>

            <div className="form-field" style={{ marginBottom: 0 }}>
              <div className="field-label">备注</div>
              <Input.TextArea
                rows={3}
                value={draft.notes}
                placeholder="拍摄想法、节奏要求等"
                maxLength={10000}
                showCount
                onChange={(e) => update({ notes: e.target.value })}
              />
            </div>
          </Card>
        </Col>

        <Col xs={24} xl={15}>
          <Card
            className="table-card"
            title={
              <span>
                分镜脚本
                <span className="muted" style={{ fontWeight: 400, fontSize: 13, marginLeft: 10 }}>
                  共 {draft.shots.length} 个分镜 · 预计时长 {fmtSeconds(totalDuration)}
                </span>
              </span>
            }
            extra={
              <Button type="dashed" icon={<PlusOutlined />} onClick={addShot}>
                添加分镜
              </Button>
            }
          >
            {errors.shots ? <div className="field-error" style={{ marginBottom: 8 }}>{errors.shots}</div> : null}
            {draft.shots.length === 0 ? (
              <div className="empty-block compact">
                <div className="muted" style={{ marginBottom: 10 }}>
                  还没有分镜，点击「添加分镜」开始拆分镜头；预计时长会随分镜时长自动汇总。
                </div>
                <Button type="primary" icon={<PlusOutlined />} onClick={addShot}>
                  添加第一个分镜
                </Button>
              </div>
            ) : (
              <Table<ShotDraft>
                rowKey="key"
                size="small"
                className="shots-table"
                columns={shotColumns}
                dataSource={draft.shots}
                pagination={false}
                scroll={{ x: 1330 }}
              />
            )}
            <div className="total-duration">
              <span>
                分镜时长合计：<strong>{fmtSeconds(totalDuration)}</strong>
                <span className="muted">（保存时四舍五入为 {Math.round(totalDuration)} 秒写入建议时长）</span>
              </span>
              <ColorTag value={draft.status} />
            </div>
          </Card>
        </Col>
      </Row>

      <ScheduleFormModal
        open={scheduleOpen}
        scripts={[script]}
        defaultDate={todayStr()}
        defaultScriptId={script.id}
        onCancel={() => setScheduleOpen(false)}
        onSaved={() => {
          setScheduleOpen(false);
          invalidate();
        }}
      />

      <Modal
        open={blocker.state === 'blocked'}
        title="有未保存的修改"
        okText="放弃修改并离开"
        cancelText="留在此页"
        okButtonProps={{ danger: true }}
        onOk={() => blocker.proceed?.()}
        onCancel={() => blocker.reset?.()}
        closable={false}
        maskClosable={false}
      >
        <p>当前脚本还有未保存的修改，离开后这些修改将丢失。确定要离开吗？</p>
      </Modal>
    </div>
  );
}
