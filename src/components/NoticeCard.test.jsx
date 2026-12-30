// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { Notice } from './NoticeCard';

afterEach(cleanup);
const show = (title, body) => render(<Notice network="emt" language="es" now={Date.parse('2026-12-30T12:00:00Z')} t={(k) => k}
  n={{ kind: 'info', group: 'older', lines: [], start: null, end: null, link: null, texts: { es: { title, body } } }} />);

describe('the text of a Notice card (#499)', () => {
  it('shows a short rest at once, with no button', () => {
    const { container } = show('Beniferri: Avería en ascensor', 'Beniferri: Avería en ascensor. Acceso Av de las Cortes Valencianas, 35');
    expect(container.querySelector('.ss-text').textContent.trim()).toBe('Beniferri: Avería en ascensor. Acceso Av de las Cortes Valencianas, 35');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('keeps a long rest behind the button', () => {
    const rest = 'Los días de partido en Mestalla, la línea puede modificar su recorrido en dirección al centro de la ciudad y saltarse paradas.';
    show('Modificación de recorrido de la línea 32 por partido de fútbol', rest);
    const button = screen.getByRole('button');
    expect(button.textContent).not.toContain('Mestalla');
    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(button.textContent).toContain(rest);
  });
});
