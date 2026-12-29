import assert from 'node:assert/strict';
import test, { afterEach, beforeEach, mock } from 'node:test';
import { JSDOM } from 'jsdom';
import { clubhouseClient } from '../src/api/client.ts';
import { audioEngine } from '../src/audio/audioEngine.ts';
import { cancelTextPrompt, isTextPromptOpen, textPrompt } from '../src/ui/components/textPrompt.ts';
import { FakeMediaRecorder } from './support/fakeRecorder.ts';
import { deferred, room, roomHarness, settle } from './support/roomHarness.ts';

const h = roomHarness();
let doc: Document;
let renames: string[];

const hostRoom = (id: string) => room(id, { users: [{ user_id: 42, name: 'Me', username: 'me', photo_url: null, is_moderator: true }] });

beforeEach(async () => {
  FakeMediaRecorder.install();
  clubhouseClient.getConfig().allowLocalRecording = true;
  renames = [];
  mock.method(clubhouseClient, 'setChannelTitle', async (id: string, title: string) => { renames.push(`${id}:${title}`); return {}; });
  h.join = async (id) => hostRoom(id);
  await h.app.joinRoom('a');
  await settle();
  doc = new JSDOM('<div id="app"><button id="opener" data-action="rename-room"></button></div>').window.document;
  (globalThis as Record<string, unknown>).document = doc;
});
afterEach(async () => {
  cancelTextPrompt();
  await audioEngine.stopRecording();
  await settle();
  off();
});

const input = () => doc.querySelector<HTMLInputElement>('#text-prompt-input')!;
const submit = (value: string) => {
  input().value = value;
  doc.querySelector('#text-prompt form')!.dispatchEvent(new doc.defaultView!.Event('submit', { cancelable: true }));
};
const press = (key: string, extra: object = {}) => h.ui.fire('keydown', { key, code: key, target: doc.body, ...extra });

let off = () => {};

async function record() {
  off = audioEngine.onRecordingEvent((event) => h.app.handleRecordingEvent(event.type === 'stopped' ? { ...event, output: {} } : event));
  h.app.toggleRecording();
  await settle();
  h.app.setupHotkeys();
}

test('the prompt lives outside #app, returns the text and restores focus', async () => {
  const opener = doc.getElementById('opener')!;
  opener.focus();
  const answer = textPrompt({ title: '<b>Title</b>', value: '"><img>' });
  const dialog = doc.getElementById('text-prompt')!;
  assert.equal(dialog.tagName, 'DIALOG');
  assert.equal(dialog.parentElement, doc.body);
  assert.equal(dialog.querySelector('b, img'), null);
  assert.equal(input().value, '"><img>');
  assert.equal(await textPrompt({ title: 'second' }), null);
  submit('hello');
  assert.equal(await answer, 'hello');
  assert.equal(isTextPromptOpen(), false);
  assert.equal(doc.activeElement, opener);
});

test('cancel resolves null and finds a re-rendered opener', async () => {
  doc.getElementById('opener')!.focus();
  const answer = textPrompt({ title: 'Title' });
  doc.getElementById('app')!.innerHTML = '<button id="opener" data-action="rename-room"></button>';
  doc.querySelector<HTMLButtonElement>('[data-prompt="cancel"]')!.click();
  assert.equal(await answer, null);
  assert.equal(doc.activeElement, doc.getElementById('opener'));
});

test('studio shortcuts are ignored while the prompt is open', async () => {
  const calls: string[] = [];
  Object.assign(h.app, {
    toggleMute: () => calls.push('mute'),
    toggleRecording: () => calls.push('rec'),
    saveClip: async () => { calls.push('clip'); },
    goBack: () => calls.push('back'),
  });
  h.app.setupHotkeys();
  void textPrompt({ title: 'Title' });
  for (const key of ['Space', 'r', 'c', 'Escape']) press(key);
  assert.deepEqual(calls, []);
  cancelTextPrompt();
  press('Escape');
  assert.deepEqual(calls, ['back']);
});

test('a chapter keeps the time of the key press', async () => {
  await record();
  let seconds = 12;
  mock.method(audioEngine, 'getRecordingSeconds', () => seconds);
  press('t', { ctrlKey: true });
  seconds = 30;
  submit(' Intro talk ');
  await settle();
  assert.deepEqual(h.app.recordingChapters, [{ atSec: 12, title: 'Intro talk' }]);
});

test('ending the recording closes the chapter prompt', async () => {
  await record();
  press('t', { ctrlKey: true });
  assert.equal(isTextPromptOpen(), true);
  await audioEngine.stopRecording();
  await settle();
  assert.equal(isTextPromptOpen(), false);
  assert.deepEqual(h.app.recordingChapters, []);
});

test('renaming the room sends the new title', async () => {
  const done = h.app.renameRoom();
  assert.equal(input().value, 'Room a');
  submit('New');
  await done;
  assert.deepEqual(renames, ['a:New']);
  assert.equal(h.app.currentChannel?.topic, 'New');
});

test('a rename is dropped when the room changed meanwhile', async () => {
  const done = h.app.renameRoom();
  await h.app.joinRoom('b');
  submit('New');
  await done;
  assert.deepEqual(renames, []);

  const gate = deferred<object>();
  (clubhouseClient.setChannelTitle as any).mock.mockImplementation(() => gate.promise);
  const late = h.app.renameRoom();
  submit('Late');
  await settle();
  await h.app.joinRoom('c');
  gate.resolve({});
  await late;
  assert.equal(h.app.currentChannel?.topic, 'Room c');
});

test('renaming a conversation uses the prompt', async () => {
  const seen: string[] = [];
  Object.assign(h.app, {
    conversations: [{ conversation_id: 'c1', title: 'Old', can_delete: true }],
    renameConversation: async (id: string, title: string) => { seen.push(`${id}:${title}`); },
  });
  h.app.runThreadPermission('c1', 'rename');
  assert.equal(input().value, 'Old');
  submit(' Fresh ');
  await settle();
  assert.deepEqual(seen, ['c1:Fresh']);
});
