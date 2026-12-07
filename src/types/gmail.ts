/**
 * TypeScript type definitions for Gmail auto-tracking feature
 */

export interface GmailSyncSettings {
    enabled: boolean;
    autoSyncFrequency: 'manual' | 'daily' | 'weekly';
    lastSyncTimestamp: number | null;
    syncDateRange: number; // days to look back
    transactionTypeFilter: 'debit' | 'credit' | 'both';
    ignoredEmailIds: string[]; // emails to skip
}

import type { TransactionType } from './index';

export interface ParsedTransaction {
    emailId: string;
    amount: number;
    currency: string;
    description: string;
    suggestedTag: string;
    transactionType: TransactionType;
    timestamp: number;
    merchantName?: string;
    rawEmailSubject: string;
    selected?: boolean; // for UI selection
    source?: 'gmail' | 'sms' | 'statement';
    /** Last 4 digits of the account/card named in the alert */
    accountLast4?: string;
    /** Bank or card issuer named in the alert */
    bank?: string;
    /** The alert is about a credit card */
    cardAlert?: boolean;
    /** Account balance after this transaction ("Avl Bal"), as of `timestamp` */
    balanceAfter?: number;
    accountId?: string;
    toAccountId?: string;
    /** Description of an existing expense that looks like the same transaction */
    duplicateOf?: string;
    /** A notice of a future debit (pre-debit, mandate, due date), not a payment. The real debit alert comes later. */
    upcoming?: boolean;
}

export interface GmailAuthState {
    isAuthenticated: boolean;
    accessToken: string | null;
    email: string | null;
}

export interface TransactionPattern {
    name: string;
    subjectPatterns: RegExp[];
    bodyPatterns: {
        amount: RegExp;
        transactionType: RegExp;
        merchant?: RegExp;
        date?: RegExp;
    };
    currencySymbol?: string;
    defaultTag?: string;
}
