// The Line Mark (ADR-0033 decision 10, look A of #497): a sign on the corner of a line's badge, and the same two symbols on the
// Notice Line and its card. A triangle with "!" is a disruption, a square with a turning arrow a change.
import React from 'react';
import { useTranslation } from '../i18n';
import './LineMark.css';

const SHAPE = {
  disruption: <><path className="ink" d="M6 .6 11.8 11H.2Z" /><path className="cut" d="M6 4.6v2.6M6 9.3v.01" /></>,
  change: <><rect className="ink" x=".6" y=".6" width="10.8" height="10.8" rx="2.4" /><path className="cut" d="M3.6 9.2V6a1.2 1.2 0 0 1 1.2-1.2h3.6M6.6 2.8l2.1 2-2.1 2" /></>,
};
const sign = (kind) => function Sign({ size, className = '', ...rest }) {
  return <svg className={`kind-sign ${className}`} data-shape={kind} viewBox="0 0 12 12" width={size} height={size} {...rest}>{SHAPE[kind]}</svg>;
};
export const DisruptionSign = sign('disruption');
export const ChangeSign = sign('change');

/** For the badge the mark sits on: it is absolute, so the row and the badge keep their sizes. */
export const marked = (kind) => (kind ? { position: 'relative' } : null);

/** Inside a badge. `small`: a badge 18px high, whose number the full sign would cover. */
const LineMark = ({ kind, small }) => {
  const { t } = useTranslation();
  if (!kind) return null;
  const Sign = kind === 'disruption' ? DisruptionSign : ChangeSign;
  return (
    <>
      <span className={`line-mark${small ? ' line-mark-small' : ''}`} data-kind={kind === 'diversion' ? 'change' : kind} aria-hidden="true"><Sign /></span>
      <span className="visually-hidden"> {t(`serviceStatus.kind.${kind}`)}</span>
    </>
  );
};

export default LineMark;
