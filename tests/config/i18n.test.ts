import { describe, expect, it } from 'vitest';
import { detectLanguageFromList } from '../../src/config/i18n';

describe('config/i18n', () => {
  it('defaults to English unless user primary browser language is Spanish', () => {
    expect(detectLanguageFromList(['es-ES', 'en-US'])).toBe('es');
    expect(detectLanguageFromList(['es'])).toBe('es');
    expect(detectLanguageFromList(['en-US', 'es-ES'])).toBe('en');
    expect(detectLanguageFromList(['fr-FR', 'de-DE'])).toBe('en');
    expect(detectLanguageFromList([])).toBe('en');
  });
});
