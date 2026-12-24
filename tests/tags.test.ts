import { describe, expect, it } from 'vitest';
import { matchDescriptionGroup, stripStopPrefix } from '../src/constants/descriptionGroups';
import { guessTag, suggestTag } from '../src/services/gmail/tagMapper';
import { hasKeyword } from '../src/utils/keywords';
import { at } from './fixtures';

describe('keywords', () => {
  it('match a short keyword as a whole word only', () => {
    expect(hasKeyword('ola ride', 'ola')).toBe(true);
    expect(hasKeyword('two cabs', 'cab')).toBe(true);
    expect(hasKeyword('coca cola', 'ola')).toBe(false);
    expect(hasKeyword('jio5g', 'jio')).toBe(true); // a digit ends the word
    expect(hasKeyword('ravi@ybl', '@ybl')).toBe(true);
  });

  it('match a longer keyword inside a glued payee name', () => {
    expect(hasKeyword('swiggylimited', 'swiggy')).toBe(true);
  });
});

describe('tag guess', () => {
  it.each([
    ['SWIGGYLIMITED', 'Food'],
    ['Ola ride', 'Travel'],
    ['OLACABS', 'Travel'],
    ['Zerodha SIP payment', 'Investment'], // before Bills, which has "payment"
    ['VI recharge', 'Bills'],
    ['Dental lab', 'Hospital'],
  ])('%s is %s', (text, tag) => expect(suggestTag(text)).toBe(tag));

  it.each(['Coca Cola', 'Movie night', 'Latest order', 'Cabbage', 'Emirates', 'Services fee'])('%s has no keyword', text =>
    expect(suggestTag(text)).toBe('Other'));

  it("prefers the user's own history", () => {
    const history = [at('2026-12-01T10:00:00', 'Swiggy', 'Me')];
    expect(guessTag('swiggy', history)).toBe('Me');
    expect(guessTag('Coca Cola', history)).toBeUndefined();
  });
});

describe('description groups', () => {
  it('groups by keyword', () => {
    expect(matchDescriptionGroup('House rent Dec')).toBe('Rent');
    expect(matchDescriptionGroup('Tea at station')).toBe('Tea');
    expect(matchDescriptionGroup('Uber to airport')).toBe('Cab Rides');
  });

  it.each(['Parent gift', 'Steak dinner', 'Team outing', 'Credit card bill'])('leaves "%s" out', text =>
    expect(matchDescriptionGroup(text)).toBeNull());

  it('drops the leading words', () => {
    expect(stripStopPrefix('Shopping in Corner Store')).toBe('Corner Store');
  });
});
