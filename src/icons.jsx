const S = ({ children, size = 18, fill = 'none', ...p }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={fill} stroke={fill === 'none' ? 'currentColor' : 'none'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
    {children}
  </svg>
);

export const Logo = () => (
  <S size={22} style={{ color: 'var(--accent)' }}><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1.5" /></S>
);
export const Search = () => <S size={16}><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></S>;
export const Play = ({ size = 18 }) => <S size={size} fill="currentColor"><path d="M7 4l13 8-13 8z" /></S>;
export const Pause = ({ size = 18 }) => <S size={size} fill="currentColor"><rect x="6" y="4" width="4" height="16" /><rect x="14" y="4" width="4" height="16" /></S>;
export const Prev = () => <S size={20} fill="currentColor"><path d="M19 20L9 12l10-8v16zM5 19V5h2v14z" /></S>;
export const Next = () => <S size={20} fill="currentColor"><path d="M5 4l10 8-10 8V4zM17 5h2v14h-2z" /></S>;
export const Shuffle = () => <S><path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5" /></S>;
export const Repeat = () => <S><path d="M17 1l4 4-4 4M3 11V9a4 4 0 014-4h14M7 23l-4-4 4-4M21 13v2a4 4 0 01-4 4H3" /></S>;
export const Volume = () => <S><path d="M11 5L6 9H2v6h4l5 4zM15.5 8.5a5 5 0 010 7M19 5a10 10 0 010 14" /></S>;
export const Disc = ({ size = 28 }) => <S size={size}><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="2" /></S>;
export const Folder = () => <S><path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z" /></S>;
export const Back = () => <S size={16}><path d="M15 18l-6-6 6-6" /></S>;
export const Close = () => <S size={16}><path d="M18 6L6 18M6 6l12 12" /></S>;
