// Clipboard copy helper for copyable room IDs and Battle Lens room links. No timers or IPC needed.

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to the legacy DOM copy path (for example when clipboard permission is denied).
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '0';
    area.style.left = '-9999px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.focus();
    area.select();
    const copied =
      typeof document.execCommand === 'function' ? document.execCommand('copy') : false;
    area.remove();
    return copied;
  } catch {
    return false;
  }
}
