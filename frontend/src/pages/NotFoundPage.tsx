import { Button, Result } from 'antd';
import { useNavigate } from 'react-router-dom';

export default function NotFoundPage() {
  const navigate = useNavigate();
  return (
    <div className="page">
      <div className="not-found-card">
        <Result
          status="404"
          title="404"
          subTitle="页面不存在，可能已被移动或删除"
          extra={
            <Button type="primary" onClick={() => navigate('/')}>
              返回总览
            </Button>
          }
        />
      </div>
    </div>
  );
}
