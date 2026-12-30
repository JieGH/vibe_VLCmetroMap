// The Notice Line of a board (ADR-0033, decisions 3 and 4): icon, a few words, line badges where needed, "+2" for more. A tap opens the cards in place.
import React, { useState } from 'react';
import { useTranslation } from '../i18n';
import { noticeParts } from './noticeParts';

/** `open` and `onToggle`: for a board that moves when the cards open. */
const NoticeLine = ({ open: held, onToggle, ...props }) => {
  const { t, language } = useTranslation();
  const [own, setOwn] = useState(false);
  const { button, cards } = noticeParts({ ...props, open: held ?? own, onToggle: onToggle ?? setOwn, t, language });
  return <div className="notice-line">{button}{cards && cards()}</div>;
};

export default NoticeLine;
