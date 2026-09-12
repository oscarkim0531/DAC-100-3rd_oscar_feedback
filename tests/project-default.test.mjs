import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../script.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const projects = [...html.matchAll(/class="project-card[^>]+data-project="(\d+)" data-start="([^"]+)" data-end="([^"]+)"/g)]
  .map(([, number, start, end]) => [number, { number, start, end }]);

function setup(today) {
  const fields = new Map();
  const field = (id) => {
    if (!fields.has(id)) fields.set(id, { value: '', max: '', setAttribute() {} });
    return fields.get(id);
  };
  let shown = 0;
  let reset = 0;
  let populatedFor;
  const context = vm.createContext({
    projectData: new Map(projects),
    localISO: () => today,
    isBetween: (date, start, end) => date >= start && date <= end,
    state: { mentees: [{}] },
    $(selector) {
      if (selector === '#certification-dialog') return { showModal() { shown++; } };
      if (selector === 'form') return { reset() { reset++; field('#cert-project').value = '1'; } };
      return field(selector);
    },
    clearDialogNotice() {}, setTimeout() {},
    selectedCertificationFiles: [], removedCertificationImageIds: [],
    renderCertificationImagePreviews() {}, renderExistingCertificationImages() {},
    populateCertificationMenteeSelect() { populatedFor = field('#cert-project').value; },
  });
  vm.runInContext(source.slice(source.indexOf('function operationalProjectNumber('), source.indexOf('function setOperationalProjectDefaults(')), context);
  vm.runInContext(source.slice(source.indexOf('function openDialog('), source.indexOf('function closeDialog(')), context);
  return { context, field, stats: () => ({ shown, reset, populatedFor }) };
}

for (const [date, project] of [
  ['2026-08-12', '1'], ['2026-08-27', '1'], ['2026-08-28', '2'],
  ['2026-09-03', '2'], ['2026-09-11', '2'], ['2026-09-12', '3'],
  ['2026-10-01', '4'], ['2026-10-16', '5'], ['2026-11-02', '6'],
  ['2026-11-17', '7'], ['2026-11-27', '7'],
]) {
  test(`new certification on ${date} defaults to project ${project}`, () => {
    const { context, field, stats } = setup(date);
    context.openDialog('certification-dialog');
    assert.equal(field('#cert-project').value, project);
    assert.equal(field('#cert-date').value, date);
    assert.equal(field('#cert-step').max, project === '7' ? '10' : '15');
    assert.equal(stats().populatedFor, project);
    assert.equal(stats().shown, 1);
  });
}

test('editing an earlier certification preserves its project, date and step', () => {
  const { context, field, stats } = setup('2026-09-03');
  field('#cert-project').value = '1';
  field('#cert-date').value = '2026-08-20';
  field('#cert-step').value = '8';
  context.openDialog('certification-dialog', { preserveForm: true });
  assert.equal(field('#cert-project').value, '1');
  assert.equal(field('#cert-date').value, '2026-08-20');
  assert.equal(field('#cert-step').value, '8');
  assert.equal(stats().reset, 0);
});

test('each new dialog recalculates the default instead of retaining a manual selection', () => {
  const { context, field } = setup('2026-09-03');
  context.openDialog('certification-dialog');
  field('#cert-project').value = '1';
  context.openDialog('certification-dialog');
  assert.equal(field('#cert-project').value, '2');
});

test('project 3 assignment seed keeps the confirmed Korean alphabetical order', () => {
  const project3 = html.match(/<div data-project="3">([\s\S]*?)<\/div>/)?.[1] || '';
  const nicknames = [...project3.matchAll(/<span[^>]*>([^<]+)<\/span>/g)].map(([, nickname]) => nickname.trim());
  assert.deepEqual(nicknames, ['권과장', '늘이', '도톨', '떠기', '썽', '아니주', '이나리', '최자인', '판다', '피넛']);
});
