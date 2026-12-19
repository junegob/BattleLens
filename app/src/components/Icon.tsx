import type { JSX } from 'preact';

export type IconName =
  | 'sign-in'
  | 'lobby'
  | 'battle'
  | 'coach'
  | 'teams'
  | 'editor'
  | 'study'
  | 'history'
  | 'viewer'
  | 'settings'
  | 'check'
  | 'alert'
  | 'info'
  | 'shield'
  | 'user'
  | 'spark'
  | 'dot'
  | 'sun'
  | 'moon'
  | 'monitor'
  | 'chevron'
  | 'arrow-left'
  | 'arrow-right'
  | 'arrow-down'
  | 'first-page'
  | 'last-page'
  | 'book'
  | 'eye'
  | 'eye-off'
  | 'refresh'
  | 'chat'
  | 'plus'
  | 'minus'
  | 'trash'
  | 'save'
  | 'undo'
  | 'copy'
  | 'close'
  | 'clipboard'
  | 'import'
  | 'bang'
  | 'male'
  | 'female'
  | 'genderless'
  | 'random'
  | 'tera'
  | 'mega'
  | 'star'
  | 'nature'
  | 'hourglass'
  | 'flag'
  | 'menu';

export interface IconProps {
  name: IconName;
  class?: string;
}

const PATHS: Record<IconName, JSX.Element> = {
  'sign-in': (
    <>
      <path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4" />
      <path d="M14 8l4 4-4 4" />
      <path d="M18 12H9" />
    </>
  ),
  lobby: (
    <>
      <path d="M6 4.5 19 12 6 19.5z" />
    </>
  ),
  battle: <path d="M13 2.5 5 13.5h6L9.5 21.5 19 10h-6.5z" />,
  coach: (
    <>
      <path d="M4 5.5h16v10H9.5L4 19.5z" />
      <path d="M8 9.5h8M8 12.5h5" />
    </>
  ),
  teams: (
    <>
      <path d="M12 3 3 8l9 5 9-5z" />
      <path d="M3 12l9 5 9-5" />
      <path d="M3 16l9 5 9-5" />
    </>
  ),
  editor: (
    <>
      <path d="M4 20h4L19 9l-4-4L4 16z" />
      <path d="M13.5 6.5l4 4" />
    </>
  ),
  study: (
    <>
      <path d="M4 5c3-1 5-1 8 1 3-2 5-2 8-1v14c-3-1-5-1-8 1-3-2-5-2-8-1z" />
      <path d="M12 6v14" />
    </>
  ),
  history: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7v5.3l3.4 2" />
    </>
  ),
  viewer: (
    <>
      <rect x="3" y="4.5" width="18" height="12.5" rx="2" />
      <path d="M8 21h8M12 17v4" />
      <path d="M10.5 8.2 15 11l-4.5 2.8z" />
    </>
  ),
  settings: (
    <>
      <path d="M4 7h9M18 7h2M4 17h2M11 17h9" />
      <circle cx="15.5" cy="7" r="2.2" />
      <circle cx="8.5" cy="17" r="2.2" />
    </>
  ),
  check: <path d="M4.5 12.5 9.5 17.5 19.5 6.5" />,
  alert: (
    <>
      <path d="M12 3.5 2.8 19.5h18.4z" />
      <path d="M12 9.5v4.5M12 16.8v.2" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5M12 7.8v.2" />
    </>
  ),
  shield: <path d="M12 3l7 3v6c0 4.4-3 7.4-7 9-4-1.6-7-4.6-7-9V6z" />,
  user: (
    <>
      <circle cx="12" cy="8" r="3.6" />
      <path d="M4.5 20c1.2-3.6 4-5.2 7.5-5.2s6.3 1.6 7.5 5.2" />
    </>
  ),
  spark: (
    <path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8" />
  ),
  dot: <circle cx="12" cy="12" r="4" fill="currentColor" stroke="none" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6" />
    </>
  ),
  moon: <path d="M20 14.2A8.3 8.3 0 0 1 9.8 4 8.4 8.4 0 1 0 20 14.2z" />,
  monitor: (
    <>
      <rect x="3" y="4.5" width="18" height="12.5" rx="2" />
      <path d="M8 21h8M12 17v4" />
    </>
  ),
  chevron: <path d="M9 6l6 6-6 6" />,
  'arrow-left': (
    <>
      <path d="M19 12H5" />
      <path d="M11 6l-6 6 6 6" />
    </>
  ),
  'arrow-right': (
    <>
      <path d="M5 12h14" />
      <path d="M13 6l6 6-6 6" />
    </>
  ),
  'arrow-down': (
    <>
      <path d="M12 4v15" />
      <path d="M6 13l6 6 6-6" />
    </>
  ),
  refresh: (
    <>
      <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
      <path d="M23 4v6h-6" />
    </>
  ),
  'first-page': (
    <>
      <path d="M5 5v14" />
      <path d="M19 12H9" />
      <path d="M13 8l-4 4 4 4" />
    </>
  ),
  'last-page': (
    <>
      <path d="M19 5v14" />
      <path d="M5 12h10" />
      <path d="M11 8l4 4-4 4" />
    </>
  ),
  book: (
    <>
      <path d="M4 5c3-1 5-1 8 1 3-2 5-2 8-1v14c-3-1-5-1-8 1-3-2-5-2-8-1z" />
      <path d="M12 6v14" />
    </>
  ),
  eye: (
    <>
      <path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12s-3.5 6.5-9.5 6.5S2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  'eye-off': (
    <>
      <path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12s-3.5 6.5-9.5 6.5S2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="3" />
      <path d="M4 4l16 16" />
    </>
  ),
  chat: (
    <>
      <path d="M4 5.5h16v10H9.5L4 19.5z" />
      <path d="M8 9.5h8M8 12.5h5" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  trash: (
    <>
      <path d="M4 7h16" />
      <path d="M9 7V4h6v3" />
      <path d="M6 7l1 13h10l1-13" />
      <path d="M10 11v5M14 11v5" />
    </>
  ),
  save: (
    <>
      <path d="M5 4h11l3 3v13H5z" />
      <path d="M8 4v5h7V4" />
      <path d="M8 20v-6h8v6" />
    </>
  ),
  undo: (
    <>
      <path d="M9 8H5V4" />
      <path d="M5.5 8.5A8 8 0 1 1 4 14" />
    </>
  ),
  copy: (
    <>
      <rect x="8" y="8" width="11" height="12" rx="2" />
      <path d="M5 16V6a2 2 0 0 1 2-2h9" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6L6 18" />,
  clipboard: (
    <>
      <rect x="5" y="5" width="14" height="16" rx="2" />
      <path d="M9 5V3h6v2" />
      <path d="M9 11h6M9 15h4" />
    </>
  ),
  import: (
    <>
      <path d="M12 4v11" />
      <path d="M8 11l4 4 4-4" />
      <path d="M5 19h14" />
    </>
  ),
  bang: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.2v5.8" />
      <path d="M12 16.4v.2" />
    </>
  ),
  male: (
    <>
      <circle cx="10" cy="14" r="4.6" />
      <path d="M13.4 10.6 20 4M15 4h5v5" />
    </>
  ),
  female: (
    <>
      <circle cx="12" cy="9" r="4.6" />
      <path d="M12 13.6V21M8.4 17.6h7.2" />
    </>
  ),
  genderless: (
    <>
      <circle cx="12" cy="12" r="5" />
      <path d="M4 12h3M17 12h3" />
    </>
  ),
  random: (
    <>
      <path d="M3 7h3.2c4.2 0 5.4 10 9.6 10H21" />
      <path d="M3 17h3.2c1.6 0 2.8-1.5 3.8-3.2M13.9 10.1C14.9 8.4 16 7 17.6 7H21" />
      <path d="M18.2 3.8 21.5 7l-3.3 3.2M18.2 13.8 21.5 17l-3.3 3.2" />
    </>
  ),
  tera: (
    <>
      <path d="M12 3l7 5-7 13L5 8z" />
      <path d="M5 8h14M12 3l-3 5 3 13 3-13-3-5z" />
    </>
  ),
  mega: (
    <>
      <path d="M7.3 3.5c3.7 2.8 3.7 5.7 0 8.5s-3.7 5.7 0 8.5" />
      <path d="M16.7 3.5c-3.7 2.8-3.7 5.7 0 8.5s3.7 5.7 0 8.5" />
      <path d="M8.4 6.4h7.2M7.2 12h9.6M8.4 17.6h7.2" />
    </>
  ),
  star: <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" />,
  nature: (
    <>
      <path d="M5 19c0-8 5-13 14-14-1 9-6 14-14 14z" />
      <path d="M5 19c3-5 6-8 10-10" />
    </>
  ),
  hourglass: (
    <>
      <path d="M6 3h12M6 21h12" />
      <path d="M7 3v3.2c0 2 1.3 3.3 5 5.8 3.7-2.5 5-3.8 5-5.8V3" />
      <path d="M7 21v-3.2c0-2 1.3-3.3 5-5.8 3.7 2.5 5 3.8 5 5.8V21" />
    </>
  ),
  flag: (
    <>
      <path d="M6 21V3" />
      <path d="M6 4h12l-2.4 4.2L18 12.5H6" />
    </>
  ),
  menu: (
    <>
      <path d="M4 7h16" />
      <path d="M4 12h16" />
      <path d="M4 17h16" />
    </>
  ),
};

/** Small inline SVG icon set so the UI has no external icon fonts or assets. */
export function Icon({ name, class: className }: IconProps) {
  const filled = name === 'lobby' || name === 'battle';
  return (
    <svg
      class={className ? `icon ${className}` : 'icon'}
      data-icon={name}
      viewBox="0 0 24 24"
      width="1em"
      height="1em"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}
