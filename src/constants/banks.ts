/**
 * Indian banks and card issuers, found by name in alert text or sender address.
 * When two names start at the same place in the text, the first entry wins ("SBI Card" before "SBI").
 */
export const BANKS: [name: string, pattern: RegExp][] = [
  ['HDFC Bank', /hdfc/i],
  ['ICICI Bank', /icici/i],
  ['SBI Card', /sbi\s?card/i],
  ['SBI', /\bsbi|state bank of india/i],
  ['Axis Bank', /\baxis\b|axisbank/i],
  ['Kotak', /kotak/i],
  ['IDFC First', /idfc/i],
  ['Yes Bank', /yes\s?bank/i],
  ['IndusInd', /indusind/i],
  ['AU Bank', /\bau\s+(?:small finance\s+)?bank|aubank/i],
  ['Federal Bank', /federal\s?bank/i],
  ['RBL Bank', /\brbl/i],
  ['Bank of Baroda', /bank of baroda|\bbob\b|bobcard/i],
  ['PNB', /\bpnb\b|punjab national/i],
  ['Canara Bank', /canara/i],
  ['Union Bank', /union\s?bank/i],
  ['IDBI Bank', /\bidbi/i],
  ['Bank of India', /bank of india/i],
  ['HSBC', /hsbc/i],
  ['Standard Chartered', /standard chartered|\bsc\.com/i],
  ['Amex', /american\s?express|\bamex\b/i],
  ['OneCard', /one\s?card/i],
  ['Slice', /\bslice(?:it)?\b/i],
  ['Jupiter', /jupiter/i],
  ['Fi', /\bfi\.money\b|\bfi money\b/i],
  ['Paytm Payments Bank', /paytm payments bank|paytmbank/i],
];
