import {Component,type ErrorInfo,type ReactNode} from 'react'

type WorkspaceLoadState = { failed: boolean; errorMessage: string }

export class WorkspaceLoadBoundary extends Component<{children:ReactNode},WorkspaceLoadState> {
  state: WorkspaceLoadState = { failed: false, errorMessage: '' }
  static getDerivedStateFromError(error: Error): WorkspaceLoadState {
    return { failed: true, errorMessage: error.message || 'Falha inesperada ao preparar esta área.' }
  }
  componentDidCatch(_error:Error,_info:ErrorInfo){
    // Do not log session data or component props. A failed chunk must not create
    // an automatic reload loop or silently discard the user's current work.
  }
  render(){
    if(this.state.failed)return <main className="content workspace-loading state-panel state-panel--error workspace-load-error" role="alert"><h1>Não foi possível abrir esta área</h1><p>{this.state.errorMessage}</p><p>Confira a conexão e tente abrir a área novamente. Os dados ainda não enviados permanecem na página.</p><button className="primary-button" type="button" onClick={()=>this.setState({failed:false,errorMessage:''})}>Tentar novamente</button></main>
    return this.props.children
  }
}
