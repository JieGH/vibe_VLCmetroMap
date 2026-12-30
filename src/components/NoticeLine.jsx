// The Notice Line of a board (ADR-0033, decisions 3 and 4): icon, a few words, line badges where needed. A tap opens `children` in place.
import React, { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import './NoticeLine.css';

const NoticeLine = ({ icon: Icon, text, badges, children }) => {
  const [open, setOpen] = useState(false);
  return (
    <div className="notice-line">
      <button type="button" className="notice-line-btn pressable" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Icon size={16} aria-hidden="true" />
        <span className="notice-line-text">{text}</span>
        {badges}
        <ChevronRight size={18} aria-hidden="true" className="notice-line-chev" />
      </button>
      {open && <div className="notice-line-open">{children}</div>}
    </div>
  );
};

export default NoticeLine;
