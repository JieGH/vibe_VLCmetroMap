// Inline styles shared by the journey list, detail and On trip view.
export const quiet = { fontSize: '.7rem', color: 'var(--text-secondary)', fontWeight: 700 };
export const CARD_BG = 'var(--bg-panel-solid)'; // any lighter and the cancelled word in the due red drops below 4.5:1
export const card = {
  background: CARD_BG, border: '1px solid var(--border-color)', borderRadius: 12,
  boxShadow: '0 1px 3px rgba(0,0,0,.12)', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 8,
};
export const rowStyle = { display: 'flex', alignItems: 'center', gap: 8, fontSize: '.85rem', fontWeight: 700 };

