const closedStatuses = new Set([
  'COMPLETED', 'CONCLUIDA', 'CONCLUÍDA', 'CLOSED', 'ENCERRADA',
  'CANCELLED', 'CANCELED', 'CANCELADA',
])

export function isClosedPlantOrder(status: string): boolean {
  return closedStatuses.has(status.trim().toUpperCase())
}

export function isOpenCriticalPlantOrder(order: { status: string; priority: string }): boolean {
  return order.priority.trim().toUpperCase() === 'CRITICAL' && !isClosedPlantOrder(order.status)
}
