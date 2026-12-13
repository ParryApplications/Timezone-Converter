/**
 * Timezone Converter - pure helper functions (no DOM, no Day.js).
 * Kept separate from app.js so they can be unit-tested with plain Node:
 *   node tests/tz-utils.test.js
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.TZUtils = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const pad = (n) => String(n).padStart(2, '0');

    // ------------------------------------------------------------------
    // Time format (12h / 24h)
    // ------------------------------------------------------------------

    /** Returns '12' or '24' based on the user's locale. */
    function detectDefaultTimeFormat() {
        try {
            const opts = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions();
            if (typeof opts.hour12 === 'boolean') return opts.hour12 ? '12' : '24';
            if (opts.hourCycle) return (opts.hourCycle === 'h11' || opts.hourCycle === 'h12') ? '12' : '24';
        } catch (e) { /* fall through */ }
        return '24';
    }

    /** hour24 (0-23) + minute -> "3:05 PM" or "15:05". */
    function formatClock(hour24, minute, format) {
        if (format === '12') {
            const period = hour24 >= 12 ? 'PM' : 'AM';
            const h12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
            return `${h12}:${pad(minute)} ${period}`;
        }
        return `${pad(hour24)}:${pad(minute)}`;
    }

    /** Same as formatClock but with seconds (used by live clocks). */
    function formatClockWithSeconds(hour24, minute, second, format) {
        if (format === '12') {
            const period = hour24 >= 12 ? 'PM' : 'AM';
            const h12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
            return `${h12}:${pad(minute)}:${pad(second)} ${period}`;
        }
        return `${pad(hour24)}:${pad(minute)}:${pad(second)}`;
    }

    /**
     * Parses free-typed time such as "3:30 pm", "15:30", "1530", "9", "7p", "12am".
     * Returns { hour, minute } (24h) or null when it cannot be understood.
     *  - An explicit am/pm is always honoured.
     *  - Without am/pm, hours 13-23 and 0 are unambiguous 24h values.
     *  - Without am/pm and hour 1-12 in 12h mode, `fallbackPeriod` ('AM'|'PM') decides.
     *  - Without am/pm and hour 0-23 in 24h mode, the value is taken as-is.
     */
    function parseTimeInput(text, format, fallbackPeriod) {
        if (typeof text !== 'string') return null;
        const m = text.trim().toLowerCase()
            .match(/^(\d{1,2})(?::?(\d{2}))?\s*(?:([ap])\.?\s*m?\.?)?$/);
        if (!m) return null;

        const h = parseInt(m[1], 10);
        const minute = m[2] === undefined ? 0 : parseInt(m[2], 10);
        const meridiem = m[3];
        if (minute > 59) return null;

        if (meridiem) {
            if (h < 1 || h > 12) return null;
            return { hour: (h % 12) + (meridiem === 'p' ? 12 : 0), minute };
        }
        if (h > 23) return null;
        if (format === '12' && h >= 1 && h <= 12) {
            const pm = fallbackPeriod === 'PM';
            return { hour: (h % 12) + (pm ? 12 : 0), minute };
        }
        return { hour: h, minute };
    }

    // ------------------------------------------------------------------
    // Zone abbreviations (PST/PDT, EST/EDT, BST/GMT, JST ...)
    // ------------------------------------------------------------------

    // Zones with no daylight saving and no abbreviation in Intl's English data.
    const FIXED_ABBREVIATIONS = {
        'Asia/Tokyo': 'JST',
        'Asia/Seoul': 'KST',
        'Asia/Kolkata': 'IST',
        'Asia/Calcutta': 'IST',
        'Asia/Singapore': 'SGT',
        'Asia/Hong_Kong': 'HKT',
        'Asia/Karachi': 'PKT',
        'Asia/Dubai': 'GST',
        'Asia/Bangkok': 'ICT',
        'Asia/Jakarta': 'WIB',
        'Africa/Johannesburg': 'SAST',
        'Africa/Lagos': 'WAT',
        'Africa/Nairobi': 'EAT',
        'Europe/Moscow': 'MSK',
        'Europe/Istanbul': 'TRT'
    };

    const abbrCache = new Map();

    function intlZoneName(timeZone, date, locale, style) {
        const parts = new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: style }).formatToParts(date);
        const part = parts.find((p) => p.type === 'timeZoneName');
        return part ? part.value : '';
    }

    /** "UTC+05:30" style label from an offset in minutes. */
    function formatOffset(offsetMinutes) {
        const sign = offsetMinutes < 0 ? '-' : '+';
        const abs = Math.abs(offsetMinutes);
        return `UTC${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
    }

    /**
     * Short abbreviation that is correct for the given instant, e.g.
     * America/Los_Angeles -> "PST" in January, "PDT" in July.
     * Falls back to "UTC+05:30" when no real abbreviation exists.
     */
    function getAbbreviation(timeZone, date, offsetMinutes) {
        if (timeZone === 'UTC' || timeZone === 'Etc/UTC') return 'UTC';
        if (FIXED_ABBREVIATIONS[timeZone]) return FIXED_ABBREVIATIONS[timeZone];

        const key = `${timeZone}|${Math.floor(date.getTime() / 900000)}`;
        if (abbrCache.has(key)) return abbrCache.get(key);

        let result = '';
        for (const locale of ['en-US', 'en-GB', 'en-AU', 'en-NZ']) {
            try {
                const name = intlZoneName(timeZone, date, locale, 'short');
                if (/^[A-Z]{2,5}$/.test(name)) { result = name; break; }
            } catch (e) { /* try next locale */ }
        }
        if (!result) {
            result = typeof offsetMinutes === 'number' ? formatOffset(offsetMinutes) : '';
        }
        if (abbrCache.size > 500) abbrCache.clear();
        abbrCache.set(key, result);
        return result;
    }

    /** "Pacific Daylight Time" for the given instant (empty string if unavailable). */
    function getLongZoneName(timeZone, date) {
        try {
            const name = intlZoneName(timeZone, date, 'en-US', 'long');
            return /^GMT[+-]/.test(name) ? '' : name;
        } catch (e) {
            return '';
        }
    }

    /** "Los_Angeles" from "America/Los_Angeles" -> "Los Angeles". */
    function cityFromZone(timeZone) {
        if (timeZone === 'UTC') return 'UTC';
        const last = String(timeZone).split('/').pop() || '';
        return last.replace(/_/g, ' ');
    }

    // ------------------------------------------------------------------
    // Calendar-date helpers (ISO "YYYY-MM-DD", no timezone involved)
    // ------------------------------------------------------------------

    function parseISODate(iso) {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
        if (!m) return null;
        const y = +m[1], mo = +m[2], d = +m[3];
        const dt = new Date(Date.UTC(y, mo - 1, d));
        if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
        return { y, m: mo, d };
    }

    function toISODate(y, m, d) {
        return `${String(y).padStart(4, '0')}-${pad(m)}-${pad(d)}`;
    }

    function addDaysISO(iso, days) {
        const p = parseISODate(iso);
        if (!p) return null;
        const dt = new Date(Date.UTC(p.y, p.m - 1, p.d + days));
        return toISODate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
    }

    function addMonthsISO(iso, months) {
        const p = parseISODate(iso);
        if (!p) return null;
        const target = new Date(Date.UTC(p.y, p.m - 1 + months, 1));
        const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
        return toISODate(target.getUTCFullYear(), target.getUTCMonth() + 1, Math.min(p.d, lastDay));
    }

    /** Whole calendar days from isoA to isoB (positive when B is later). */
    function calendarDayDiff(isoA, isoB) {
        const a = parseISODate(isoA), b = parseISODate(isoB);
        if (!a || !b) return 0;
        return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86400000);
    }

    /** 42 cells (6 weeks) for a month grid. firstDay: 0 = Sunday ... 6 = Saturday. */
    function buildMonthGrid(year, month1, firstDay) {
        const first = new Date(Date.UTC(year, month1 - 1, 1));
        const lead = (first.getUTCDay() - firstDay + 7) % 7;
        const cells = [];
        for (let i = 0; i < 42; i++) {
            const dt = new Date(Date.UTC(year, month1 - 1, 1 - lead + i));
            cells.push({
                iso: toISODate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()),
                day: dt.getUTCDate(),
                inMonth: dt.getUTCMonth() === month1 - 1
            });
        }
        return cells;
    }

    /** "Tue, Oct 14, 2025" for an ISO date. */
    function formatDateShort(iso) {
        const p = parseISODate(iso);
        if (!p) return '';
        return new Intl.DateTimeFormat('en-US', {
            timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric'
        }).format(new Date(Date.UTC(p.y, p.m - 1, p.d)));
    }

    /** "Tuesday, October 14, 2025" for an ISO date (used in aria-labels). */
    function formatDateLong(iso) {
        const p = parseISODate(iso);
        if (!p) return '';
        return new Intl.DateTimeFormat('en-US', {
            timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'
        }).format(new Date(Date.UTC(p.y, p.m - 1, p.d)));
    }

    /** First day of week (0=Sun..6=Sat) for the user's locale; Sunday if unknown. */
    function detectFirstDayOfWeek() {
        try {
            const loc = new Intl.Locale(navigator.language);
            const info = typeof loc.getWeekInfo === 'function' ? loc.getWeekInfo() : loc.weekInfo;
            if (info && typeof info.firstDay === 'number') return info.firstDay % 7; // 7 (Sun) -> 0
        } catch (e) { /* ignore */ }
        return 0;
    }

    // ------------------------------------------------------------------
    // Human-readable text
    // ------------------------------------------------------------------

    /** "7 hours behind source", "5h 30m ahead of source", "Same UTC offset". */
    function describeOffsetDifference(sourceOffsetMin, destOffsetMin) {
        const delta = destOffsetMin - sourceOffsetMin;
        if (delta === 0) return 'Same UTC offset (no time difference)';
        const abs = Math.abs(delta);
        const h = Math.floor(abs / 60), m = abs % 60;
        let amount;
        if (m === 0) amount = `${h} hour${h !== 1 ? 's' : ''}`;
        else if (h === 0) amount = `${m} minutes`;
        else amount = `${h}h ${m}m`;
        return `${amount} ${delta > 0 ? 'ahead of' : 'behind'} source`;
    }

    /** Day-relationship label shown in the result card. */
    function describeDayDifference(dayDiff, sourceIso) {
        const src = formatDateShortNoYear(sourceIso);
        if (dayDiff === 0) return 'Same day as source';
        if (dayDiff === 1) return `Next day (source date is ${src})`;
        if (dayDiff === -1) return `Previous day (source date is ${src})`;
        if (dayDiff > 1) return `${dayDiff} days ahead (source date is ${src})`;
        return `${Math.abs(dayDiff)} days behind (source date is ${src})`;
    }

    function formatDateShortNoYear(iso) {
        const p = parseISODate(iso);
        if (!p) return '';
        return new Intl.DateTimeFormat('en-US', {
            timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric'
        }).format(new Date(Date.UTC(p.y, p.m - 1, p.d)));
    }

    return {
        pad,
        detectDefaultTimeFormat,
        formatClock,
        formatClockWithSeconds,
        parseTimeInput,
        formatOffset,
        getAbbreviation,
        getLongZoneName,
        cityFromZone,
        parseISODate,
        toISODate,
        addDaysISO,
        addMonthsISO,
        calendarDayDiff,
        buildMonthGrid,
        formatDateShort,
        formatDateLong,
        detectFirstDayOfWeek,
        describeOffsetDifference,
        describeDayDifference
    };
}));
