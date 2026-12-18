// Where an iPhone hides "Add to Home Screen", and when the game should say nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { iosInstallSteps } from '../../js/model/install.js';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const SAFARI = IPHONE + ' Version/18.1 Mobile/15E148 Safari/604.1';
const CHROME = IPHONE + ' CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1';
const FIREFOX = IPHONE + ' FxiOS/133.0 Mobile/15E148 Safari/605.1.15';
const phone = (userAgent, extra = {}) => ({ userAgent, platform: 'iPhone', maxTouchPoints: 5, standalone: false, framed: false, ...extra });

test('an iPhone is told where its own browser keeps Add to Home Screen', () => {
  const chrome = iosInstallSteps(phone(CHROME));
  assert.equal(chrome.browser, 'Chrome');
  assert.match(chrome.steps[0], /address bar/);
  assert.match(chrome.steps[1], /Add to Home Screen/);
  assert.match(chrome.note, /Safari/, 'with the way out if Chrome does not offer it');
  const safari = iosInstallSteps(phone(SAFARI));
  assert.equal(safari.browser, 'Safari');
  assert.match(safari.steps[1], /Add to Home Screen/);
  assert.equal(safari.note, '');
  assert.equal(iosInstallSteps(phone(FIREFOX)).browser, 'this browser');
  for (const help of [chrome, safari]) assert.equal(help.steps.length, 3);
});

test('an iPad that calls itself a Mac still counts, a real Mac does not', () => {
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15';
  assert.ok(iosInstallSteps({ userAgent: mac, platform: 'MacIntel', maxTouchPoints: 5, standalone: false, framed: false }));
  assert.equal(iosInstallSteps({ userAgent: mac, platform: 'MacIntel', maxTouchPoints: 0, standalone: false, framed: false }), null);
});

test('nothing to say once installed, inside another page, or anywhere that is not an iPhone', () => {
  assert.equal(iosInstallSteps(phone(CHROME, { standalone: true })), null);
  assert.equal(iosInstallSteps(phone(CHROME, { framed: true })), null);
  assert.equal(iosInstallSteps({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36', platform: 'Linux armv81', maxTouchPoints: 5, standalone: false, framed: false }), null);
  assert.equal(iosInstallSteps({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0', platform: 'Win32', maxTouchPoints: 0, standalone: false, framed: false }), null);
  assert.equal(iosInstallSteps({}), null);
});
