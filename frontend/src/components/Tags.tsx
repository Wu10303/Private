import { Tag, Tooltip } from 'antd';
import { PRIORITY_COLORS, STATUS_COLORS } from '../constants';

export function ColorTag({
  value,
  colors = STATUS_COLORS,
}: {
  value?: string | null;
  colors?: Record<string, string>;
}) {
  if (!value) return <span className="muted">—</span>;
  return (
    <Tag color={colors[value] ?? 'default'} className="tag-reset">
      {value}
    </Tag>
  );
}

export function PriorityTag({ value }: { value?: string | null }) {
  if (!value) return <span className="muted">—</span>;
  return (
    <Tag color={PRIORITY_COLORS[value] ?? 'default'} className="tag-reset">
      {value}
    </Tag>
  );
}

function withHashTag(t: string): string {
  return t.startsWith('#') ? t : `#${t}`;
}

export function TagList({ tags, max = 3, hash }: { tags?: string[] | null; max?: number; hash?: boolean }) {
  const list = (tags ?? []).filter(Boolean);
  if (!list.length) return <span className="muted">—</span>;
  const shown = list.slice(0, max);
  const rest = list.slice(max);
  return (
    <span className="tag-list">
      {shown.map((t) => (
        <Tag key={t} className="soft-tag">
          {hash ? withHashTag(t) : t}
        </Tag>
      ))}
      {rest.length > 0 ? (
        <Tooltip title={rest.map((t) => (hash ? withHashTag(t) : t)).join('、')}>
          <Tag className="soft-tag">+{rest.length}</Tag>
        </Tooltip>
      ) : null}
    </span>
  );
}
