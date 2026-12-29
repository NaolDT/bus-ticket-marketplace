import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import App from '../App';
import { formatAddisDateTime, formatSantimToETB, isValidEthiopianPhone } from '../utils/format';

describe('Phase 8: Bilingual React PWA Frontend', () => {
  beforeEach(() => {
    localStorage.clear();
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: async () => ({ cities: [], announcements: [] }),
    });
  });

  it('AC-06: renders complete home UI in English and switches/persists Amharic', async () => {
    render(<App />);

    expect(await screen.findByText('Intercity Bus Travel Across Ethiopia')).toBeInTheDocument();
    await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(2));

    const langBtn = screen.getByRole('button', { name: 'አማርኛ' });
    fireEvent.click(langBtn);

    expect(screen.getByText('በመላው ኢትዮጵያ የአውቶቡስ ትኬት በቀላሉ ያስይዙ')).toBeInTheDocument();
    expect(localStorage.getItem('guzo_language')).toBe('am');
    expect(document.documentElement.lang).toBe('am');
  });

  it('I18N-02, I18N-03, I18N-04: validates Ethiopian phone, formats santim in ETB, and formats EAT/Ethiopian clock', () => {
    expect(isValidEthiopianPhone('+251911223344')).toBe(true);
    expect(isValidEthiopianPhone('0911223344')).toBe(false);

    expect(formatSantimToETB(125000)).toBe('1,250.00 ETB');

    // 06:00 EAT (03:00 UTC) = 12:00 Day LT in Ethiopian clock
    const utcDawn = '2026-12-30T03:00:00.000Z';
    expect(formatAddisDateTime(utcDawn, { useEthiopian: false })).toBe('2026-12-30 06:00 EAT');
    expect(formatAddisDateTime(utcDawn, { language: 'en', useEthiopian: true })).toContain('12:00 Day LT');
  });
});
