import {Component, type ErrorInfo, type ReactNode} from 'react';
import {AlertTriangle, RotateCcw} from 'lucide-react';

export interface ErrorBoundaryProps {
  scope: 'app' | 'view';
  title?: string;
  resetKey?: string | number;
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {error: null};

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {error};
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // 错误已通过边界 UI 向作者呈现，避免整个工作台白屏丢稿
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({error: null});
    }
  }

  handleRetry = (): void => {
    this.setState({error: null});
  };

  render(): ReactNode {
    const {error} = this.state;
    if (!error) return this.props.children;

    const isApp = this.props.scope === 'app';
    const heading = isApp
      ? '作者工坊渲染异常'
      : `视图渲染异常${this.props.title ? `：${this.props.title}` : ''}`;

    return (
      <div
        className={isApp ? 'error-boundary-stage error-boundary-app' : 'error-boundary-stage'}
        role="alert"
      >
        <div className="card error-boundary-card">
          <div className="error-boundary-head">
            <AlertTriangle size={18} style={{color: 'var(--err)', flexShrink: 0}} />
            <strong>{heading}</strong>
          </div>
          <div className="muted" style={{fontSize: 12.5}}>
            {isApp
              ? '界面遇到未预期的渲染错误。你可以点击下方按钮尝试恢复渲染。'
              : '当前视图在渲染世界书数据时遇到异常（常见于 YAML 字段类型不符）。其他已打开标签与未保存编辑仍完好保留，可切回源码修正后重试。'}
          </div>
          <div className="error-boundary-detail mono">
            {error.message || '未知渲染错误'}
          </div>
          <div style={{display: 'flex', justifyContent: 'flex-end', gap: 8}}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={this.handleRetry}
            >
              <RotateCcw size={13} />
              <span>重试渲染</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
