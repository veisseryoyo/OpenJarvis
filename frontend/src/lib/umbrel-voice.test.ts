import { describe, expect, it } from 'vitest';
import { audioChunks, spokenLanguage } from './umbrel-voice';

describe('voice output', () => {
  it('keeps output under the Groq character cap without speaking links or code blocks', () => {
    const parts = audioChunks('Hello **Jarvis** https://example.test ```secret code``` ' + 'some words '.repeat(55));
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((part) => Array.from(part).length <= 185)).toBe(true);
    expect(parts.join(' ')).not.toContain('http');
    expect(parts.join(' ')).not.toContain('secret code');
  });
  it('chooses speech model based on text in automatic and alternate language modes', () => {
    expect(spokenLanguage('auto', 'מוכן לדבר.')).toBe('he');
    expect(spokenLanguage('auto', 'مرحبا')).toBe('ar');
    expect(spokenLanguage('auto', 'Ready.')).toBe('en');
  });
});
