import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const script = readFileSync(new URL('../script.js', import.meta.url), 'utf8');
const worker = readFileSync(new URL('../worker/index.ts', import.meta.url), 'utf8');
const helpers = script.slice(script.indexOf('function imageFileLabel('), script.indexOf('function getMentee('));
const client = vm.createContext({});
vm.runInContext(helpers, client);
const server = vm.createContext({});
vm.runInContext(ts.transpile(worker.slice(worker.indexOf('function validateImageFiles('), worker.indexOf('async function saveCertification('))), server);
const file = (size, type = 'image/png') => ({ name: 'image (1).png', size, type });
const limit = 10 * 1024 * 1024;

for (const [name, validate] of [['client', client.imageValidationMessage], ['server', server.validateImageFiles]]) {
  test(`${name}: accepts 10MB, rejects one byte over with filename and remedy`, () => {
    assert.equal(validate([file(limit)]), '');
    assert.match(validate([file(limit + 1)]), /image \(1\).png.*10MB/);
    assert.match(validate([file(10508471)]), /10.02MB/);
    assert.match(validate([file(10508471)]), /교체/);
  });
  test(`${name}: validates image type and count`, () => {
    assert.equal(validate(Array(8).fill(file(1))), '');
    assert.match(validate(Array(9).fill(file(1))), /8장/);
    assert.match(validate([file(1, 'text/plain')]), /이미지 파일/);
  });
}
test('client: existing images count toward the limit', () => {
  assert.match(client.imageValidationMessage([file(1)], 8), /8장/);
});

test('modal error stays inside the dialog without a dismissal timer', () => {
  let scrolled = false;
  const notice = { hidden: true, textContent: '', scrollIntoView() { scrolled = true; } };
  const dialog = {};
  const context = vm.createContext({
    toastTimer: null,
    clearTimeout() {},
    setTimeout() { assert.fail('Modal errors must remain visible'); },
    toast: { classList: { remove() {} } },
    $(selector) { return selector === 'dialog[open]' ? dialog : notice; },
  });
  vm.runInContext(script.slice(script.indexOf('function showToast('), script.indexOf('function clearDialogNotice(')), context);
  context.showToast('image.png: 10MB 초과');
  assert.equal(notice.hidden, false);
  assert.equal(notice.textContent, 'image.png: 10MB 초과');
  assert.equal(scrolled, true);
});

for (const kind of ['certification', 'my-certification']) {
  for (const failure of ['oversize', 'server', 'offline']) {
    test(`${kind}: ${failure} preserves text/files and keeps the form open`, async () => {
      const mine = kind === 'my-certification';
      const prefix = mine ? 'my-cert' : 'cert';
      const fields = new Map();
      const value = (key) => key.endsWith('-id') ? '' : key.endsWith('-step') ? '7' : 'test content';
      const files = [file(failure === 'oversize' ? limit + 1 : 100)];
      let message = '';
      let calls = 0;
      const context = vm.createContext({
        $(key) { if (!fields.has(key)) fields.set(key, { value: value(key), disabled: false, textContent: '' }); return fields.get(key); },
        getCertification() {}, uid() { return 'test-post'; },
        state: { certifications: [], myCertifications: [] },
        remoteStorageReady: failure !== 'offline',
        selectedCertificationFiles: files, selectedMyCertificationFiles: files,
        removedCertificationImageIds: [], removedMyCertificationImageIds: [],
        clearDialogNotice() {},
        imageValidationMessage: client.imageValidationMessage,
        showToast(text) { message = text; },
        async uploadCertificationRecord() { calls++; throw new Error('테스트 서버 오류'); },
        async uploadMyCertificationRecord() { calls++; throw new Error('테스트 서버 오류'); },
        remoteMyCertificationToLocal(record) { return record; },
        closeDialog() { assert.fail('Failed saves must not close the dialog'); },
        saveState() { assert.fail('Failed saves must not be reported as saved'); },
      });
      const start = mine ? 'async function handleMyCertificationSubmit(' : 'async function handleCertificationSubmit(';
      const end = mine ? 'async function deleteMyCertification(' : 'async function handleMyCertificationSubmit(';
      vm.runInContext(script.slice(script.indexOf(start), script.indexOf(end)), context);
      await context[mine ? 'handleMyCertificationSubmit' : 'handleCertificationSubmit']({ preventDefault() {} });
      assert.ok(message);
      assert.equal(calls, failure === 'server' ? 1 : 0);
      assert.equal(context[mine ? 'selectedMyCertificationFiles' : 'selectedCertificationFiles'], files);
      assert.equal(fields.get(`#${prefix}-content`).value, 'test content');
      assert.equal(fields.get(`#${kind}-form button[type='submit']`).disabled, false);
    });
  }
}
