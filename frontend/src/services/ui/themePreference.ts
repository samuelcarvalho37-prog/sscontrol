export type VorqixTheme = 'light' | 'dark'

export function readVorqixTheme(_accountId?: string | null): VorqixTheme {
  return 'light'
}

export function applyVorqixTheme(_theme: VorqixTheme, _accountId?: string | null): void {
  document.documentElement.dataset.vorqixTheme = 'light'
  document.documentElement.style.colorScheme = 'light'
}

export function saveVorqixTheme(_theme: VorqixTheme, accountId?: string | null): void {
  if (!accountId) return
  try {
    window.localStorage.removeItem(`vorqix.ui.theme.account.${encodeURIComponent(accountId)}`)
  } catch {
    // O tema claro é fixo mesmo quando o armazenamento está indisponível.
  }
}

export function nextVorqixTheme(_theme: VorqixTheme): VorqixTheme {
  return 'light'
}
