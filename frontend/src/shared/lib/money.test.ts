import { formatCop } from './money';

function normalizeSpaces(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

describe('formatCop', () => {
  it('formats integer cents as Colombian pesos', () => {
    expect(normalizeSpaces(formatCop(1_500_000))).toBe('$ 15.000');
  });

  it('formats zero cents', () => {
    expect(normalizeSpaces(formatCop(0))).toBe('$ 0');
  });

  it('matches Intl.NumberFormat es-CO COP output on cents divided by 100', () => {
    const expected = new Intl.NumberFormat('es-CO', {
      style: 'currency',
      currency: 'COP',
    }).format(125_000);

    expect(formatCop(12_500_000)).toBe(expected);
  });
});
