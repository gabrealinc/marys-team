const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const repo = path.resolve(__dirname, '..');
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'https://example.test' });
global.window = dom.window;
global.document = dom.window.document;
global.HTMLElement = dom.window.HTMLElement;
global.HTMLElement.prototype.scrollIntoView = () => {};
global.IS_REACT_ACT_ENVIRONMENT = true;
const React = require('react');
const { createRoot } = require('react-dom/client');
const ts = require('typescript');
const cache = {};
function load(relative) {
  if (cache[relative]) return cache[relative].exports;
  const filename = path.join(repo, relative);
  const m = new Module(filename, module);
  m.filename = filename; m.paths = Module._nodeModulePaths(repo); cache[relative] = m;
  const orig = m.require.bind(m);
  m.require = (id) => {
    if (id.endsWith('.css')) return {};
    if (id.startsWith('.')) {
      const base = path.resolve(path.dirname(filename), id).replace(/\.js$/, '');
      const file = ['.tsx', '.ts'].map(ext => base + ext).find(fs.existsSync);
      if (file) return load(path.relative(repo, file));
    }
    return orig(id);
  };
  let source = fs.readFileSync(filename, 'utf8');
  if (relative === 'src/App.tsx') source += '\nexport { MaryCalendarModal, buildPublicScheduleEvents, UpcomingDaysList, EventDetailsModal, ShareModal, FamilyCalendarModal };';
  m._compile(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023, jsx: ts.JsxEmit.ReactJSX } }).outputText, filename);
  return m.exports;
}
const { MaryCalendarModal } = load('src/App.tsx');
const { WeeklyRoutine, EmailStatus } = load('src/FamilyPlanning.tsx');
const root = createRoot(document.getElementById('root'));
const click = async (label) => {
  const button = [...document.querySelectorAll('button')].find(button => button.textContent.includes(label));
  assert(button, `Missing button: ${label}`);
  await React.act(async () => button.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
};
const text = () => document.body.textContent;
const today = new Date();
const localDay = `${today.getFullYear()}${String(today.getMonth() + 1).padStart(2, '0')}${String(today.getDate()).padStart(2, '0')}`;
const event = { id: 'today', title: 'Today appointment', forWho: 'Mary', category: 'appointment', date: localDay + 'T120000', dayLabel: 'Today', time: '12:00', endTime: '13:00', details: '', helpNeeded: 'No help needed' };
(async () => {
  const { ShareModal } = load('src/App.tsx');
  window.history.replaceState({}, '', '/?approve=private-token#family');
  let copied;
  Object.defineProperty(global, 'navigator', { configurable: true, value: { clipboard: { writeText: async value => { copied = value; } } } });
  await React.act(async () => root.render(React.createElement(ShareModal, { onClose: () => {} })));
  assert.equal(document.getElementById('share-team-link').value, 'https://marys-team.vercel.app/');
  await click('Copy link');
  assert.equal(copied, 'https://marys-team.vercel.app/');
  assert(text().includes('Link copied!'));
  navigator.clipboard.writeText = async () => { throw new Error('Clipboard blocked'); };
  await click('Copy link');
  assert(text().includes('Select and copy the link above'));
  assert.equal(document.activeElement.id, 'share-team-link');
  assert.equal(document.activeElement.selectionEnd, copied.length);
  window.history.replaceState({}, '', '/');
  let edited; let added;
  await React.act(async () => root.render(React.createElement(MaryCalendarModal, { events: [event, { ...event, id: 'future', title: 'Future appointment', date: '20991101T120000' }], onClose: () => {}, onEdit: value => edited = value, onAdd: value => added = value })));
  assert(text().includes('Today appointment')); assert(!text().includes('Future appointment'));
  await click('Today appointment'); assert.equal(edited.id, event.id);
  await click('Add appointment on this date'); assert.equal(added.replaceAll('-', ''), event.date.slice(0, 8));
  let retries = 0;
  await React.act(async () => root.render(React.createElement(EmailStatus, { notices: [{ id: 'email1', subject: 'Confirmation', recipient: 'helper@example.com', status: 'bounced', lastError: 'Mailbox not found', createdAt: new Date().toISOString() }], request: async () => { retries++; return {}; }, onRefresh: async () => {} })));
  assert(text().includes('1 need attention')); assert(text().includes('Not delivered')); await click('Retry email'); assert.equal(retries, 1);
  const calls = [];
  await React.act(async () => root.render(React.createElement(WeeklyRoutine, { events: [], templates: [{ id: 'routine', name: 'Saved routine', items: [{}] }], onSaved: async () => {}, request: async body => { calls.push(body); return body.action === 'previewScheduleTemplate' ? { items: [{ ...event, id: 'copy1', exists: false, conflict: false }, { ...event, id: 'copy2', exists: false, conflict: true }] } : { added: 1 }; } })));
  await React.act(async () => { const select = document.getElementById('routine-select'); select.value = 'routine'; select.dispatchEvent(new window.Event('change', { bubbles: true })); });
  await click('Preview week'); assert(text().includes('Overlaps another item')); assert.equal(document.querySelectorAll('input[type="checkbox"]:disabled').length, 1);
  await click('Add 1 items'); assert(calls.some(call => call.action === 'applyScheduleTemplate' && call.selectedIds.length === 1 && call.selectedIds[0] === 'copy1'));
  assert(text().includes('1 items added'));
  // Recurring care, calculated work coverage, and overlapping busy blocks display once.
  const app = load('src/App.tsx');
  const nurse = { ...event, id: 'nurse', title: 'Nurse with Mary', time: '09:00', endTime: '14:00', helper: 'Erica Moriarty', scheduleSource: 'nurse_coverage' };
  const busy = { ...event, id: 'busy', title: 'At Home Appointment', time: '09:30', endTime: '10:30' };
  const care = { ...event, id: 'care', title: 'Spend time with Mary', forWho: 'Family', time: '10:00', endTime: '14:00', helper: 'Erica Moriarty', helpNeeded: 'Spend time with Mary', isCalculatedCoverage: true };
  const meal = { ...event, id: 'meal', title: 'Food drop-off', category: 'company', time: '14:00', endTime: '14:30', proposalType: 'food', helper: 'Meal Helper' };
  const display = app.buildPublicScheduleEvents([nurse, busy, meal], [care]);
  assert.deepEqual(display.map(e => e.id), ['nurse', 'meal']);
  assert.equal(display[0].title, 'Erika with Mary');
  assert.equal(display[0].details, 'Gabby and Stu at work');
  const projected = load('lib/public-schedule.ts').publicSchedule([nurse, busy, care, meal], [], { Stu: true, Gabby: true, Spencer: false }, { Stu: [], Gabby: [], Spencer: [] });
  assert.equal(projected.length, 2);
  assert.equal(projected[0].title, 'Erika with Mary');
  assert.equal(projected[0].details, 'Gabby and Stu at work');
  assert(!JSON.stringify(projected).includes('Moriarty'));
  const ride = { ...busy, id: 'ride', helpNeeded: 'Need a ride' };
  assert(app.buildPublicScheduleEvents([nurse], [ride, { ...ride, helper: 'Driver' }]).some(e => e.id === 'ride'));
  await React.act(async () => root.render(React.createElement(app.UpcomingDaysList, { events: display, daysToShow: 1, onOpen: () => {} })));
  assert.equal([...document.querySelectorAll('strong')].filter(e => e.textContent === 'Erika with Mary').length, 1);
  assert(!/At Home Appointment|Help at home|Unavailable|With Erica/.test(text()));
  await React.act(async () => root.render(React.createElement(app.EventDetailsModal, { event: display[0], organizer: false, availability: [], onClose: () => {} })));
  assert(text().includes('Gabby and Stu at work')); assert(!/Confirmed|Unavailable|No visitors/.test(text()));
  const cocoWalk = { ...event, id: 'coco-walk', forWho: 'Coco', title: 'Walk Coco', helpNeeded: 'Walk Coco', category: 'home', dayLabel: 'Coco walk test date' };
  let addedWalk;
  await React.act(async () => root.render(React.createElement(app.FamilyCalendarModal, {
    events: [cocoWalk], familyInTown: { Stu: true, Gabby: true, Spencer: false },
    familyInTownDates: { Stu: [], Gabby: [], Spencer: [] }, onClose: () => {},
    onAdd: (...args) => { addedWalk = args; },
  })));
  await click('Coco');
  assert(text().includes('Regular walks'));
  assert(!text().includes('Lives with Mary full time'));
  await click('Add repeating walk');
  assert.equal(addedWalk[0], 'Coco');
  assert.equal(addedWalk[2], true);
  // Fundraising is absent before submission, including legacy preference text.
  let failOffer = true;
  const legacyPreferences = 'No drop-ins. Please contribute to the GoFundMe. Bring food when slots are open.';
  window.localStorage.setItem('marys-team-helper-contact', JSON.stringify({ name: 'Test Helper', phone: '6025550100', email: 'helper@example.com' }));
  global.fetch = async (_url, options) => {
    const body = options?.body ? JSON.parse(options.body) : null;
    if (body?.action === 'addAvailabilityBatch') return { ok: !failOffer, json: async () => failOffer ? { error: 'Please try again.' } : { entries: body.entries } };
    return { ok: true, json: async () => ({ events: [cocoWalk], availability: [], organizer: false, visitorPreferences: legacyPreferences }) };
  };
  await React.act(async () => root.render(React.createElement(load('src/App.tsx').default)));
  assert(!/gofundme|contribute/i.test(text()));
  await click('Walk Coco');
  await click('Coco walk test date');
  assert(text().includes('Request a walk with Coco'));
  assert.equal(document.querySelector('#helper-start'), null);
  await click('Cancel');
  await click('Add your availability');
  assert(!/gofundme|contribute/i.test(text()));
  assert.equal(document.querySelectorAll('a[href*="gofundme"]').length, 0);
  await React.act(async () => document.querySelector('.date-picker-grid button').click());
  await React.act(async () => { const select = document.getElementById('available-note'); select.value = 'Practical care and household support'; select.dispatchEvent(new window.Event('change', { bubbles: true })); });
  await React.act(async () => document.querySelector('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })));
  assert(!text().includes('Thank you for sharing your availability'));
  assert.equal(document.querySelectorAll('a[href*="gofundme"]').length, 0);
  failOffer = false;
  await React.act(async () => document.querySelector('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })));
  assert(text().includes('Thank you for sharing your availability'));
  assert(text().includes('The family will email you if they schedule specific help.'));
  assert(text().includes('Alternative help'));
  assert.equal(document.querySelectorAll('a[href*="gofundme"]').length, 1);
  await React.act(async () => root.unmount());
  console.log('PASS: family calendar appointment editing; consolidated public and family care coverage with clean details and retained rides/food; email retry; routine preview; discreet availability thank-you.');
})().catch(error => { console.error(error); process.exitCode = 1; });
