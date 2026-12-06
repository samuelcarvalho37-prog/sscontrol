import { useEffect, useRef } from 'react'

export interface PcmMenuEntry { id: string; label: string; group: string; description?: string; onSelect: () => void }
export function PcmModuleDrawer({ entries, onClose }: { entries: PcmMenuEntry[]; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const dialog = ref.current; if (dialog && !dialog.open) dialog.showModal() }, [])
  return <dialog ref={ref} className="pcm-module-drawer" aria-labelledby="pcm-module-drawer-title" onCancel={onClose} onClose={onClose} onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <header><h2 id="pcm-module-drawer-title">Módulos adicionais</h2><button type="button" aria-label="Fechar menu" onClick={onClose}>×</button></header><p className="pcm-module-drawer__intro">Acessos complementares habilitados pelo TI para o seu perfil.</p>
    <nav aria-label="Funções disponíveis">{[...new Set(entries.map(item => item.group))].map(group => <section key={group}><h3>{group}</h3>{entries.filter(item => item.group === group).map(item => <button key={item.id} type="button" onClick={() => { item.onSelect(); onClose() }}><span><strong>{item.label}</strong>{item.description && <small>{item.description}</small>}</span><span aria-hidden="true">→</span></button>)}</section>)}</nav>
  </dialog>
}
