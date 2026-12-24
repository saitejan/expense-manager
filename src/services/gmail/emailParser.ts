/**
 * Email parser service
 * Parses transaction emails and extracts expense information
 */

import type { ParsedTransaction } from '../../types/gmail';
import { findMatchingPattern, AMOUNT_PATTERNS } from './transactionPatterns.ts';
import { suggestTag } from './tagMapper.ts';
import { detectBank, isCardAlert } from '../../utils/accounts.ts';

/**
 * Parse amount from text, removing commas and converting to number
 */
const parseAmount = (amountStr: string): number => {
    const cleaned = amountStr.replace(/,/g, '');
    return parseFloat(cleaned);
};

/**
 * Determine transaction type (debit or credit)
 */
const determineTransactionType = (subject: string, body: string): 'debit' | 'credit' | 'refund' => {
    const combinedText = `${subject} ${body}`.toLowerCase();

    // Money back for a purchase reduces spending instead of counting as income.
    // Debit alerts can mention refunds in their footer. So a debit word rules out a refund.
    if (/\b(refund|refunded|reversal|reversed)\b/.test(combinedText) && !/\b(debited|spent|withdrawn|purchase)\b/.test(combinedText)) return 'refund';

    // A transfer the user sent: "NEFT of Rs 5000 to RAVI credited to the beneficiary account"
    if (/\bcredited\s+to\s+(?:the\s+)?(?:beneficiary|payee|merchant)\b/.test(combinedText)) return 'debit';

    // Money in that mentions a payment: "credited to A/c XX1234 by UPI payment from RAVI", "received a payment of Rs 500".
    // "Payment" alone says nothing about the direction. A payment to a credit card is not income, so it stays out.
    const sent = /\b(?:debited|deducted|paid|spent|withdrawn|purchase)\b/.test(combinedText);
    const arrived = /\b(?:credited|deposited|cashback)\b|\breceived\s+(?:a\s+)?payment\b|\breceived\b.*\bfrom\b/.test(combinedText);
    if (arrived && !sent && !/\bcredit\s*card\b/.test(combinedText)) return 'credit';

    const debitKeywords = ['debited', 'deducted', 'paid', 'spent', 'withdrawn', 'purchase', 'payment'];
    // "has a credit by NEFT" (SBI); "credit card" stays out
    if (/\b(?:a|has a)\s+credit\s+(?:by|of)\b/.test(combinedText) && !/\bdebit/.test(combinedText)) return 'credit';

    const creditKeywords = ['credited', 'deposited', 'received', 'refund', 'cashback', 'reward'];

    const hasDebit = debitKeywords.some(keyword => combinedText.includes(keyword));
    const hasCredit = creditKeywords.some(keyword => combinedText.includes(keyword));

    // If both or neither, default to debit (most common)
    if (hasCredit && !hasDebit) return 'credit';
    return 'debit';
};

/**
 * Bank SMS formats the per-bank patterns miss, tried when the pattern finds no merchant
 */
const FALLBACK_MERCHANT_PATTERNS = [
    /\b(?:to|at)\s+(?:VPA\s+)?([A-Za-z0-9._-]+)@[A-Za-z]+/i, // UPI id: "to VPA zomato@ybl", "to swiggy@icici"
    /UPI\/P2[AM]\/\d+\/([^/\s]+)/i, // Axis: "UPI/P2M/123456/SWIGGY"
    /;\s*([A-Za-z0-9 .&'-]+?)\s+credited/i, // ICICI: "on 23-Oct-26; SWIGGY credited"
    /\b(?:debit|credit)\s+by\s+([A-Za-z][A-Za-z0-9 .&'-]*?)(?=\s+(?:of|on|for)\b|[,;.]|$)/i, // SBI: "has a debit by NACH of Rs …"
    /\btowards\s+([A-Za-z][A-Za-z0-9 .&'-]*?)(?=\s+(?:on|via|ref|upi)\b|[,;]|\.(?:\s|$)|$)/i, // "towards SIP", "towards NACH ICCL"
    /\bfor\s+(?!rs\b|rs\.|inr\b|₹)([A-Za-z][A-Za-z0-9 .&'-]*?)(?=\s+(?:on|via|ref|upi|using)\b|[,;]|\.(?:\s|$)|$)/i, // "debited for swiggy"
    // Card/UPI names with symbols the bank patterns reject: "At ..KHT MOTORS MAHAD_ On", "at\nCAS*INNOVAT."
    /\b(?:at|to)\s+([A-Za-z0-9.*_&'\- ]+?)(?=\s+(?:on|ref|refno|via|using|dated|upi)\b|\s*\n|\.?\s*$)/i,
];

/** "VPA zomato@ybl" → "zomato", "FLIPKART1231144" → "FLIPKART", "..KHT MOTORS MAHAD_" → "KHT MOTORS MAHAD" */
const cleanMerchant = (merchant: string): string =>
    merchant
        .replace(/^VPA\s+/i, '')
        .replace(/^payment\s+(?:from|to)\s+/i, '') // "towards payment from ACME" → "ACME"
        .replace(/\s+(?:ref|refno|upi)\b.*$/i, '') // "NETFLIX Ref No 6345…" → "NETFLIX"
        .replace(/@[A-Za-z]+$/, '')
        .replace(/(?<=[A-Za-z])\d{4,}$/, '') // terminal/store id glued to the name
        .replace(/^[\s.*_-]+|[\s.,;:*_-]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim();

/**
 * Pre-debit and reminder notices: "Rs 5000 will be debited on 10-Dec towards SIP", "NACH … will be presented",
 * "premium of Rs 12,000 is due". They name an amount but no money has moved yet.
 */
export const isUpcomingDebit = (text: string): boolean => {
    const t = text.slice(0, 4000);
    if (/\bpre[- ]?debit\b|\b(?:will|would|shall|to)\s+be\s+(?:auto[- ]?)?(?:debited|deducted|presented|charged|collected|paid)\b|\b(?:is|are|falls?)\s+due\b|\bscheduled\s+(?:for|on)\b|\bupcoming\b|\breminder\b/i.test(t)) return true;
    // "due on/by/date" alone also appears in receipts ("Thank you for the payment … next due date …")
    return /\bdue\s+(?:on|by|date)\b/i.test(t) && !/\b(?:debited|spent|paid|payment of|credited|received|withdrawn)\b/i.test(t);
};

/**
 * Alerts that name an amount but move no money: a one-time password, or a declined or failed payment.
 * An alert that says "debited" or "spent" always counts, because its footer can mention OTPs or failures.
 */
export const isNotATransaction = (text: string): boolean => {
    const t = text.slice(0, 4000);
    if (/\b(?:debited|spent|withdrawn|credited)\b/i.test(t)) return false;
    return /\b(?:otp|one[- ]time\s+password)\b[^.]{0,40}?\b\d{4,8}\b|\b\d{4,8}\s+is\s+(?:the\s+|your\s+)?(?:\w+\s+)?(?:otp|one[- ]time)\b/i.test(t)
        || /\b(?:declined|unsuccessful|(?:has\s+|have\s+)?failed)\b/i.test(t);
};

/** "A/c XX1234", "Card ending 1234", "a/c no. ****1234" → "1234". ICICI masks all but 3: "Acct XX234" → "234". */
export const extractAccountLast4 = (text: string): string | undefined =>
    text.match(/\b(?:a\/c|acct|account|card)(?:\s*(?:no\.?|number|ending(?:\s+(?:in|with))?))?[\s:.-]*(?:[x*]+\d*?|\.\.+)?\s*(\d{4})\b/i)?.[1]
    ?? text.match(/\b(?:a\/c|acct|account)\s*(?:no\.?\s*)?[x*]+(\d{3})\b/i)?.[1]
    // "ac xx222" without the slash: only with a mask, so "AC repair 1500" does not match
    ?? text.match(/\bac\s*(?:no\.?\s*)?[x*]+(\d{3,4})\b/i)?.[1];

// A dash before a space or the currency is a separator ("Avl Bal-Rs.500"). A minus directly before the digits makes the value negative.
const BALANCE_AMOUNT = String.raw`\s*(?:is\b|[:=])?\s*(?:-(?=\s|rs|inr|₹))?\s*(-(?=\d))?\s*(?:(?:rs\.?|inr|₹)\s*)?(-)?\s*([0-9][0-9,]*(?:\.[0-9]+)?)`;
const BALANCE_PATTERNS = [
    // "Avl Bal: INR 12,345.67", "Available balance is Rs 1,234.50", "A/c bal Rs.500", "Clr Bal -123"
    new RegExp(String.raw`\b(?:avl|avbl|avail|available|a\/c|acct|account|clr|clear)\.?\s*bal(?:ance)?\b` + BALANCE_AMOUNT, 'i'),
    // A bare "Bal" only with a colon: "Bal:Rs.500". "balance of" in other text does not match.
    new RegExp(String.raw`\bbal(?:ance)?\s*:` + BALANCE_AMOUNT, 'i'),
];

/** Balance after the transaction, from "Avl Bal: INR 1,23,456.78". A minus directly before the digits makes it negative. */
export const extractBalance = (text: string): number | undefined => {
    for (const pattern of BALANCE_PATTERNS) {
        const match = text.match(pattern);
        if (!match) continue;
        const value = parseAmount(match[3]);
        if (!Number.isFinite(value)) continue;
        return match[1] || match[2] ? -value : value;
    }
    return undefined;
};

/**
 * Extract merchant name from email body
 */
const extractMerchant = (body: string, pattern: RegExp | undefined): string | undefined => {
    for (const regex of [pattern, ...FALLBACK_MERCHANT_PATTERNS]) {
        const merchant = regex && body.match(regex)?.[1];
        // "from ac xx222" names the account, not the payee
        if (merchant && cleanMerchant(merchant) && !/^(?:a\/?c|acct|account|card)\b/i.test(cleanMerchant(merchant))) return cleanMerchant(merchant);
    }
    return undefined;
};

/**
 * Parse a single email and extract transaction information
 * @param email - Gmail message object
 * @returns ParsedTransaction or null if not a valid transaction email
 */
export const parseTransactionEmail = (email: {
    id: string;
    subject: string;
    body: string;
    date: number;
    /** Sender address, e.g. "alerts@hdfcbank.net" */
    from?: string;
}): ParsedTransaction | null => {
    try {
        const { id, date, from } = email;
        // Bound the text: the regexes below backtrack, and a hostile email could be megabytes long.
        // Bank alerts put the amount, merchant and balance near the top.
        const subject = email.subject.slice(0, 300);
        const body = email.body.slice(0, 4000);

        if (isNotATransaction(`${subject} ${body}`)) return null;

        // Find matching pattern
        const pattern = findMatchingPattern(subject, body);
        if (!pattern) return null;

        // Extract amount (SBI-style SMS omit the currency: "debited by 450.0")
        // Card patterns look for "amount ..."; card SMS say "Spent INR 1062.1", so try the plain currency form too
        const amountMatch = body.match(pattern.bodyPatterns.amount)
            || body.match(AMOUNT_PATTERNS.INR)
            || body.match(/\b([0-9][0-9,]*(?:\.[0-9]+)?)\s*(?:rs\.?|inr|₹)(?![a-z])/i) // "10inr", "450 INR"
            || body.match(/\b(?:debited|credited)\s+(?:by|for|with)\s+([0-9,]+(?:\.[0-9]+)?)/i);
        if (!amountMatch || !amountMatch[1]) return null;

        // "credited with 500 reward points" is not money
        if (/^\s*(?:reward\s+)?points?\b/i.test(body.slice((amountMatch.index ?? 0) + amountMatch[0].length))) return null;

        const amount = parseAmount(amountMatch[1]);
        if (isNaN(amount) || amount <= 0) return null;

        // Determine transaction type
        const transactionType = determineTransactionType(subject, body);

        // Extract merchant
        const merchantName = extractMerchant(body, pattern.bodyPatterns.merchant);

        // Create description
        const description = merchantName || subject.substring(0, 50);

        // Suggest tag
        const suggestedTag = pattern.defaultTag || suggestTag(merchantName || description);

        // Determine currency
        const currency = pattern.currencySymbol || 'INR';
        const balanceAfter = extractBalance(body);

        return {
            emailId: id,
            amount,
            currency,
            description,
            suggestedTag,
            transactionType,
            timestamp: date,
            merchantName,
            accountLast4: extractAccountLast4(`${subject} ${body}`),
            bank: detectBank(`${subject} ${body}`, from),
            cardAlert: isCardAlert(`${subject} ${body}`),
            ...(balanceAfter !== undefined ? { balanceAfter } : {}),
            rawEmailSubject: subject,
            // A pre-debit notice is shown but not selected: the real debit alert comes later
            ...(isUpcomingDebit(`${subject} ${body}`) ? { upcoming: true, selected: false } : { selected: true }),
        };
    } catch (error) {
        console.error('Error parsing transaction email:', error);
        return null;
    }
};

/**
 * Parse multiple emails and return valid transactions
 * @param emails - Array of Gmail messages
 * @returns Array of parsed transactions
 */
export const parseTransactionEmails = (emails: Array<{
    id: string;
    subject: string;
    body: string;
    date: number;
    from?: string;
}>): ParsedTransaction[] => {
    const transactions: ParsedTransaction[] = [];

    for (const email of emails) {
        const transaction = parseTransactionEmail(email);
        if (transaction) {
            transactions.push(transaction);
        }
    }

    return transactions;
};

/**
 * Filter out duplicate transactions based on amount, date, and description
 * @param transactions - Array of parsed transactions
 * @returns Deduplicated array
 */
export const deduplicateTransactions = (transactions: ParsedTransaction[]): ParsedTransaction[] => {
    const seen = new Set<string>();
    const unique: ParsedTransaction[] = [];

    for (const transaction of transactions) {
        // Create a unique key based on amount, date (day), and description
        const date = new Date(transaction.timestamp);
        const dateKey = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
        const key = `${transaction.amount}-${dateKey}-${transaction.description.substring(0, 20)}`;

        if (!seen.has(key)) {
            seen.add(key);
            unique.push(transaction);
        }
    }

    return unique;
};
