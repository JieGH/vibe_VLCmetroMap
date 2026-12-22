// @vitest-environment jsdom
import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { RenfeMark } from './ModeMarks';
import { TRAIN_PATH } from '../utils/renfeTrainShape';

describe('RenfeMark (#281)', () => {
  it('draws the shared train shape in Cercanias red on white, with no letter', () => {
    const { container } = render(<RenfeMark size={16} data-testid="mark" />);
    const mark = screen.getByTestId('mark');
    expect(mark.textContent).toBe('');
    expect(mark.style.width).toBe('16px');
    expect(mark.style.background).toBe('rgb(255, 255, 255)');
    const path = container.querySelector('svg path');
    expect(path.getAttribute('d')).toBe(TRAIN_PATH);
    expect(path.getAttribute('fill')).toBe('#D93139');
    expect(path.getAttribute('fill-rule')).toBe('evenodd');
  });
});
