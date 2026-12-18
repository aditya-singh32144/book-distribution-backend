import {
  normalizeSheetPhone,
  parseDistributionLogRows,
  parseSheetDateHeader,
} from '../src/sheets/sheet-parser';

describe('Google Sheet Distribution Log parser', () => {
  it('normalizes Indian mobile numbers', () => {
    expect(normalizeSheetPhone('9120975880')).toBe('+919120975880');
    expect(normalizeSheetPhone('+91 95555 62542')).toBe('+919555562542');
    expect(normalizeSheetPhone('09876543210')).toBe('+919876543210');
    expect(normalizeSheetPhone('12345')).toBeNull();
  });

  it('parses dd-MMM-yy date headers into YYYY-MM-DD', () => {
    expect(parseSheetDateHeader('20-Oct-26')).toBe('2026-10-20');
    expect(parseSheetDateHeader('01-Nov-26')).toBe('2026-11-01');
    expect(parseSheetDateHeader('31-Jan-27')).toBe('2027-01-31');
    expect(parseSheetDateHeader('Total Distributed')).toBeNull();
  });

  it('parses devotee rows, targets, classes, and non-zero daily counts', () => {
    const rows = [
      ['Campaign Dashboard'],
      [
        'Name',
        'Phone Number',
        'Facilitator',
        'Class',
        'Distribution Target',
        'Completion %',
        '20-Oct-26',
        '21-Oct-26',
        'Total Distributed',
      ],
      [
        'Sample Devotee',
        '9876543210',
        'Sample Facilitator',
        'BSS',
        '1,001',
        '10.0%',
        '0',
        '5',
        '5',
      ],
    ];

    const parsed = parseDistributionLogRows(rows);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toEqual({
      phoneNumber: '+919876543210',
      name: 'Sample Devotee',
      facilitator: 'Sample Facilitator',
      teamClass: 'BSS',
      dailyTarget: 1001,
      totalDistributed: 5,
      dailyCounts: { '2026-10-21': 5 },
    });
  });
});
