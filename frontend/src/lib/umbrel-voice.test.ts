import { describe, expect, it } from 'vitest';
import { firstSpeakableSentence, audioChunks, spokenLanguage } from './umbrel-voice';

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


describe('firstSpeakableSentence', () => {
  it('waits for a completed candidate whose next live token has arrived', () => {
    expect(firstSpeakableSentence('The first complete sentence')).toBe('');
    expect(firstSpeakableSentence('The first complete sentence.')).toBe('');
    expect(firstSpeakableSentence('The first complete sentence. Here')).toBe('The first complete sentence.');
  });
  it('does not read out code or links from an incomplete stream', () => {
    expect(firstSpeakableSentence('The answer is a `code snippet. Continue')).toBe('');
    expect(firstSpeakableSentence('Read the guide at https://example.test. Continue')).toBe('');
  });
});
