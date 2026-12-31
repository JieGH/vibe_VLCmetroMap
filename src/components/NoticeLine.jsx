// The Notice Line of a board (ADR-0033, decisions 3 and 4): icon, a few words, line badges where needed, "+2" for more. A tap opens the cards in place.
import React, { useState } from 'react';
import { useTranslation } from '../i18n';
import { noticeParts } from './noticeParts';

const NoticeLine = (props) => {
  const { t, language } = useTranslation();
  const [open, setOpen] = useState(false);
  const { button, cards } = noticeParts({ ...props, open, onToggle: setOpen, t, language });
  return <div className="notice-line">{button}{cards}</div>;
};

// The switch, and beside it the notice block (#523). `left`: it keeps its place at the left with no block.
export const SwitchRow = ({ pill, block, left }) => (block || left ? <div className="notice-row">{pill}{block}</div> : pill);

export default NoticeLine;
