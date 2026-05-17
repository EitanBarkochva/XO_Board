const STATUSES = ['נמצא', 'חסר', 'מאחר', 'יצא', 'לא ענה'];
const MVP_STATUSES = ['נמצא', 'חסר', 'מאחר', 'לא ענה'];
const STORAGE_KEY = 'voice-attendance-state';

const keywordMap = [
  { status: 'חסר', words: ['חסר', 'חסרה', 'לא הגיע', 'לא הגיעה', 'לא נמצא', 'לא נמצאת', 'נעדר', 'נעדרת'] },
  { status: 'מאחר', words: ['מאחר', 'מאחרת', 'איחר', 'איחרה', 'בדרך', 'עוד מעט'] },
  { status: 'יצא', words: ['יצא', 'יצאה', 'יצאו', 'עזב', 'עזבה'] },
  { status: 'נמצא', words: ['נמצא', 'נמצאת', 'כאן', 'פה', 'הגיע', 'הגיעה', 'נוכח', 'נוכחת', 'אני כאן'] },
];

const sampleClass = {
  id: crypto.randomUUID(),
  className: 'כיתה ח׳2',
  subject: 'מתמטיקה',
  teacherName: 'נועה לוי',
  students: ['אורי כהן', 'דניאל לוי', 'מיכל ישראלי', 'רועי מזרחי', 'תמר אברהם'].map((fullName) => ({
    id: crypto.randomUUID(),
    fullName,
    notes: '',
  })),
};

let state = loadState();
let recognition = null;
let noAnswerTimeout = null;

function loadState() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) return JSON.parse(stored);
  } catch (error) {
    console.warn('Could not load saved app state', error);
  }

  return {
    screen: 'home',
    teacher: { name: 'נועה לוי', email: 'teacher@example.com' },
    classes: [sampleClass],
    reports: [],
    selectedClassId: sampleClass.id,
    editingClassId: sampleClass.id,
    session: null,
  };
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function setState(patch) {
  state = { ...state, ...patch };
  saveState();
  render();
}

function updateState(mutator) {
  const nextState = structuredClone(state);
  mutator(nextState);
  state = nextState;
  saveState();
  render();
}

function escapeHtml(value = '') {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function getSelectedClass() {
  return state.classes.find((schoolClass) => schoolClass.id === state.selectedClassId) ?? state.classes[0];
}

function getEditingClass() {
  return state.classes.find((schoolClass) => schoolClass.id === state.editingClassId) ?? state.classes[0];
}

function recognizeStatus(transcript) {
  const clean = transcript.trim().toLowerCase();
  return keywordMap.find((entry) => entry.words.some((word) => clean.includes(word)))?.status ?? null;
}

function countRows(rows) {
  return Object.fromEntries(MVP_STATUSES.map((status) => [status, rows.filter((row) => row.status === status).length]));
}

function render() {
  stopListening();
  const app = document.querySelector('#app');
  app.innerHTML = `${renderHeader()}${renderCurrentScreen()}`;
  bindEvents(app);
  if (state.screen === 'roll-call' && state.session && !state.session.isPaused) {
    setTimeout(() => beginVoiceStep(), 250);
  }
}

function renderHeader() {
  const nav = [
    ['home', 'בית'],
    ['classes', 'הכיתות שלי'],
    ['attendance-start', 'התחל נוכחות'],
    ['reports', 'דוחות'],
  ];

  return `
    <header class="hero">
      <nav class="top-nav" aria-label="ניווט ראשי">
        ${nav.map(([screen, label]) => `<button data-screen="${screen}" class="${state.screen === screen ? 'active' : ''}">${label}</button>`).join('')}
      </nav>
      <section class="hero-grid">
        <div>
          <p class="eyebrow">Voice Attendance</p>
          <h1>נוכחות בקול</h1>
          <p class="hero-copy">בודקים נוכחות בכיתה תוך דקה — בעזרת הקראה קולית, זיהוי תשובות בעברית ודוח מסודר לייצוא.</p>
          <div class="teacher-card">
            <label>שם המורה<input data-field="teacher.name" value="${escapeHtml(state.teacher.name)}" /></label>
            <label>אימייל<input type="email" data-field="teacher.email" value="${escapeHtml(state.teacher.email)}" /></label>
          </div>
        </div>
        <div class="hero-panel" aria-label="תקציר יכולות">
          <span class="mic-badge">🎙️ מיקרופון חכם</span>
          <strong>המערכת מזהה:</strong>
          <ul>
            <li>״כאן״ / ״פה״ / ״הגיע״ → נמצא</li>
            <li>״לא הגיע״ / ״חסר״ → חסר</li>
            <li>״בדרך״ / ״איחר״ → מאחר</li>
          </ul>
        </div>
      </section>
    </header>
  `;
}

function renderCurrentScreen() {
  if (state.screen === 'classes') return renderClasses();
  if (state.screen === 'class-edit') return renderClassEditor();
  if (state.screen === 'attendance-start') return renderAttendanceStart();
  if (state.screen === 'roll-call') return renderRollCall();
  if (state.screen === 'summary') return renderSummary();
  if (state.screen === 'reports') return renderReports();
  return renderHome();
}

function renderHome() {
  const lastReport = state.reports[0];
  return `
    <section class="content-grid">
      <article class="card wide">
        <p class="eyebrow">שלום, ${escapeHtml(state.teacher.name)}</p>
        <h2>מה תרצי לעשות עכשיו?</h2>
        <div class="action-grid">
          <button class="primary big" data-screen="attendance-start">התחל נוכחות</button>
          <button class="secondary big" data-screen="classes">הכיתות שלי</button>
          <button class="secondary big" data-screen="reports">דוחות</button>
        </div>
      </article>
      ${renderStat('כיתות', state.classes.length, 'מוכנות לנוכחות')}
      ${renderStat('דוחות', state.reports.length, 'נשמרו במכשיר')}
      <article class="card wide">
        <h3>דוח אחרון</h3>
        ${lastReport ? renderReportPreview(lastReport) : '<p>עדיין אין דוחות. התחילו נוכחות כדי ליצור דוח ראשון.</p>'}
      </article>
    </section>
  `;
}

function renderStat(title, value, subtitle) {
  return `<article class="card stat"><span>${title}</span><strong>${value}</strong><small>${subtitle}</small></article>`;
}

function renderClasses() {
  return `
    <section class="card">
      <div class="section-heading">
        <div><p class="eyebrow">ניהול כיתות</p><h2>הכיתות שלי</h2></div>
        <button class="primary" data-action="create-class">צור כיתה חדשה</button>
      </div>
      <div class="class-list">
        ${state.classes.map((schoolClass) => `
          <article class="class-card">
            <h3>${escapeHtml(schoolClass.className)}</h3>
            <p>${escapeHtml(schoolClass.subject)} · ${schoolClass.students.length} תלמידים</p>
            <div class="button-row">
              <button data-action="start-attendance" data-id="${schoolClass.id}">התחל נוכחות</button>
              <button data-action="edit-class" data-id="${schoolClass.id}">ערוך</button>
              <button class="danger" data-action="delete-class" data-id="${schoolClass.id}">מחק</button>
            </div>
          </article>
        `).join('')}
      </div>
    </section>
  `;
}

function renderClassEditor() {
  const schoolClass = getEditingClass();
  if (!schoolClass) return '<section class="card"><p>אין כיתה לעריכה.</p></section>';

  return `
    <section class="card">
      <div class="section-heading">
        <div><p class="eyebrow">עריכת כיתה</p><h2>${escapeHtml(schoolClass.className)}</h2></div>
        <button class="primary" data-action="add-student">הוסף תלמיד</button>
      </div>
      <div class="form-grid">
        <label>שם הכיתה<input data-class-field="className" value="${escapeHtml(schoolClass.className)}" /></label>
        <label>מקצוע<input data-class-field="subject" value="${escapeHtml(schoolClass.subject)}" /></label>
        <label>שם המורה<input data-class-field="teacherName" value="${escapeHtml(schoolClass.teacherName)}" /></label>
      </div>
      <div class="bulk-import">
        <label>הדבקת רשימת תלמידים / תוכן מקובץ Excel<textarea id="bulk-names" placeholder="יוסי כהן\nדניאל לוי\nמיכל ישראלי"></textarea></label>
        <button data-action="import-names">ייבא שמות</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>שם תלמיד</th><th>הערות</th><th>פעולות</th></tr></thead>
          <tbody>
            ${schoolClass.students.map((student) => `
              <tr>
                <td><input data-student-field="fullName" data-id="${student.id}" value="${escapeHtml(student.fullName)}" /></td>
                <td><input data-student-field="notes" data-id="${student.id}" value="${escapeHtml(student.notes)}" /></td>
                <td><button class="danger" data-action="delete-student" data-id="${student.id}">מחק</button></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

function renderAttendanceStart() {
  const selectedClass = getSelectedClass();
  const hasStudents = Boolean(selectedClass?.students.length);
  return `
    <section class="card start-card">
      <p class="eyebrow">התחלת שיעור</p>
      <h2>התחלת נוכחות</h2>
      <div class="form-grid">
        <label>כיתה<select id="start-class">${state.classes.map((schoolClass) => `<option value="${schoolClass.id}" ${selectedClass?.id === schoolClass.id ? 'selected' : ''}>${escapeHtml(schoolClass.className)}</option>`).join('')}</select></label>
        <label>מקצוע<input id="start-subject" value="${escapeHtml(selectedClass?.subject ?? '')}" /></label>
        <label>תאריך<input id="start-date" type="date" value="${today()}" /></label>
        <label>מספר שיעור<input id="start-lesson" type="number" min="1" value="1" /></label>
      </div>
      <button class="primary giant" data-action="begin-session" ${hasStudents ? '' : 'disabled'}>התחל הקראה קולית</button>
      ${hasStudents ? '' : '<p class="warning">צריך להוסיף תלמידים לכיתה לפני התחלת נוכחות.</p>'}
    </section>
  `;
}

function renderRollCall() {
  const { session } = state;
  const schoolClass = state.classes.find((item) => item.id === session?.classId);
  const students = schoolClass?.students ?? [];
  const student = students[session?.currentIndex ?? 0];
  if (!session || !student) return '<section class="card"><p>אין נוכחות פעילה.</p></section>';

  const recognitionSupported = 'SpeechRecognition' in window || 'webkitSpeechRecognition' in window;
  const speechSupported = 'speechSynthesis' in window;

  return `
    <section class="roll-call">
      <div class="roll-card">
        <p class="eyebrow">מסך הקראה · ${session.currentIndex + 1} מתוך ${students.length}</p>
        <h2>${escapeHtml(student.fullName)}</h2>
        <p class="listen-state">${session.isPaused ? '⏸️ ההקראה מושהית' : '🎙️ המיקרופון מאזין · אמור: נמצא / חסר / מאחר'}</p>
        ${recognitionSupported ? '' : '<p class="warning">הדפדפן לא תומך בזיהוי קולי. אפשר להשתמש בכפתורים הידניים.</p>'}
        ${speechSupported ? '' : '<p class="warning">הדפדפן לא תומך בהקראה קולית. אפשר להתקדם ידנית.</p>'}
        <div class="status-buttons">
          ${STATUSES.map((status) => `<button data-action="set-status" data-status="${status}" class="${session.statuses[student.id] === status ? 'selected' : ''}">${status}</button>`).join('')}
        </div>
        <div class="control-row">
          <button data-action="previous-student">חזור</button>
          <button data-action="speak-name">הקרא שוב</button>
          <button data-action="toggle-pause">${session.isPaused ? 'המשך' : 'עצור'}</button>
          <button data-action="next-student">הבא</button>
          <button class="primary" data-screen="summary">סיים</button>
        </div>
        ${session.lastTranscript ? `<p class="transcript">זוהה: “${escapeHtml(session.lastTranscript)}”</p>` : ''}
      </div>
      <aside class="side-summary">
        <h3>סטטוסים בזמן אמת</h3>
        ${students.map((item, index) => `
          <button data-action="jump-student" data-index="${index}" class="student-line ${index === session.currentIndex ? 'current' : ''}">
            <span>${escapeHtml(item.fullName)}</span><strong>${session.statuses[item.id] ?? 'לא ענה'}</strong>
          </button>
        `).join('')}
      </aside>
    </section>
  `;
}

function renderSummary() {
  const { session } = state;
  const schoolClass = state.classes.find((item) => item.id === session?.classId);
  const students = schoolClass?.students ?? [];
  const rows = students.map((student) => ({ fullName: student.fullName, status: session.statuses[student.id] ?? 'לא ענה' }));
  const counts = countRows(rows);

  return `
    <section class="card">
      <div class="section-heading">
        <div><p class="eyebrow">סיכום נוכחות</p><h2>${escapeHtml(schoolClass?.className ?? '')} · ${escapeHtml(session?.date ?? '')}</h2></div>
        <button class="primary" data-action="save-report">שמור נוכחות</button>
      </div>
      <div class="summary-grid">
        ${renderStat('תלמידים', students.length, 'סה״כ בכיתה')}
        ${MVP_STATUSES.map((status) => renderStat(status, counts[status] ?? 0, 'בדוח הנוכחי')).join('')}
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>שם תלמיד</th><th>סטטוס</th><th>הערה</th></tr></thead>
          <tbody>
            ${students.map((student) => `
              <tr>
                <td>${escapeHtml(student.fullName)}</td>
                <td><select data-summary-status="${student.id}">${STATUSES.map((status) => `<option ${session.statuses[student.id] === status ? 'selected' : ''}>${status}</option>`).join('')}</select></td>
                <td><input data-summary-note="${student.id}" value="${escapeHtml(session.notes[student.id] ?? '')}" placeholder="לדוגמה: הגיע ב־08:20" /></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

function renderReports() {
  return `
    <section class="card">
      <div class="section-heading">
        <div><p class="eyebrow">היסטוריה וייצוא</p><h2>דוחות</h2></div>
        <input class="search" id="report-filter" value="${escapeHtml(state.reportFilter ?? '')}" placeholder="חיפוש לפי כיתה, תאריך או מקצוע" />
      </div>
      ${filteredReports().length ? filteredReports().map(renderReportPreview).join('') : '<p>אין דוחות להצגה.</p>'}
    </section>
  `;
}

function filteredReports() {
  const filter = state.reportFilter ?? '';
  return state.reports.filter((report) => `${report.className} ${report.subject} ${report.date}`.includes(filter));
}

function renderReportPreview(report) {
  const counts = countRows(report.rows);
  const summary = MVP_STATUSES.map((status) => `${status}: ${counts[status] ?? 0}`).join(' · ');
  return `
    <article class="report-card">
      <div>
        <h3>${escapeHtml(report.className)} · ${escapeHtml(report.subject)}</h3>
        <p>${escapeHtml(report.date)} · שיעור ${escapeHtml(report.lessonNumber)} · ${summary}</p>
      </div>
      <button data-action="export-report" data-id="${report.id}">ייצא לאקסל</button>
    </article>
  `;
}

function bindEvents(app) {
  app.querySelectorAll('[data-screen]').forEach((button) => {
    button.addEventListener('click', () => setState({ screen: button.dataset.screen }));
  });

  app.querySelectorAll('[data-field]').forEach((input) => {
    input.addEventListener('input', () => {
      const [, key] = input.dataset.field.split('.');
      updateState((draft) => { draft.teacher[key] = input.value; });
    });
  });

  app.querySelectorAll('[data-class-field]').forEach((input) => {
    input.addEventListener('input', () => updateEditingClass((schoolClass) => { schoolClass[input.dataset.classField] = input.value; }));
  });

  app.querySelectorAll('[data-student-field]').forEach((input) => {
    input.addEventListener('input', () => updateEditingClass((schoolClass) => {
      const student = schoolClass.students.find((item) => item.id === input.dataset.id);
      student[input.dataset.studentField] = input.value;
    }));
  });

  app.querySelectorAll('[data-summary-status]').forEach((select) => {
    select.addEventListener('change', () => updateState((draft) => { draft.session.statuses[select.dataset.summaryStatus] = select.value; }));
  });

  app.querySelectorAll('[data-summary-note]').forEach((input) => {
    input.addEventListener('input', () => updateState((draft) => { draft.session.notes[input.dataset.summaryNote] = input.value; }));
  });

  app.querySelector('#start-class')?.addEventListener('change', (event) => {
    const schoolClass = state.classes.find((item) => item.id === event.target.value);
    setState({ selectedClassId: event.target.value });
    setTimeout(() => { document.querySelector('#start-subject').value = schoolClass?.subject ?? ''; }, 0);
  });

  app.querySelector('#report-filter')?.addEventListener('input', (event) => setState({ reportFilter: event.target.value }));

  app.querySelectorAll('[data-action]').forEach((button) => button.addEventListener('click', () => handleAction(button)));
}

function handleAction(element) {
  const action = element.dataset.action;
  if (action === 'create-class') return createClass();
  if (action === 'edit-class') return setState({ editingClassId: element.dataset.id, screen: 'class-edit' });
  if (action === 'delete-class') return deleteClass(element.dataset.id);
  if (action === 'start-attendance') return setState({ selectedClassId: element.dataset.id, screen: 'attendance-start' });
  if (action === 'add-student') return updateEditingClass((schoolClass) => { schoolClass.students.push({ id: crypto.randomUUID(), fullName: 'תלמיד חדש', notes: '' }); });
  if (action === 'delete-student') return updateEditingClass((schoolClass) => { schoolClass.students = schoolClass.students.filter((student) => student.id !== element.dataset.id); });
  if (action === 'import-names') return importNames();
  if (action === 'begin-session') return beginSession();
  if (action === 'set-status') return setCurrentStatus(element.dataset.status);
  if (action === 'previous-student') return moveStudent(-1);
  if (action === 'next-student') return moveStudent(1);
  if (action === 'jump-student') return updateState((draft) => { draft.session.currentIndex = Number(element.dataset.index); draft.session.lastTranscript = ''; });
  if (action === 'toggle-pause') return updateState((draft) => { draft.session.isPaused = !draft.session.isPaused; });
  if (action === 'speak-name') return speakCurrentName();
  if (action === 'save-report') return saveReport();
  if (action === 'export-report') return exportReport(state.reports.find((report) => report.id === element.dataset.id));
}

function updateEditingClass(mutator) {
  updateState((draft) => {
    const schoolClass = draft.classes.find((item) => item.id === draft.editingClassId);
    if (schoolClass) mutator(schoolClass);
  });
}

function createClass() {
  const newClass = { id: crypto.randomUUID(), className: 'כיתה חדשה', subject: 'מקצוע', teacherName: state.teacher.name, students: [] };
  updateState((draft) => {
    draft.classes.unshift(newClass);
    draft.selectedClassId = newClass.id;
    draft.editingClassId = newClass.id;
    draft.screen = 'class-edit';
  });
}

function deleteClass(classId) {
  updateState((draft) => {
    draft.classes = draft.classes.filter((schoolClass) => schoolClass.id !== classId);
    draft.selectedClassId = draft.classes[0]?.id ?? null;
    draft.editingClassId = draft.classes[0]?.id ?? null;
  });
}

function importNames() {
  const names = document.querySelector('#bulk-names').value.split(/[\n,;\t]+/).map((name) => name.trim()).filter(Boolean);
  if (!names.length) return;
  updateEditingClass((schoolClass) => {
    schoolClass.students.push(...names.map((fullName) => ({ id: crypto.randomUUID(), fullName, notes: '' })));
  });
}

function beginSession() {
  const classId = document.querySelector('#start-class').value;
  const schoolClass = state.classes.find((item) => item.id === classId);
  const statuses = Object.fromEntries((schoolClass?.students ?? []).map((student) => [student.id, 'לא ענה']));
  setState({
    selectedClassId: classId,
    screen: 'roll-call',
    session: {
      classId,
      subject: document.querySelector('#start-subject').value,
      date: document.querySelector('#start-date').value,
      lessonNumber: document.querySelector('#start-lesson').value,
      currentIndex: 0,
      statuses,
      notes: {},
      isPaused: false,
      lastTranscript: '',
    },
  });
}

function getCurrentStudent() {
  const schoolClass = state.classes.find((item) => item.id === state.session?.classId);
  return schoolClass?.students[state.session?.currentIndex ?? 0];
}

function setCurrentStatus(status) {
  const student = getCurrentStudent();
  if (!student) return;
  updateState((draft) => { draft.session.statuses[student.id] = status; });
}

function moveStudent(direction) {
  const schoolClass = state.classes.find((item) => item.id === state.session?.classId);
  const maxIndex = (schoolClass?.students.length ?? 1) - 1;
  updateState((draft) => {
    draft.session.currentIndex = Math.min(Math.max(draft.session.currentIndex + direction, 0), maxIndex);
    draft.session.lastTranscript = '';
  });
}

function beginVoiceStep() {
  speakCurrentName();
  setTimeout(listenForStatus, 900);
}

function speakCurrentName() {
  const student = getCurrentStudent();
  if (!student || !('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(`${student.fullName}?`);
  utterance.lang = 'he-IL';
  utterance.rate = 0.9;
  window.speechSynthesis.speak(utterance);
}

function listenForStatus() {
  if (!state.session || state.session.isPaused) return;
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) return;
  stopListening();
  recognition = new Recognition();
  recognition.lang = 'he-IL';
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;
  recognition.onresult = (event) => {
    const transcript = event.results?.[0]?.[0]?.transcript ?? '';
    const status = recognizeStatus(transcript);
    const student = getCurrentStudent();
    updateState((draft) => {
      draft.session.lastTranscript = transcript;
      if (status && student) draft.session.statuses[student.id] = status;
    });
    clearTimeout(noAnswerTimeout);
  };
  recognition.onerror = () => clearTimeout(noAnswerTimeout);
  recognition.start();
  noAnswerTimeout = setTimeout(() => {
    setCurrentStatus('לא ענה');
    stopListening();
  }, 5000);
}

function stopListening() {
  clearTimeout(noAnswerTimeout);
  if (recognition) {
    try { recognition.stop(); } catch (error) { /* ignore stopped recognition */ }
  }
  recognition = null;
}

function saveReport() {
  const { session } = state;
  const schoolClass = state.classes.find((item) => item.id === session?.classId);
  if (!session || !schoolClass) return;
  const report = {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    classId: schoolClass.id,
    className: schoolClass.className,
    subject: session.subject,
    date: session.date,
    lessonNumber: session.lessonNumber,
    rows: schoolClass.students.map((student) => ({
      studentId: student.id,
      fullName: student.fullName,
      status: session.statuses[student.id] ?? 'לא ענה',
      note: session.notes[student.id] ?? '',
    })),
  };
  updateState((draft) => {
    draft.reports.unshift(report);
    draft.screen = 'reports';
  });
}

function exportReport(report) {
  if (!report) return;
  const rows = [['שם תלמיד', 'סטטוס', 'הערה'], ...report.rows.map((row) => [row.fullName, row.status, row.note])];
  const csv = rows.map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(',')).join('\n');
  const blob = new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `attendance-${report.className}-${report.date}.xls`;
  link.click();
  URL.revokeObjectURL(url);
}

render();
