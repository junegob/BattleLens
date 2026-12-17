import { useEffect, useRef, useState } from 'preact/hooks';

import { Icon } from './Icon';

export interface AccountMenuProps {
  username: string;
  onSignOut: () => Promise<void> | void;
}

/** Top-bar account button with a small menu containing Sign out. */
export function AccountMenu({ username, onSignOut }: AccountMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div class="account-menu" ref={rootRef}>
      <button
        type="button"
        class="account-chip account-menu-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Account menu for ${username}`}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name="user" class="account-icon" />
        <span class="account-name">{username}</span>
        <span class="account-caret" aria-hidden="true">
          ▾
        </span>
      </button>
      {open && (
        <div class="account-menu-list" role="menu" aria-label="Account">
          <div class="account-menu-header">
            <strong>{username}</strong>
            <span>Signed in</span>
          </div>
          <button
            type="button"
            role="menuitem"
            class="account-menu-item"
            onClick={() => {
              setOpen(false);
              void Promise.resolve(onSignOut()).catch(() => {});
            }}
          >
            <Icon name="sign-in" class="account-menu-item-icon" />
            <span>Sign out</span>
          </button>
        </div>
      )}
    </div>
  );
}
