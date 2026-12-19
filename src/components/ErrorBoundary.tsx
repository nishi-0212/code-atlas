import { Component, type ReactNode } from 'react';

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error(error); }
  render() {
    if (!this.state.error) return this.props.children;
    return <main className="crash"><h1>Something went wrong on this page</h1><p>Your files were not changed. Going back to the start usually fixes it.</p><p className="dim">{this.state.error.message}</p>
      <button type="button" className="btn main" onClick={() => { location.hash = ''; location.reload(); }}>Back to the start</button></main>;
  }
}
