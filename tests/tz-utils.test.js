/**
 * Unit tests for js/tz-utils.js. No dependencies:  node tests/tz-utils.test.js
 */
const assert = require('node:assert/strict');
const U = require('../js/tz-utils.js');

let passed = 0;
function test(name, fn) {
    try { fn(); passed++; console.log(`  ok   ${name}`); }
    catch (e) { console.error(`  FAIL ${name}\n       ${e.message}`); process.exitCode = 1; }
}

// ---- 12h / 24h formatting ---------------------------------------------
test('formatClock 24h pads', () => assert.equal(U.formatClock(5, 7, '24'), '05:07'));
test('formatClock 12h midnight', () => assert.equal(U.formatClock(0, 0, '12'), '12:00 AM'));
test('formatClock 12h noon', () => assert.equal(U.formatClock(12, 0, '12'), '12:00 PM'));
test('formatClock 12h afternoon', () => assert.equal(U.formatClock(15, 30, '12'), '3:30 PM'));
test('formatClock 12h 23:59', () => assert.equal(U.formatClock(23, 59, '12'), '11:59 PM'));
test('formatClockWithSeconds', () => {
    assert.equal(U.formatClockWithSeconds(0, 5, 9, '12'), '12:05:09 AM');
    assert.equal(U.formatClockWithSeconds(13, 5, 9, '24'), '13:05:09');
});

// ---- typed time parsing ------------------------------------------------
const p = (t, f = '24', per = 'AM') => U.parseTimeInput(t, f, per);
test('parse "15:30"', () => assert.deepEqual(p('15:30'), { hour: 15, minute: 30 }));
test('parse "1530"', () => assert.deepEqual(p('1530'), { hour: 15, minute: 30 }));
test('parse "930"', () => assert.deepEqual(p('930'), { hour: 9, minute: 30 }));
test('parse "9"', () => assert.deepEqual(p('9'), { hour: 9, minute: 0 }));
test('parse "3:30 pm"', () => assert.deepEqual(p('3:30 pm'), { hour: 15, minute: 30 }));
test('parse "3:30PM" in 24h mode (meridiem honoured)', () => assert.deepEqual(p('3:30PM'), { hour: 15, minute: 30 }));
test('parse "12am" = midnight', () => assert.deepEqual(p('12am'), { hour: 0, minute: 0 }));
test('parse "12 pm" = noon', () => assert.deepEqual(p('12 pm'), { hour: 12, minute: 0 }));
test('parse "7 p.m."', () => assert.deepEqual(p('7 p.m.'), { hour: 19, minute: 0 }));
test('parse "7p"', () => assert.deepEqual(p('7p'), { hour: 19, minute: 0 }));
test('12h mode, "3:30" keeps current period (PM)', () => assert.deepEqual(p('3:30', '12', 'PM'), { hour: 15, minute: 30 }));
test('12h mode, "3:30" keeps current period (AM)', () => assert.deepEqual(p('3:30', '12', 'AM'), { hour: 3, minute: 30 }));
test('12h mode, "12:15" in AM = 00:15', () => assert.deepEqual(p('12:15', '12', 'AM'), { hour: 0, minute: 15 }));
test('12h mode, "12:15" in PM = 12:15', () => assert.deepEqual(p('12:15', '12', 'PM'), { hour: 12, minute: 15 }));
test('12h mode, "18:00" is unambiguous 24h', () => assert.deepEqual(p('18:00', '12', 'AM'), { hour: 18, minute: 0 }));
test('12h mode, "0:30" is unambiguous', () => assert.deepEqual(p('0:30', '12', 'PM'), { hour: 0, minute: 30 }));
test('reject "24:00"', () => assert.equal(p('24:00'), null));
test('reject "13pm"', () => assert.equal(p('13pm'), null));
test('reject "0am"', () => assert.equal(p('0am'), null));
test('reject "10:60"', () => assert.equal(p('10:60'), null));
test('reject junk', () => { assert.equal(p('abc'), null); assert.equal(p(''), null); assert.equal(p('1:2:3'), null); assert.equal(p(null), null); });

// ---- abbreviations follow DST -----------------------------------------
const winter = new Date('2025-01-15T12:00:00Z');
const summer = new Date('2025-07-15T12:00:00Z');
const abbr = (tz, d) => U.getAbbreviation(tz, d, 0);
test('Los Angeles PST/PDT', () => { assert.equal(abbr('America/Los_Angeles', winter), 'PST'); assert.equal(abbr('America/Los_Angeles', summer), 'PDT'); });
test('New York EST/EDT', () => { assert.equal(abbr('America/New_York', winter), 'EST'); assert.equal(abbr('America/New_York', summer), 'EDT'); });
test('London GMT/BST', () => { assert.equal(abbr('Europe/London', winter), 'GMT'); assert.equal(abbr('Europe/London', summer), 'BST'); });
test('Paris CET/CEST', () => { assert.equal(abbr('Europe/Paris', winter), 'CET'); assert.equal(abbr('Europe/Paris', summer), 'CEST'); });
test('Sydney AEDT in January, AEST in July', () => { assert.equal(abbr('Australia/Sydney', winter), 'AEDT'); assert.equal(abbr('Australia/Sydney', summer), 'AEST'); });
test('fixed zones', () => { assert.equal(abbr('Asia/Tokyo', summer), 'JST'); assert.equal(abbr('Asia/Kolkata', winter), 'IST'); assert.equal(abbr('UTC', winter), 'UTC'); });
test('unknown abbreviation falls back to offset', () => assert.equal(U.getAbbreviation('Asia/Dhaka', winter, 360), 'UTC+06:00'));
test('formatOffset', () => {
    assert.equal(U.formatOffset(330), 'UTC+05:30');
    assert.equal(U.formatOffset(-420), 'UTC-07:00');
    assert.equal(U.formatOffset(345), 'UTC+05:45');
    assert.equal(U.formatOffset(0), 'UTC+00:00');
});
test('long zone name', () => assert.equal(U.getLongZoneName('America/Los_Angeles', summer), 'Pacific Daylight Time'));
test('cityFromZone', () => { assert.equal(U.cityFromZone('America/Los_Angeles'), 'Los Angeles'); assert.equal(U.cityFromZone('UTC'), 'UTC'); });

// ---- calendar helpers --------------------------------------------------
test('parseISODate validates', () => {
    assert.deepEqual(U.parseISODate('2024-02-29'), { y: 2024, m: 2, d: 29 });
    assert.equal(U.parseISODate('2025-02-29'), null);
    assert.equal(U.parseISODate('2025-13-01'), null);
    assert.equal(U.parseISODate(''), null);
});
test('addDaysISO crosses month/year', () => {
    assert.equal(U.addDaysISO('2025-12-31', 1), '2026-01-01');
    assert.equal(U.addDaysISO('2025-03-01', -1), '2025-02-28');
});
test('addMonthsISO clamps day', () => {
    assert.equal(U.addMonthsISO('2025-01-31', 1), '2025-02-28');
    assert.equal(U.addMonthsISO('2024-01-31', 1), '2024-02-29');
    assert.equal(U.addMonthsISO('2025-11-15', 3), '2026-02-15');
    assert.equal(U.addMonthsISO('2025-01-15', -2), '2024-11-15');
});
test('calendarDayDiff', () => {
    assert.equal(U.calendarDayDiff('2025-03-09', '2025-03-10'), 1);
    assert.equal(U.calendarDayDiff('2025-03-10', '2025-03-09'), -1);
    assert.equal(U.calendarDayDiff('2025-03-09', '2025-03-09'), 0);
    assert.equal(U.calendarDayDiff('2024-12-30', '2025-01-02'), 3);
});
test('month grid: 42 cells, correct start (Sunday-first, Oct 2025 starts Wednesday)', () => {
    const g = U.buildMonthGrid(2025, 10, 0);
    assert.equal(g.length, 42);
    assert.equal(g[0].iso, '2025-09-28');
    assert.equal(g[3].iso, '2025-10-01');
    assert.equal(g.filter(c => c.inMonth).length, 31);
});
test('month grid: Monday-first', () => {
    const g = U.buildMonthGrid(2025, 10, 1);
    assert.equal(g[0].iso, '2025-09-29');
});
test('month grid: month starting on first weekday has no leading days', () => {
    const g = U.buildMonthGrid(2025, 6, 0); // June 1, 2025 is a Sunday
    assert.equal(g[0].iso, '2025-06-01');
});
test('date formatting', () => {
    assert.equal(U.formatDateShort('2025-10-14'), 'Tue, Oct 14, 2025');
    assert.equal(U.formatDateLong('2025-10-14'), 'Tuesday, October 14, 2025');
});

// ---- wording -----------------------------------------------------------
test('offset difference wording', () => {
    assert.equal(U.describeOffsetDifference(330, -420), '12h 30m behind source');
    assert.equal(U.describeOffsetDifference(-420, 330), '12h 30m ahead of source');
    assert.equal(U.describeOffsetDifference(0, 60), '1 hour ahead of source');
    assert.equal(U.describeOffsetDifference(0, -420), '7 hours behind source');
    assert.equal(U.describeOffsetDifference(330, 330), 'Same UTC offset (no time difference)');
    assert.equal(U.describeOffsetDifference(0, 45), '45 minutes ahead of source');
});
test('day difference wording', () => {
    assert.equal(U.describeDayDifference(0, '2025-10-14'), 'Same day as source');
    assert.equal(U.describeDayDifference(1, '2025-10-14'), 'Next day (source date is Tue, Oct 14)');
    assert.equal(U.describeDayDifference(-1, '2025-10-14'), 'Previous day (source date is Tue, Oct 14)');
    assert.equal(U.describeDayDifference(2, '2025-10-14'), '2 days ahead (source date is Tue, Oct 14)');
    assert.equal(U.describeDayDifference(-3, '2025-10-14'), '3 days behind (source date is Tue, Oct 14)');
});
test('default time format is 12 or 24', () => assert.ok(['12', '24'].includes(U.detectDefaultTimeFormat())));

console.log(`\n${passed} tests passed${process.exitCode ? ' (with failures)' : ''}`);
