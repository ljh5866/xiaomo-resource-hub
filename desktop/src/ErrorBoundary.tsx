import { Component, type ErrorInfo, type ReactNode } from 'react';

type Props = { children: ReactNode; where?: string };
type State = { error: Error | null };

/**
 * 兜底错误边界：任何渲染/副作用异常都显示可读的错误 + 重新加载，
 * 而不是整窗白屏（历史上 res.tags 缺失就是白屏，用户什么都看不到）。
 */
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[ui] crashed', this.props.where || '', error, info?.componentStack || '');
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="crash">
        <div className="crash-emoji">:(</div>
        <h2>界面出错了</h2>
        <p className="small muted crash-msg">{String(error.message || error)}</p>
        <p className="small muted">可以先「重新加载」；如果反复出现，把上面这行错误发给我。</p>
        <button className="btn primary" onClick={() => window.location.reload()}>
          重新加载
        </button>
      </div>
    );
  }
}
