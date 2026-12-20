export function clonePcmPrintBoard(board: HTMLElement, targetDocument: Document): HTMLElement {
  const copy = targetDocument.importNode(board, true) as HTMLElement
  copy.removeAttribute('id')
  copy.querySelectorAll('.pcm-canvas__group-controls, .pcm-canvas__resize-handle, .pcm-canvas__select-handle, .pcm-canvas__palette-control, .pcm-canvas__context-menu').forEach(element => element.remove())
  return copy
}
