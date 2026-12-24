import { describe, expect, it } from 'vitest';
import { extractAccountLast4, parseTransactionEmail, extractBalance, isUpcomingDebit } from '../src/services/gmail/emailParser.ts';

describe('account and balance', () => {
  it('reads the last 4 digits', () => {
    expect(extractAccountLast4('Rs.450 debited from A/c XX1234 on 01-11-26')).toBe('1234');
    expect(extractAccountLast4('Spent INR 1062.1 on your card ending 5678 at CITY MOTORS')).toBe('5678');
    expect(extractAccountLast4('Your a/c no. ****9012 is credited')).toBe('9012');
    expect(extractAccountLast4('AC repair 1500 paid')).toBeUndefined();
  });

  it('reads the balance', () => {
    expect(extractBalance('Avl Bal: INR 12,345.67')).toBe(12345.67);
    expect(extractBalance('Avl bal Rs.5,000')).toBe(5000);
    expect(extractBalance('Available balance is Rs 1,234.50.')).toBe(1234.5);
    expect(extractBalance('A/c bal: Rs 1,23,456.78')).toBe(123456.78); // Indian grouping
    expect(extractBalance('Bal:Rs.500')).toBe(500);
    expect(extractBalance('Avl Bal: -123')).toBe(-123);
    expect(extractBalance('Avl. Bal INR -1,234.00')).toBe(-1234);
    expect(extractBalance('Avbl Bal: Rs.-50')).toBe(-50);
    expect(extractBalance('Avl Bal-Rs.1,234.56')).toBe(1234.56); // dash before the currency: separator
    expect(extractBalance('Avl Bal - Rs.1,234.56')).toBe(1234.56);
    expect(extractBalance('Avl Bal:-INR 50')).toBe(50);
    expect(extractBalance('Clr Bal -123')).toBe(-123);
    expect(extractBalance('Avl Lmt: INR 50,000')).toBeUndefined(); // card limit
    expect(extractBalance('Maintain a minimum balance of Rs 10000')).toBeUndefined();
    expect(extractBalance('Rs 500 paid at Balaji Stores')).toBeUndefined();
    const balanceSms = parseTransactionEmail({ id: 'b', subject: 'Alert', body: 'Rs.450 debited from A/c XX1234 to SWIGGY on 01-12-26. Avl Bal: INR 9,550.00', date: 0 });
    expect([balanceSms?.amount, balanceSms?.balanceAfter]).toStrictEqual([450, 9550]);
  });
});

describe('transaction alerts', () => {
  const smsParse = (text: string) => parseTransactionEmail({ id: 's', subject: text, body: text, date: 0 });

  it('tells a refund from a debit with a refund policy', () => {
    expect(parseTransactionEmail({ id: '1', subject: 'Refund', body: 'Rs.299 refund credited to your A/c XX1234 by Amazon', date: 0 })?.transactionType ?? 'unparsed').toBe('refund');
    expect(parseTransactionEmail({ id: '2', subject: 'Alert', body: 'Rs.450 debited from A/c XX1234 to SWIGGY. Refund policy applies.', date: 0 })?.transactionType).not.toBe('refund');
  });

  it('reads real bank SMS formats', () => {
    expect(smsParse('Update! INR 85,000.00 deposited in HDFC Bank A/c XX1234 on 01-DEC-26 for NEFT Cr-ACME CORP SALARY.')?.transactionType).toBe('credit');
    expect(smsParse('ICICI Bank Acct XX234 debited for Rs 1,200.00 on 07-Dec-26; UBER INDIA credited. UPI:634512345678.')?.accountLast4).toBe('234');
    expect(smsParse('Your A/c XX1234 credited with 500 reward points. Redeem now!')).toBeNull();
    expect(smsParse('Dear SBI UPI User, ur A/cX1234 debited by Rs.99.00 on 07Dec26 transfer to NETFLIX Ref No 634512345678. -SBI')?.description).toBe('NETFLIX');
    expect(smsParse('Sent Rs.250.00 From HDFC Bank A/C *1234 To ZOMATO On 07/12/26 Ref 634512345678')?.amount).toBe(250);
  });

  it('flags pre-debit notices and does not select them', () => {
    expect(isUpcomingDebit('Pre-debit Notification: Rs.5000.00 will be debited from your A/c XX1234 on 10-12-26 towards SIP')).toBe(true);
    expect(isUpcomingDebit('Indian Clearing Corporation: Rs 10,000 shall be debited from A/c XX1234 on 07-12-26 for mandate UMRN')).toBe(true);
    expect(isUpcomingDebit('Your premium of Rs.24,000 for policy 123456 is due on 15/12/2026.')).toBe(true);
    expect(isUpcomingDebit('Rs.5000.00 debited from A/c XX1234 on 10-12-26 towards NACH INDIAN CLEARING CORP. Avl Bal Rs.40,000.00')).toBe(false);
    expect(isUpcomingDebit('Thank you for the payment of Rs 24,000 towards policy 123456. Next premium due date 15/12/2027.')).toBe(false);
    const preDebit = smsParse('Pre-debit Notification: Rs.5000.00 will be debited from your A/c XX1234 on 10-12-26 towards SIP');
    expect(preDebit?.upcoming && preDebit.selected === false).toBe(true);
  });

  it('reads the payee after "towards"', () => {
    const acNotice = smsParse('Pre-debit: Rs.500 will be debited from ac xx222 on 10-12-2026 towards sip');
    expect([acNotice?.description, acNotice?.accountLast4, acNotice?.upcoming]).toStrictEqual(['sip', '222', true]);
  });

  it('reads SBI NACH alerts', () => {
    const sbiNach = smsParse('Dear Customer, Your A/C XXXXX995560 has a debit by NACH of Rs 10,000.00 on 07/12/26. Avl Bal Rs 1,50,000.50. Download YONO - SBI');
    expect([sbiNach?.amount, sbiNach?.description, sbiNach?.accountLast4, sbiNach?.balanceAfter, sbiNach?.transactionType]).toStrictEqual([10000, 'NACH', '5560', 150000.5, 'debit']);
    expect(smsParse('Dear Customer, Your A/C XXXXX995560 has a credit by NEFT of Rs 5,000.00 on 07/12/26. Avl Bal Rs 1,55,000.50 -SBI')?.transactionType).toBe('credit');
  });

  it('stays fast on a long hostile email', () => {
    // ReDoS: the parser reads only the start of a long hostile email, so this returns quickly
    const hostileBody = 'Rs.450 debited from A/c XX1234 at ' + 'a '.repeat(200_000) + 'x';
    expect(parseTransactionEmail({ id: 'h', subject: 'debited '.repeat(100_000), body: hostileBody, date: 0 })?.amount).toBe(450);
  });

  it('counts money received by a UPI payment as income', () => {
    for (const text of [
      'Rs.500.00 credited to A/c XX1234 on 05-12-26 by UPI payment from RAVI. Ref 634512345678',
      'You have received a payment of Rs.500.00 from RAVI in your a/c XX1234',
      'Rs.500.00 cashback credited to your wallet for prepaid recharge', // "prepaid" is not "paid"
    ]) expect(smsParse(text)).toMatchObject({ amount: 500, transactionType: 'credit' });
  });

  it('counts money sent as spending, also when the payee is credited', () => {
    for (const text of [
      'Rs.500 debited from A/c XX1234 on 05-12-26; RAVI credited',
      'NEFT of Rs.500 to RAVI credited to beneficiary account on 05-12-26',
      'Payment of Rs.500 for Airtel received. Thank you',
    ]) expect(smsParse(text)).toMatchObject({ amount: 500, transactionType: 'debit' });
  });

  it('skips one-time passwords and declined payments', () => {
    expect(smsParse('OTP is 123456 for transaction of Rs.500 at AMAZON on card XX1234. Do not share.')).toBeNull();
    expect(smsParse('123456 is your OTP for payment of Rs.500 at AMAZON')).toBeNull();
    expect(smsParse('Transaction declined: Rs.500 at AMAZON on card XX1234')).toBeNull();
    expect(smsParse('Your payment of Rs.500 to AMAZON has failed')).toBeNull();
    // The footer of a real debit can mention an OTP
    expect(smsParse('Rs.500 debited from A/c XX1234 to AMAZON. Never share your OTP or PIN 1234.')?.amount).toBe(500);
  });
});
