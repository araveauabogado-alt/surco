import { Component } from 'react';

// Si una vista falla, se muestra un aviso en vez de dejar la ventana en blanco,
// y el error queda en el registro.
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error, info) {
    window.surco?.log?.('error', `${error?.stack || error}\n${info?.componentStack || ''}`);
  }
  componentDidUpdate(prev) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="empty">
        <h2>Algo falló en esta vista</h2>
        <span>El error quedó anotado en el registro. Puedes volver a intentarlo o ir a otra sección.</span>
        <button className="btn primary" onClick={() => this.setState({ error: null })}>Reintentar</button>
      </div>
    );
  }
}
