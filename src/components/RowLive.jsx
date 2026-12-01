// The live / not-live mark in front of one train or bus time.
import React from 'react';
import { Live } from './journey/journeyParts';
import { isRowLive } from '../utils/liveRow';

const RowLive = ({ row, now, gap = 0 }) => (
  <span style={{ display: 'inline-flex', alignItems: 'center', verticalAlign: 'middle', flexShrink: 0, marginRight: gap }}>
    <Live on={isRowLive(row, now)} />
  </span>
);

export default RowLive;
