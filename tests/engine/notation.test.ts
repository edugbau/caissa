import { describe, expect, it } from 'vitest';
import { formatMoveSequence, formatSan } from '../../src/engine/notation';

describe('engine/notation', () => {
  it('formats single SAN moves across EN, ES, and Figurine styles', () => {
    expect(formatSan('Nf3', 'san-en')).toBe('Nf3');
    expect(formatSan('Nf3', 'san-es')).toBe('Cf3');
    expect(formatSan('Nf3', 'figurine')).toBe('♞f3');

    expect(formatSan('8.Bxb4+', 'san-es')).toBe('8.Axb4+');
    expect(formatSan('8.Bxb4+', 'figurine')).toBe('8.♝xb4+');

    expect(formatSan('7...Qxd1#', 'san-es')).toBe('7...Dxd1#');
    expect(formatSan('7...Qxd1#', 'figurine')).toBe('7...♛xd1#');

    expect(formatSan('Nbd7', 'san-es')).toBe('Cbd7');
    expect(formatSan('Nbd7', 'figurine')).toBe('♞bd7');

    expect(formatSan('Rfe1', 'san-es')).toBe('Tfe1');
    expect(formatSan('Rfe1', 'figurine')).toBe('♜fe1');

    expect(formatSan('Kf1', 'san-es')).toBe('Rf1');
    expect(formatSan('Kf1', 'figurine')).toBe('♚f1');
  });

  it('preserves pawn moves, castling, and transforms promotions cleanly', () => {
    expect(formatSan('e4', 'san-es')).toBe('e4');
    expect(formatSan('e4', 'figurine')).toBe('e4');
    expect(formatSan('bxc6', 'san-es')).toBe('bxc6');
    expect(formatSan('bxc6', 'figurine')).toBe('bxc6');

    expect(formatSan('O-O', 'san-es')).toBe('O-O');
    expect(formatSan('O-O', 'figurine')).toBe('O-O');
    expect(formatSan('12.O-O-O', 'san-es')).toBe('12.O-O-O');
    expect(formatSan('12.O-O-O', 'figurine')).toBe('12.O-O-O');

    expect(formatSan('e8=Q+', 'san-es')).toBe('e8=D+');
    expect(formatSan('e8=Q+', 'figurine')).toBe('e8=♛+');
    expect(formatSan('axb1=N', 'san-es')).toBe('axb1=C');
    expect(formatSan('axb1=N', 'figurine')).toBe('axb1=♞');
  });

  it('formats full PV move sequences without breaking spacing or move numbers', () => {
    const pv = '8.Bxb4 Nxb4 9.Bxf7+ Kxf7 10.O-O e8=Q';
    expect(formatMoveSequence(pv, 'san-en')).toBe(pv);
    expect(formatMoveSequence(pv, 'san-es')).toBe('8.Axb4 Cxb4 9.Axf7+ Rxf7 10.O-O e8=D');
    expect(formatMoveSequence(pv, 'figurine')).toBe('8.♝xb4 ♞xb4 9.♝xf7+ ♚xf7 10.O-O e8=♛');
  });
});
