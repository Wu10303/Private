import type { ReactNode } from 'react';
import { Button, Card, Empty, Result, Skeleton } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import { errorMessage } from '../utils/format';

export function LoadingBlock({ rows = 4, minHeight }: { rows?: number; minHeight?: number }) {
  return (
    <Card>
      <div style={{ minHeight }}>
        <Skeleton active title={{ width: '28%' }} paragraph={{ rows }} />
      </div>
    </Card>
  );
}

export function ErrorBlock({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <Card>
      <Result
        status="error"
        title="加载失败"
        subTitle={errorMessage(error)}
        extra={
          onRetry ? (
            <Button type="primary" icon={<ReloadOutlined />} onClick={onRetry}>
              重试
            </Button>
          ) : undefined
        }
      />
    </Card>
  );
}

export function EmptyBlock({
  description,
  children,
  compact,
}: {
  description: ReactNode;
  children?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div className={compact ? 'empty-block compact' : 'empty-block'}>
      <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={description}>
        {children}
      </Empty>
    </div>
  );
}
