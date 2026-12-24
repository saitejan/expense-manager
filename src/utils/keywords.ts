/**
 * Keyword matching for tags and description groups.
 * A short keyword must be a whole word (a plural "s" is fine): "ola" matches "Ola ride" but not "Coca Cola",
 * and "rent" matches "Rent" but not "Parent gift". A longer keyword may sit inside a word, because
 * payee names in bank alerts are often glued together ("SWIGGYLIMITED").
 */
const WHOLE_WORD_MAX = 4;
const cache = new Map<string, RegExp>();

const wholeWord = (keyword: string): RegExp => {
  let pattern = cache.get(keyword);
  if (!pattern) {
    const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    pattern = new RegExp(`${/^[a-z]/.test(keyword) ? '(?<![a-z])' : ''}${escaped}${/[a-z]$/.test(keyword) ? 's?(?![a-z])' : ''}`);
    cache.set(keyword, pattern);
  }
  return pattern;
};

/** @param text - Lower-case text. @param keyword - Lower-case keyword */
export const hasKeyword = (text: string, keyword: string): boolean =>
  keyword.trim().length <= WHOLE_WORD_MAX ? wholeWord(keyword).test(text) : text.includes(keyword);
