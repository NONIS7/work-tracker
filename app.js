const STORAGE_SHIFTS_KEY = 'work_tracker_shifts_v1';
const STORAGE_SETTINGS_KEY = 'work_tracker_settings_v1';

let viewDate = new Date();
viewDate.setDate(1);
let selectedDateStr = null;

/* --- JSON STORAGE HELPERS --- */
function getSettings() {
    try {
        const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
        const parsed = raw ? JSON.parse(raw) : {};
        return {
            defaultRate: parsed.defaultRate ?? 10,
            defaultBreak: parsed.defaultBreak ?? 60,
            contactEmail: parsed.contactEmail ?? ''
        };
    } catch (err) {
        console.error('Error reading settings JSON:', err);
        return { defaultRate: 10, defaultBreak: 60, contactEmail: '' };
    }
}

function saveSettings(settings) {
    localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(settings));
    applyFooterEmail(settings.contactEmail);
}

function getShifts() {
    try {
        const raw = localStorage.getItem(STORAGE_SHIFTS_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch (err) {
        console.error('Error reading shifts JSON:', err);
        return [];
    }
}

function saveShifts(shifts) {
    localStorage.setItem(STORAGE_SHIFTS_KEY, JSON.stringify(shifts));
}

function deleteShiftById(shiftId) {
    const updated = getShifts().filter(s => String(s.id) !== String(shiftId));
    saveShifts(updated);
}

/* --- CALCULATIONS & DATE HELPERS --- */
function calculateShift(startTime, endTime, breakMinutes, hourlyRate) {
    const [sH, sM] = startTime.split(':').map(Number);
    const [eH, eM] = endTime.split(':').map(Number);

    let startMins = sH * 60 + sM;
    let endMins = eH * 60 + eM;

    if (endMins < startMins) {
        endMins += 24 * 60;
    }

    const grossMins = Math.max(0, endMins - startMins);
    const netMins = Math.max(0, grossMins - (Number(breakMinutes) || 0));
    const netHours = Number((netMins / 60).toFixed(2));
    const earnings = Number((netHours * (Number(hourlyRate) || 0)).toFixed(2));

    return { netHours, earnings };
}

function formatDateISO(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function getTodayISO() {
    return formatDateISO(new Date());
}

function applyFooterEmail(email) {
    if (!email) return;
    const footerLink = document.querySelector('footer a[href^="mailto:"]');
    if (footerLink) {
        footerLink.href = `mailto:${email}`;
        footerLink.textContent = email;
    }
}

/* --- NEW SHIFT PAGE (CREATE & EDIT) --- */
function initNewShiftPage() {
    const form = document.getElementById('shift-form');
    if (!form) return;

    const settings = getSettings();
    const params = new URLSearchParams(window.location.search);
    const editId = params.get('edit');
    const presetDate = params.get('date');

    const idInput = document.getElementById('edit-shift-id');
    const dateInput = document.getElementById('shift-date');
    const startInput = document.getElementById('start-time');
    const endInput = document.getElementById('end-time');
    const breakInput = document.getElementById('break-minutes');
    const rateInput = document.getElementById('hourly-rate');
    const noteInput = document.getElementById('room-note');
    const submitBtn = document.getElementById('save-shift-btn');
    const feedback = document.getElementById('shift-feedback');

    if (breakInput) breakInput.value = settings.defaultBreak;
    if (rateInput) rateInput.value = settings.defaultRate;
    if (dateInput) dateInput.value = presetDate || getTodayISO();

    if (editId) {
        const existing = getShifts().find(s => String(s.id) === String(editId));
        if (existing) {
            if (idInput) idInput.value = existing.id;
            if (dateInput) dateInput.value = existing.date;
            if (startInput) startInput.value = existing.startTime;
            if (endInput) endInput.value = existing.endTime;
            if (breakInput) breakInput.value = existing.breakMinutes;
            if (rateInput) rateInput.value = existing.hourlyRate;
            if (noteInput) noteInput.value = existing.roomNote || '';
            if (submitBtn) submitBtn.textContent = 'Update Shift';
            if (feedback) {
                feedback.textContent = `Editing ${existing.date} (${existing.startTime}–${existing.endTime}, ${existing.netHours} h). Adjust times for extra hours and save.`;
            }
        }
    }

    form.addEventListener('submit', (e) => {
        e.preventDefault();

        const date = dateInput.value;
        const startTime = startInput.value;
        const endTime = endInput.value;
        const breakMinutes = parseInt(breakInput.value, 10) || 0;
        const hourlyRate = parseFloat(rateInput.value) || 0;
        const roomNote = noteInput.value.trim();

        if (!date || !startTime || !endTime) return;

        const { netHours, earnings } = calculateShift(startTime, endTime, breakMinutes, hourlyRate);
        const shifts = getShifts();
        const currentEditId = idInput ? idInput.value : '';

        if (currentEditId) {
            const idx = shifts.findIndex(s => String(s.id) === String(currentEditId));
            if (idx !== -1) {
                shifts[idx] = {
                    ...shifts[idx],
                    date,
                    startTime,
                    endTime,
                    breakMinutes,
                    hourlyRate,
                    roomNote,
                    netHours,
                    earnings
                };
                saveShifts(shifts);
                if (feedback) {
                    feedback.textContent = `Updated: ${netHours} h (€ ${earnings.toFixed(2)}).`;
                }
                return;
            }
        }

        const newShift = {
            id: Date.now(),
            date,
            startTime,
            endTime,
            breakMinutes,
            hourlyRate,
            roomNote,
            netHours,
            earnings
        };

        shifts.push(newShift);
        if (idInput) idInput.value = newShift.id;
        if (submitBtn) submitBtn.textContent = 'Update Shift';
        saveShifts(shifts);

        if (feedback) {
            feedback.textContent = `Saved: ${netHours} h (€ ${earnings.toFixed(2)}).`;
        }
    });
}

/* --- HOURS SUMMARY PAGE --- */
function initHoursSummaryPage() {
    const picker = document.getElementById('month-picker');
    const tbody = document.getElementById('monthly-shifts-body');
    if (!picker || !tbody) return;

    const now = new Date();
    const defaultMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    picker.value = defaultMonth;

    function renderMonth() {
        const selectedMonth = picker.value;
        const monthShifts = getShifts().filter(s => s.date.startsWith(selectedMonth));

        const totalHours = monthShifts.reduce((acc, s) => acc + Number(s.netHours || 0), 0);
        const totalEarnings = monthShifts.reduce((acc, s) => acc + Number(s.earnings || 0), 0);

        const hoursEl = document.getElementById('monthly-hours');
        const earningsEl = document.getElementById('monthly-earnings');
        if (hoursEl) hoursEl.textContent = `${totalHours.toFixed(2)} h`;
        if (earningsEl) earningsEl.textContent = `€ ${totalEarnings.toFixed(2)}`;

        if (monthShifts.length === 0) {
            tbody.innerHTML = '<tr><td colspan="3">No shifts recorded for this month yet.</td></tr>';
            return;
        }

        tbody.innerHTML = monthShifts
            .sort((a, b) => a.date.localeCompare(b.date))
            .map(s => `
                <tr>
                    <td>
                        <strong>${s.date}</strong> (${s.startTime}–${s.endTime})
                        ${s.roomNote ? `<br><small>${s.roomNote}</small>` : ''}<br>
                        <a class="btn-edit" href="new-shift.html?edit=${encodeURIComponent(s.id)}">Edit / + Hours</a>
                        <button type="button" class="btn-delete" data-delete-id="${s.id}">Delete</button>
                    </td>
                    <td>${Number(s.netHours).toFixed(2)} h</td>
                    <td>€ ${Number(s.earnings).toFixed(2)}</td>
                </tr>
            `).join('');

        tbody.querySelectorAll('[data-delete-id]').forEach(btn => {
            btn.addEventListener('click', () => {
                deleteShiftById(btn.getAttribute('data-delete-id'));
                renderMonth();
            });
        });
    }

    picker.addEventListener('change', renderMonth);
    renderMonth();
}

/* --- CALENDAR PAGE --- */
function isShiftCompleted(shift, nowDate = new Date()) {
    const todayStr = formatDateISO(nowDate);
    if (shift.date < todayStr) return true;
    if (shift.date > todayStr) return false;

    const [sH, sM] = String(shift.startTime || '00:00').split(':').map(Number);
    const [eH, eM] = String(shift.endTime || '23:59').split(':').map(Number);

    let startTotal = (sH || 0) * 60 + (sM || 0);
    let endTotal = (eH || 0) * 60 + (eM || 0);

    // Se il turno finisce dopo mezzanotte, non è ancora finito finché non supera endTotal del giorno dopo
    if (endTotal < startTotal) {
        return false;
    }

    const nowTotal = nowDate.getHours() * 60 + nowDate.getMinutes();
    return nowTotal >= endTotal;
}

function formatShiftItem(s, includeDate = true) {
    const completed = isShiftCompleted(s);
    const statusLabel = completed ? 'Completed' : 'Scheduled';
    const datePart = includeDate ? `<strong>${s.date}</strong> · ` : '';
    const notePart = s.roomNote ? ` · ${s.roomNote}` : '';

    return `
        <li>
            <div>
                ${datePart}<strong>${s.startTime}–${s.endTime}</strong> (${statusLabel})
                <div>${Number(s.netHours).toFixed(2)} h · € ${Number(s.earnings).toFixed(2)}${notePart}</div>
            </div>
            <div>
                <a class="btn-edit" href="new-shift.html?edit=${encodeURIComponent(s.id)}">Edit / + Hours</a>
                <button type="button" class="btn-delete" data-delete-id="${s.id}">Delete</button>
            </div>
        </li>
    `;
}

function renderPastAndFutureLists(shifts, todayStr) {
    const futureEl = document.getElementById('future-shifts-list');
    const pastEl = document.getElementById('past-shifts-list');

    const sorted = [...shifts].sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
    const upcomingOrActive = sorted.filter(s => !isShiftCompleted(s));
    const completed = sorted.filter(s => isShiftCompleted(s)).reverse();

    if (futureEl) {
        futureEl.innerHTML = upcomingOrActive.length
            ? upcomingOrActive.map(s => formatShiftItem(s, true)).join('')
            : '<li>No upcoming shifts scheduled.</li>';
        bindDeleteButtons(futureEl);
    }

    if (pastEl) {
        pastEl.innerHTML = completed.length
            ? completed.map(s => formatShiftItem(s, true)).join('')
            : '<li>No past shifts recorded yet.</li>';
        bindDeleteButtons(pastEl);
    }
}

function renderCalendar() {
    const grid = document.getElementById('calendar-grid');
    const label = document.getElementById('current-month-label');
    if (!grid || !label) return;

    const year = viewDate.getFullYear();
    const month = viewDate.getMonth();
    const todayStr = getTodayISO();
    const shifts = getShifts();

    label.textContent = viewDate.toLocaleDateString('en-US', {
        month: 'long',
        year: 'numeric'
    });

    const firstDayIndex = (new Date(year, month, 1).getDay() + 6) % 7;
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    grid.innerHTML = '';

    for (let i = 0; i < firstDayIndex; i++) {
        const emptyCell = document.createElement('div');
        emptyCell.className = 'day-cell empty';
        grid.appendChild(emptyCell);
    }

    for (let day = 1; day <= daysInMonth; day++) {
        const dateStr = formatDateISO(new Date(year, month, day));
        const dayShifts = shifts.filter(s => s.date === dateStr);

        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'day-cell';
        cell.textContent = day;
        
        if (dateStr === todayStr) cell.classList.add('is-today');
        if (dateStr === selectedDateStr) cell.classList.add('selected');
        if (dayShifts.length > 0) {
            const hasPending = dayShifts.some(s => !isShiftCompleted(s));
            cell.classList.add(hasPending ? 'has-future' : 'has-past');
        }

        cell.addEventListener('click', () => selectDay(dateStr));
        grid.appendChild(cell);
    }

    renderPastAndFutureLists(shifts, todayStr);
}

function bindDeleteButtons(container) {
    if (!container) return;
    container.querySelectorAll('[data-delete-id]').forEach(btn => {
        btn.addEventListener('click', () => {
            deleteShiftById(btn.getAttribute('data-delete-id'));
            if (selectedDateStr) {
                selectDay(selectedDateStr);
            } else {
                renderCalendar();
            }
        });
    });
}

function selectDay(dateStr) {
    selectedDateStr = dateStr;
    const titleEl = document.getElementById('selected-day-title');
    const listEl = document.getElementById('selected-day-shifts');
    const addLink = document.getElementById('add-shift-for-day');

    if (addLink) addLink.href = `new-shift.html?date=${encodeURIComponent(dateStr)}`;
    if (titleEl) titleEl.textContent = `Shifts on ${dateStr}`;

    const dayShifts = getShifts().filter(s => s.date === dateStr);
    if (listEl) {
        if (dayShifts.length === 0) {
            listEl.innerHTML = '<li>No shifts on this day.</li>';
        } else {
            listEl.innerHTML = dayShifts.map(s => formatShiftItem(s, false)).join('');
            bindDeleteButtons(listEl);
        }
    }

    renderCalendar();
}

function renderPastAndFutureLists(shifts, todayStr) {
    const futureEl = document.getElementById('future-shifts-list');
    const pastEl = document.getElementById('past-shifts-list');

    const sorted = [...shifts].sort((a, b) => a.date.localeCompare(b.date));
    const future = sorted.filter(s => s.date > todayStr);
    const past = sorted.filter(s => s.date <= todayStr).reverse();

    if (futureEl) {
        futureEl.innerHTML = future.length
            ? future.map(s => formatShiftItem(s, true)).join('')
            : '<li>No upcoming shifts scheduled.</li>';
        bindDeleteButtons(futureEl);
    }

    if (pastEl) {
        pastEl.innerHTML = past.length
            ? past.map(s => formatShiftItem(s, true)).join('')
            : '<li>No past shifts recorded yet.</li>';
        bindDeleteButtons(pastEl);
    }
}

function initCalendarPage() {
    const prevBtn = document.getElementById('prev-month');
    const nextBtn = document.getElementById('next-month');
    if (!prevBtn && !nextBtn && !document.getElementById('calendar-grid')) return;

    if (prevBtn) {
        prevBtn.addEventListener('click', () => {
            viewDate.setMonth(viewDate.getMonth() - 1);
            renderCalendar();
        });
    }

    if (nextBtn) {
        nextBtn.addEventListener('click', () => {
            viewDate.setMonth(viewDate.getMonth() + 1);
            renderCalendar();
        });
    }

    renderCalendar();
}

/* --- SETTINGS PAGE --- */
function initSettingsPage() {
    const form = document.getElementById('settings-form');
    if (!form) return;

    const settings = getSettings();
    const rateInput = document.getElementById('default-rate');
    const breakInput = document.getElementById('default-break');
    const emailInput = document.getElementById('contact-email');
    const feedback = document.getElementById('settings-feedback');

    if (rateInput) rateInput.value = settings.defaultRate;
    if (breakInput) breakInput.value = settings.defaultBreak;
    if (emailInput) emailInput.value = settings.contactEmail;

    form.addEventListener('submit', (e) => {
        e.preventDefault();
        saveSettings({
            defaultRate: parseFloat(rateInput.value) || 0,
            defaultBreak: parseInt(breakInput.value, 10) || 0,
            contactEmail: emailInput.value.trim()
        });
        if (feedback) feedback.textContent = 'Settings saved.';
    });
}

document.addEventListener('DOMContentLoaded', () => {
    applyFooterEmail(getSettings().contactEmail);
    initNewShiftPage();
    initHoursSummaryPage();
    initCalendarPage();
    initSettingsPage();
});