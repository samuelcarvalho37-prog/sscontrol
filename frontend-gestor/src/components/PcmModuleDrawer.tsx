import { useEffect, useRef } from 'react'

export interface PcmMenuEntry { id: string; label: string; group: string; onSelect: () => void }
export function PcmModuleDrawer({ entries, onClose }: { entries: PcmMenuEntry[]; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const dialog = ref.current; if (dialog && !dialog.open) dialog.showModal() }, [])
  return <dialog ref={ref} className="pcm-module-drawer" aria-labelledby="pcm-module-drawer-title" onCancel={onClose} onClose={onClose} onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <header><h2 id="pcm-module-drawer-title">Seu ambiente</h2><button type="button" aria-label="Fechar menu" onClick={onClose}>×</button></header>
    <nav aria-label="Funções disponíveis">{[...new Set(entries.map(item => item.group))].map(group => <section key={group}><h3>{group}</h3>{entries.filter(item => item.group === group).map(item => <button key={item.id} type="button" onClick={() => { item.onSelect(); onClose() }}>{item.label}<span aria-hidden="true">→</span></button>)}</section>)}</nav>
  </dialog>
}
