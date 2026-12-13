/**
 * Date & time picker used for the "From" card.
 *
 * The two hidden inputs (#sourceDate = YYYY-MM-DD, #sourceTime = HH:mm, 24h)
 * stay the single source of truth, so the converter logic never needs to know
 * about 12h/24h display. This component only renders them and writes them back,
 * dispatching a bubbling "change" event on the hidden input whenever the user
 * picks something.
 */
(function () {
    'use strict';

    const U = window.TZUtils;

    class DateTimePicker {
        /**
         * @param {Object} o
         * @param {HTMLInputElement} o.dateInput   hidden input, YYYY-MM-DD
         * @param {HTMLInputElement} o.timeInput   hidden input, HH:mm (24h)
         * @param {Function} o.getFormat           () => '12' | '24'
         * @param {Function} o.getTodayISO         () => 'YYYY-MM-DD' (today in the source timezone)
         * @param {Function} o.getNow              () => { hour, minute } (now in the source timezone)
         */
        constructor(o) {
            this.dateInput = o.dateInput;
            this.timeInput = o.timeInput;
            this.getFormat = o.getFormat;
            this.getTodayISO = o.getTodayISO;
            this.getNow = o.getNow;
            this.firstDay = U.detectFirstDayOfWeek();

            this.dateField = document.getElementById('datePicker');
            this.dateTrigger = document.getElementById('dateTrigger');
            this.dateDisplay = document.getElementById('dateDisplay');
            this.calendarPopover = document.getElementById('calendarPopover');

            this.timeField = document.getElementById('timePicker');
            this.timeText = document.getElementById('timeText');
            this.timeToggle = document.getElementById('timeToggle');
            this.timePopover = document.getElementById('timePopover');

            this.viewISO = null;      // any date inside the month being shown
            this.focusISO = null;     // keyboard-focused day in the calendar
            this.timeBuiltFor = null; // format the time columns were built for
            this.editingTime = false; // true only while the user has typed text that is not committed yet

            this._bind();
            this.sync();
        }

        // ---------------------------------------------------------------
        // Public API
        // ---------------------------------------------------------------

        /** Re-render the visible fields from the hidden inputs (and format). */
        sync() {
            const iso = this.dateInput.value;
            this.dateDisplay.textContent = U.parseISODate(iso) ? U.formatDateShort(iso) : 'Select a date';
            this.dateDisplay.classList.toggle('is-placeholder', !U.parseISODate(iso));

            const t = this._getTime();
            // Never overwrite text the user is in the middle of typing.
            if (!this.editingTime) {
                this.timeText.value = t ? U.formatClock(t.hour, t.minute, this.getFormat()) : '';
                this.timeText.removeAttribute('aria-invalid');
            }
            this.timeText.placeholder = this.getFormat() === '12' ? 'e.g. 3:30 PM' : 'e.g. 15:30';

            if (this._isOpen(this.calendarPopover)) this._renderCalendar();
            if (this._isOpen(this.timePopover)) {
                if (this.timeBuiltFor !== this.getFormat()) this._buildTime();
                this._updateTimeSelection(false);
            }
        }

        closeAll() {
            this._closeCalendar();
            this._closeTime();
        }

        // ---------------------------------------------------------------
        // Wiring
        // ---------------------------------------------------------------

        _bind() {
            this.dateTrigger.addEventListener('click', () => {
                this._isOpen(this.calendarPopover) ? this._closeCalendar() : this._openCalendar();
            });
            this.timeToggle.addEventListener('click', () => {
                this._isOpen(this.timePopover) ? this._closeTime() : this._openTime();
            });

            // Typed time
            this.timeText.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    this._commitTyped();
                } else if (e.key === 'ArrowDown' && !this._isOpen(this.timePopover)) {
                    e.preventDefault();
                    this._openTime();
                }
            });
            this.timeText.addEventListener('blur', () => {
                // Nothing typed since the last commit: leave the value (and any open popover) alone.
                if (!this.editingTime) return;
                if (!this._commitTyped()) {
                    // Invalid or empty text: restore the last good value instead of leaving junk.
                    this.editingTime = false;
                    this.timeText.removeAttribute('aria-invalid');
                    this.sync();
                }
            });
            this.timeText.addEventListener('input', () => {
                this.editingTime = true;
                this.timeText.removeAttribute('aria-invalid');
            });

            // Close on outside click / Escape
            document.addEventListener('click', (e) => {
                // composedPath() is captured at dispatch time, so it still works when the
                // clicked button was removed from the DOM by a re-render in its own handler.
                const path = e.composedPath();
                if (!path.includes(this.dateField)) this._closeCalendar();
                if (!path.includes(this.timeField)) this._closeTime();
            });
            document.addEventListener('keydown', (e) => {
                if (e.key !== 'Escape') return;
                if (this._isOpen(this.calendarPopover)) {
                    this._closeCalendar();
                    this.dateTrigger.focus();
                } else if (this._isOpen(this.timePopover)) {
                    this._closeTime();
                    this.timeText.focus();
                }
            });
        }

        _isOpen(pop) { return !pop.hidden; }

        _setCardActive(field, active) {
            const card = field.closest('.sub-card');
            if (card) card.classList.toggle('dropdown-active', active);
        }

        _place(pop, trigger) {
            pop.classList.remove('drop-up');
            const rect = pop.getBoundingClientRect();
            const trig = trigger.getBoundingClientRect();
            if (rect.bottom > window.innerHeight && trig.top > rect.height + 8) {
                pop.classList.add('drop-up');
            }
        }

        _dispatch(input) {
            input.dispatchEvent(new Event('change', { bubbles: true }));
        }

        // ---------------------------------------------------------------
        // Calendar
        // ---------------------------------------------------------------

        _openCalendar() {
            this._closeTime();
            const today = this.getTodayISO();
            const current = U.parseISODate(this.dateInput.value) ? this.dateInput.value : today;
            this.viewISO = current;
            this.focusISO = current;
            this.calendarPopover.hidden = false;
            this.dateTrigger.setAttribute('aria-expanded', 'true');
            this._setCardActive(this.dateField, true);
            this._renderCalendar();
            this._place(this.calendarPopover, this.dateTrigger);
            this._focusDay(this.focusISO);
        }

        _closeCalendar() {
            if (this.calendarPopover.hidden) return;
            this.calendarPopover.hidden = true;
            this.dateTrigger.setAttribute('aria-expanded', 'false');
            this._setCardActive(this.dateField, false);
        }

        _renderCalendar() {
            const view = U.parseISODate(this.viewISO) || U.parseISODate(this.getTodayISO());
            const selected = this.dateInput.value;
            const today = this.getTodayISO();
            const cells = U.buildMonthGrid(view.y, view.m, this.firstDay);

            const monthLabel = new Intl.DateTimeFormat('en-US', {
                timeZone: 'UTC', month: 'long', year: 'numeric'
            }).format(new Date(Date.UTC(view.y, view.m - 1, 1)));

            const weekdayFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short' });
            const weekdays = [];
            for (let i = 0; i < 7; i++) {
                // 2023-01-01 is a Sunday
                const d = new Date(Date.UTC(2023, 0, 1 + ((this.firstDay + i) % 7)));
                weekdays.push(weekdayFmt.format(d));
            }

            let html = `
                <div class="cal-header">
                    <button type="button" class="cal-nav" data-nav="-12" aria-label="Previous year"><i class="fas fa-angles-left"></i></button>
                    <button type="button" class="cal-nav" data-nav="-1" aria-label="Previous month"><i class="fas fa-angle-left"></i></button>
                    <div class="cal-title" aria-live="polite">${monthLabel}</div>
                    <button type="button" class="cal-nav" data-nav="1" aria-label="Next month"><i class="fas fa-angle-right"></i></button>
                    <button type="button" class="cal-nav" data-nav="12" aria-label="Next year"><i class="fas fa-angles-right"></i></button>
                </div>
                <div class="cal-weekdays" aria-hidden="true">${weekdays.map(w => `<span>${w}</span>`).join('')}</div>
                <div class="cal-grid" role="group" aria-label="${monthLabel}">`;

            cells.forEach((c) => {
                const cls = ['cal-day'];
                if (!c.inMonth) cls.push('is-outside');
                if (c.iso === today) cls.push('is-today');
                if (c.iso === selected) cls.push('is-selected');
                html += `<button type="button" class="${cls.join(' ')}" data-iso="${c.iso}"
                    tabindex="${c.iso === this.focusISO ? 0 : -1}"
                    aria-label="${U.formatDateLong(c.iso)}"
                    ${c.iso === selected ? 'aria-pressed="true"' : 'aria-pressed="false"'}>${c.day}</button>`;
            });

            html += `</div>
                <div class="cal-footer">
                    <button type="button" class="cal-today-btn" data-action="today"><i class="fas fa-calendar-day me-1"></i>Today</button>
                </div>`;

            // A re-render replaces the buttons; keep keyboard focus on the same day afterwards.
            const focusedDay = this.calendarPopover.contains(document.activeElement)
                ? document.activeElement.dataset.iso : null;
            this.calendarPopover.innerHTML = html;
            if (focusedDay) this._focusDay(focusedDay);

            this.calendarPopover.querySelectorAll('.cal-nav').forEach((btn) => {
                btn.addEventListener('click', () => {
                    this.viewISO = U.addMonthsISO(this.viewISO, parseInt(btn.dataset.nav, 10));
                    this.focusISO = U.addMonthsISO(this.focusISO, parseInt(btn.dataset.nav, 10));
                    this._renderCalendar();
                    // keep keyboard users on the nav control they pressed
                    const same = this.calendarPopover.querySelector(`.cal-nav[data-nav="${btn.dataset.nav}"]`);
                    if (same) same.focus();
                });
            });
            this.calendarPopover.querySelectorAll('.cal-day').forEach((btn) => {
                btn.addEventListener('click', () => this._selectDate(btn.dataset.iso));
                btn.addEventListener('keydown', (e) => this._onDayKey(e, btn.dataset.iso));
            });
            this.calendarPopover.querySelector('[data-action="today"]')
                .addEventListener('click', () => this._selectDate(this.getTodayISO()));
        }

        _onDayKey(e, iso) {
            let next = null;
            switch (e.key) {
                case 'ArrowLeft': next = U.addDaysISO(iso, -1); break;
                case 'ArrowRight': next = U.addDaysISO(iso, 1); break;
                case 'ArrowUp': next = U.addDaysISO(iso, -7); break;
                case 'ArrowDown': next = U.addDaysISO(iso, 7); break;
                case 'PageUp': next = U.addMonthsISO(iso, e.shiftKey ? -12 : -1); break;
                case 'PageDown': next = U.addMonthsISO(iso, e.shiftKey ? 12 : 1); break;
                default: return;
            }
            e.preventDefault();
            if (!next) return;
            this.focusISO = next;
            const nv = U.parseISODate(next), cv = U.parseISODate(this.viewISO);
            if (nv.y !== cv.y || nv.m !== cv.m) {
                this.viewISO = next;
                this._renderCalendar();
            } else {
                this.calendarPopover.querySelectorAll('.cal-day').forEach((b) => {
                    b.tabIndex = b.dataset.iso === next ? 0 : -1;
                });
            }
            this._focusDay(next);
        }

        _focusDay(iso) {
            const btn = this.calendarPopover.querySelector(`.cal-day[data-iso="${iso}"]`);
            if (btn) btn.focus();
        }

        _selectDate(iso) {
            if (!U.parseISODate(iso)) return;
            this.dateInput.value = iso;
            this._closeCalendar();
            this.sync();
            this._dispatch(this.dateInput);
            this.dateTrigger.focus();
        }

        // ---------------------------------------------------------------
        // Time
        // ---------------------------------------------------------------

        _getTime() {
            const m = /^(\d{2}):(\d{2})$/.exec(this.timeInput.value || '');
            if (!m) return null;
            const hour = +m[1], minute = +m[2];
            if (hour > 23 || minute > 59) return null;
            return { hour, minute };
        }

        _setTime(hour, minute) {
            this.editingTime = false;
            this.timeInput.value = `${U.pad(hour)}:${U.pad(minute)}`;
            this.sync();
            this._dispatch(this.timeInput);
        }

        /** Returns true if the typed text was valid (or empty/unchanged). */
        _commitTyped() {
            const text = this.timeText.value.trim();
            if (text === '') return false;
            const current = this._getTime();
            const period = current && current.hour >= 12 ? 'PM' : 'AM';
            const parsed = U.parseTimeInput(text, this.getFormat(), period);
            if (!parsed) {
                this.timeText.setAttribute('aria-invalid', 'true');
                return false;
            }
            this.timeText.removeAttribute('aria-invalid');
            this.editingTime = false; // committed: let sync() show the normalised value
            this._setTime(parsed.hour, parsed.minute);
            return true;
        }

        _openTime() {
            this._closeCalendar();
            this.timePopover.hidden = false;
            this.timeToggle.setAttribute('aria-expanded', 'true');
            this._setCardActive(this.timeField, true);
            this._buildTime();
            this._updateTimeSelection(true);
            this._place(this.timePopover, this.timeText);
        }

        _closeTime() {
            if (this.timePopover.hidden) return;
            this.timePopover.hidden = true;
            this.timeToggle.setAttribute('aria-expanded', 'false');
            this._setCardActive(this.timeField, false);
        }

        _buildTime() {
            const fmt = this.getFormat();
            this.timeBuiltFor = fmt;

            const hours = fmt === '12'
                ? Array.from({ length: 12 }, (_, i) => i + 1)
                : Array.from({ length: 24 }, (_, i) => i);
            const minutes = Array.from({ length: 60 }, (_, i) => i);

            const quick = [[9, 0], [12, 0], [15, 0], [18, 0]]
                .map(([h, m]) => `<button type="button" class="tp-quick" data-h="${h}" data-m="${m}">${U.formatClock(h, m, fmt)}</button>`)
                .join('');

            this.timePopover.innerHTML = `
                <div class="tp-columns">
                    <div class="tp-col-wrap"><div class="tp-col-title">Hour</div>
                        <div class="tp-col" data-col="hour" role="listbox" aria-label="Hour">
                            ${hours.map(h => `<button type="button" class="tp-item" data-value="${h}" role="option">${fmt === '24' ? U.pad(h) : h}</button>`).join('')}
                        </div></div>
                    <div class="tp-col-wrap"><div class="tp-col-title">Minute</div>
                        <div class="tp-col" data-col="minute" role="listbox" aria-label="Minute">
                            ${minutes.map(m => `<button type="button" class="tp-item" data-value="${m}" role="option">${U.pad(m)}</button>`).join('')}
                        </div></div>
                    ${fmt === '12' ? `<div class="tp-col-wrap"><div class="tp-col-title">AM/PM</div>
                        <div class="tp-col tp-col-period" data-col="period" role="listbox" aria-label="AM or PM">
                            <button type="button" class="tp-item" data-value="AM" role="option">AM</button>
                            <button type="button" class="tp-item" data-value="PM" role="option">PM</button>
                        </div></div>` : ''}
                </div>
                <div class="tp-quick-row">${quick}</div>
                <div class="tp-footer">
                    <button type="button" class="tp-now" data-action="now"><i class="fas fa-clock me-1"></i>Now</button>
                    <button type="button" class="tp-done" data-action="done">Done</button>
                </div>`;

            this.timePopover.querySelectorAll('.tp-col').forEach((col) => {
                col.addEventListener('click', (e) => {
                    const btn = e.target.closest('.tp-item');
                    if (btn) this._onTimeItem(col.dataset.col, btn.dataset.value);
                });
                col.addEventListener('keydown', (e) => this._onColKey(e, col));
            });
            this.timePopover.querySelectorAll('.tp-quick').forEach((b) => {
                b.addEventListener('click', () => this._setTime(+b.dataset.h, +b.dataset.m));
            });
            this.timePopover.querySelector('[data-action="now"]').addEventListener('click', () => {
                const now = this.getNow();
                this._setTime(now.hour, now.minute);
            });
            this.timePopover.querySelector('[data-action="done"]').addEventListener('click', () => {
                this._closeTime();
                this.timeText.focus();
            });
        }

        _onTimeItem(col, value) {
            const cur = this._getTime() || { hour: 9, minute: 0 };
            const fmt = this.getFormat();
            let { hour, minute } = cur;
            if (col === 'minute') {
                minute = +value;
            } else if (col === 'hour') {
                const v = +value;
                hour = fmt === '12' ? (v % 12) + (cur.hour >= 12 ? 12 : 0) : v;
            } else if (col === 'period') {
                const base = cur.hour % 12;
                hour = base + (value === 'PM' ? 12 : 0);
            }
            this._setTime(hour, minute);
        }

        _onColKey(e, col) {
            if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
            e.preventDefault();
            const items = Array.from(col.querySelectorAll('.tp-item'));
            const i = items.indexOf(document.activeElement);
            if (i === -1) return;
            const next = items[Math.min(items.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)))];
            items.forEach((b) => { b.tabIndex = -1; });
            next.tabIndex = 0;
            next.focus();
        }

        _updateTimeSelection(scroll) {
            const t = this._getTime();
            const fmt = this.getFormat();
            const selected = {
                hour: t ? String(fmt === '12' ? (t.hour % 12 === 0 ? 12 : t.hour % 12) : t.hour) : null,
                minute: t ? String(t.minute) : null,
                period: t ? (t.hour >= 12 ? 'PM' : 'AM') : null
            };
            this.timePopover.querySelectorAll('.tp-col').forEach((col) => {
                const want = selected[col.dataset.col];
                let chosen = null;
                col.querySelectorAll('.tp-item').forEach((b) => {
                    const on = b.dataset.value === want;
                    b.classList.toggle('is-selected', on);
                    b.setAttribute('aria-selected', on ? 'true' : 'false');
                    if (on) chosen = b;
                });
                // roving tabindex: one tab stop per column
                const items = col.querySelectorAll('.tp-item');
                items.forEach((b) => { b.tabIndex = -1; });
                const stop = chosen || items[0];
                if (stop) stop.tabIndex = 0;
                if (scroll && chosen) {
                    col.scrollTop = chosen.offsetTop - col.clientHeight / 2 + chosen.offsetHeight / 2;
                }
            });
        }
    }

    window.DateTimePicker = DateTimePicker;
}());
