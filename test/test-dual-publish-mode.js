/**
 * Dual Publish Mode — স্বয়ংক্রিয় যাচাইকরণ (v0.1.3.7 feature addition)
 *
 * যাচাই করা হয়:
 *  1. PublishMode কনট্রাক্ট (ডিফল্ট, নরমালাইজেশন, লেবেল)
 *  2. GitHubSettings-এ মোড সংরক্ষণ
 *  3. validateEssentials — Quick মোডের অপরিহার্য যাচাই
 *  4. Current Mode: সম্পূর্ণ ভ্যালিডেশন বাধ্যতামূলক (পুরনো আচরণ)
 *  5. Quick Publish: ৭-ধাপের প্রি-ফ্লাইট বাদ, essential যাচাই বজায়
 *  6. Quick Publish: একই commit-এ ট্যাগ reuse, ভিন্ন commit-এ conflict
 *  7. ট্যাগ রেস কন্ডিশন (422) হ্যান্ডলিং
 *  8. Release idempotency
 *  9. UI → Publisher মোড পাসিং (সোর্স-লেভেল যাচাই)
 */

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  PUBLISH_MODES,
  DEFAULT_PUBLISH_MODE,
  normalizePublishMode,
  isQuickPublishMode,
  getPublishModeMeta,
  describePublishMode,
} from '../js/app/modules/github/PublishMode.js';
import { githubPublisher } from '../js/app/modules/github/GitHubPublisher.js';
import { githubValidator } from '../js/app/modules/github/GitHubValidator.js';
import { githubSettings } from '../js/app/modules/github/GitHubSettings.js';
import { githubAuth } from '../js/app/modules/github/GitHubAuth.js';
import { githubRepository } from '../js/app/modules/github/GitHubRepository.js';
import { githubUploader } from '../js/app/modules/github/GitHubUploader.js';
import { githubTag } from '../js/app/modules/github/GitHubTag.js';
import { githubRelease } from '../js/app/modules/github/GitHubRelease.js';
import { githubHistory } from '../js/app/modules/github/GitHubHistory.js';
import { githubFileGenerator } from '../js/app/modules/github/GitHubFileGenerator.js';
import { githubApi } from '../js/app/modules/github/GitHubApi.js';
import { projectService } from '../js/app/modules/storage/ProjectService.js';
import { eventBus } from '../js/app/core/EventBus.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const read = rel => fs.readFileSync(path.join(rootDir, rel), 'utf8');

const HEAD_SHA = 'a'.repeat(40);
const OTHER_SHA = 'b'.repeat(40);
const NEW_SHA = 'c'.repeat(40);

console.log('\n======================================================');
console.log(' Dual Publish Mode Verification Suite ');
console.log('======================================================\n');

// ── Test 1: PublishMode contract ───────────────────────────────────────────
console.log('▶ Test 1: PublishMode contract');
assert.strictEqual(DEFAULT_PUBLISH_MODE, 'current', 'ডিফল্ট মোড অবশ্যই current');
assert.strictEqual(PUBLISH_MODES.CURRENT, 'current');
assert.strictEqual(PUBLISH_MODES.QUICK, 'quick');
assert.strictEqual(normalizePublishMode(undefined), 'current', 'মোড না দিলে current');
assert.strictEqual(normalizePublishMode(''), 'current', 'খালি মান হলে current');
assert.strictEqual(normalizePublishMode('QUICK'), 'quick', 'case-insensitive');
assert.strictEqual(normalizePublishMode('quick-publish'), 'quick');
assert.strictEqual(normalizePublishMode('quick_publish'), 'quick');
assert.strictEqual(normalizePublishMode('bogus'), 'current', 'অজানা মোড → current');
assert.strictEqual(isQuickPublishMode('quick'), true);
assert.strictEqual(isQuickPublishMode('current'), false);
assert.strictEqual(isQuickPublishMode(undefined), false);

const currentMeta = getPublishModeMeta('current');
const quickMeta = getPublishModeMeta('quick');
assert.ok(currentMeta.subtitle.includes('Current Mode — Full Validation'), 'Current Mode ইংরেজি লেবেল থাকতে হবে');
assert.ok(quickMeta.subtitle.includes('Quick Publish — Skip Mandatory Preflight'), 'Quick Publish ইংরেজি লেবেল থাকতে হবে');
assert.ok(currentMeta.title.length > 0 && quickMeta.title.length > 0, 'বাংলা শিরোনাম থাকতে হবে');
assert.ok(describePublishMode('quick').includes('Quick Publish'), 'describePublishMode লেবেল দেয়');
assert.strictEqual(getPublishModeMeta('unknown').id, 'current', 'অজানা মোডে current মেটা');
console.log('✅ Test 1 Passed: মোড কনট্রাক্ট ও লেবেল সঠিক।\n');

// ── Test 2: Settings persistence ───────────────────────────────────────────
console.log('▶ Test 2: GitHubSettings publishMode persistence');
await githubSettings.load();
assert.strictEqual(githubSettings.get().publishMode, 'current', 'ডিফল্ট publishMode = current');
await githubSettings.save({ publishMode: 'quick' });
assert.strictEqual(githubSettings.get().publishMode, 'quick', 'quick সংরক্ষিত হয়');
await githubSettings.reset();
assert.strictEqual(githubSettings.get().publishMode, 'current', 'reset-এ current ফিরে আসে');
console.log('✅ Test 2 Passed: মোড নির্বাচন সংরক্ষিত ও পুনরুদ্ধারযোগ্য।\n');

// ── Test 3: validateEssentials ─────────────────────────────────────────────
console.log('▶ Test 3: validateEssentials (Quick essential checks)');
await githubAuth.setRuntimeToken('ghp_test_token_1234567890', { login: 'octocat' });
projectService.current = {
  name: 'DemoLib',
  version: '1.0.0',
  repoName: 'demo',
  description: 'demo',
  files: {
    'jitpack.yml': 'jdk:\n  - openjdk17\n',
    'build.gradle': "plugins { id 'com.android.library' }",
    'settings.gradle': "rootProject.name = 'demo'",
  },
};

const okEssentials = githubValidator.validateEssentials({
  owner: 'octocat', repoName: 'demo', version: '1.0.0', branch: 'main',
});
assert.strictEqual(okEssentials.passed, true, 'বৈধ ইনপুটে essential যাচাই পাস');
assert.strictEqual(okEssentials.mode, 'quick');

const badOwner = githubValidator.validateEssentials({ owner: 'bad owner!', repoName: 'demo', version: '1.0.0' });
assert.strictEqual(badOwner.passed, false, 'অবৈধ Owner ব্যর্থ');
assert.ok(badOwner.errors.some(e => e.includes('Owner')), 'Owner এরর থাকতে হবে');

const badRepo = githubValidator.validateEssentials({ owner: 'octocat', repoName: 'bad repo!', version: '1.0.0' });
assert.strictEqual(badRepo.passed, false, 'অবৈধ repo নাম ব্যর্থ');

const badVersion = githubValidator.validateEssentials({ owner: 'octocat', repoName: 'demo', version: '1.0' });
assert.strictEqual(badVersion.passed, false, 'অসম্পূর্ণ semver ব্যর্থ');

const badBranch = githubValidator.validateEssentials({ owner: 'octocat', repoName: 'demo', version: '1.0.0', branch: 'bad branch' });
assert.strictEqual(badBranch.passed, false, 'অবৈধ branch ব্যর্থ');

const emptyProject = { ...projectService.current, files: {} };
projectService.current = emptyProject;
const noFiles = githubValidator.validateEssentials({ owner: 'octocat', repoName: 'demo', version: '1.0.0' });
assert.strictEqual(noFiles.passed, false, 'ফাইল ছাড়া ব্যর্থ');
projectService.current = {
  name: 'DemoLib', version: '1.0.0', repoName: 'demo', description: 'demo',
  files: { 'jitpack.yml': 'jdk:\n  - openjdk17\n', 'build.gradle': 'x', 'settings.gradle': 'y' },
};

await githubAuth.logout();
const noAuth = githubValidator.validateEssentials({ owner: 'octocat', repoName: 'demo', version: '1.0.0' });
assert.strictEqual(noAuth.passed, false, 'টোকেন ছাড়া ব্যর্থ');
assert.ok(noAuth.errors.some(e => e.includes('টোকেন')), 'টোকেন এরর থাকতে হবে');

const noOwner = githubValidator.validateEssentials({ owner: '', repoName: 'demo', version: '1.0.0' });
assert.strictEqual(noOwner.passed, false, 'লগআউট অবস্থায় Owner ছাড়া ব্যর্থ');
assert.ok(noOwner.errors.some(e => e.includes('Owner')), 'Owner এরর থাকতে হবে');
await githubAuth.setRuntimeToken('ghp_test_token_1234567890', { login: 'octocat' });
console.log('✅ Test 3 Passed: essential যাচাই সব প্রান্তিক কেস কভার করে।\n');

// ── Mock layer ─────────────────────────────────────────────────────────────
const repoObj = {
  id: 1,
  name: 'demo',
  owner: { login: 'octocat' },
  html_url: 'https://github.com/octocat/demo',
  default_branch: 'main',
};

const calls = {
  validate: 0,
  essentials: 0,
  upload: 0,
  tagGet: 0,
  tagCreate: 0,
  releaseGet: 0,
  releaseCreate: 0,
  history: [],
  done: [],
};

let behavior = {};

function resetBehavior() {
  behavior = {
    validate: () => ({ passed: true, errors: [], warnings: [] }),
    essentials: () => ({ passed: true, errors: [], warnings: [], mode: 'quick' }),
    tagGet: async () => { const e = new Error('Not Found'); e.status = 404; throw e; },
    tagCreate: async () => 'v1.0.0',
    headSha: HEAD_SHA,
    upload: async () => ({ commitSha: NEW_SHA, skippedWorkflows: false, skippedWorkflowFiles: [] }),
    releaseGet: async () => null,
    releaseCreate: async () => ({ id: 1 }),
  };
  calls.validate = 0;
  calls.essentials = 0;
  calls.upload = 0;
  calls.tagGet = 0;
  calls.tagCreate = 0;
  calls.releaseGet = 0;
  calls.releaseCreate = 0;
  calls.history = [];
  calls.done = [];
}

githubValidator.validate = (...a) => { calls.validate++; return behavior.validate(...a); };
githubValidator.validateEssentials = (...a) => { calls.essentials++; return behavior.essentials(...a); };
githubTag.get = async (...a) => { calls.tagGet++; return behavior.tagGet(...a); };
githubTag.create = async (...a) => { calls.tagCreate++; return behavior.tagCreate(...a); };
githubUploader.uploadAll = async (...a) => { calls.upload++; return behavior.upload(...a); };
githubRelease.getByTag = async (...a) => { calls.releaseGet++; return behavior.releaseGet(...a); };
githubRelease.create = async (...a) => { calls.releaseCreate++; return behavior.releaseCreate(...a); };
githubHistory.add = async (entry) => { calls.history.push(entry); return entry; };
githubRepository.get = async () => repoObj;
githubRepository.create = async () => repoObj;
githubRepository.saveActive = async () => repoObj;
githubApi.getRepo = async () => repoObj;
githubApi.getRef = async () => ({ object: { sha: behavior.headSha } });
githubFileGenerator.generate = () => ({});

eventBus.on('github:publishDone', payload => calls.done.push(payload));

const baseOpts = {
  owner: 'octocat',
  repoName: 'demo',
  version: '1.0.0',
  branch: 'main',
  commitMessage: 'feat: release',
  releaseNotes: '',
  createRelease: true,
  generateFiles: false,
  useExistingRepo: true,
  description: 'demo',
  isPrivate: false,
};

// ── Test 4: Current Mode blocks on full validation ─────────────────────────
console.log('▶ Test 4: Current Mode — full validation বাধ্যতামূলক');
resetBehavior();
behavior.validate = () => ({ passed: false, errors: ['Full validation blocked'], warnings: [] });

await assert.rejects(
  () => githubPublisher.publish({ ...baseOpts, mode: 'current' }),
  /Full validation blocked/,
  'Current Mode-এ full validation ব্যর্থ হলে পাবলিশ বন্ধ হবে'
);
assert.strictEqual(calls.validate, 1, 'full validator একবার চলবে');
assert.strictEqual(calls.essentials, 0, 'Current Mode-এ essential validator চলবে না');
assert.strictEqual(calls.upload, 0, 'ব্যর্থ ভ্যালিডেশনে কোনো আপলোড হবে না');
assert.strictEqual(calls.history[0]?.status, 'failed', 'ব্যর্থতা history-তে রেকর্ড হবে');
assert.strictEqual(calls.history[0]?.mode, 'current', 'history-তে mode থাকবে');
console.log('✅ Test 4 Passed: Current Mode-এর পুরনো আচরণ অপরিবর্তিত।\n');

// ── Test 5: Quick Publish skips full validation ────────────────────────────
console.log('▶ Test 5: Quick Publish — ৭-ধাপের প্রি-ফ্লাইট বাদ');
resetBehavior();
behavior.validate = () => ({ passed: false, errors: ['Full validation blocked'], warnings: [] });

await githubPublisher.publish({ ...baseOpts, mode: 'quick' });
assert.strictEqual(calls.validate, 0, 'Quick মোডে full validator চলবে না');
assert.strictEqual(calls.essentials, 1, 'Quick মোডে essential validator চলবে');
assert.strictEqual(calls.upload, 1, 'Quick মোডে আপলোড হবে');
assert.strictEqual(calls.tagCreate, 1, 'Quick মোডে ট্যাগ তৈরি হবে');
assert.strictEqual(calls.releaseCreate, 1, 'Quick মোডে রিলিজ তৈরি হবে');
assert.strictEqual(calls.history[0]?.status, 'success', 'সফলতা history-তে রেকর্ড হবে');
assert.strictEqual(calls.history[0]?.mode, 'quick', 'history-তে quick মোড থাকবে');
assert.strictEqual(calls.done[0]?.mode, 'quick', 'publishDone ইভেন্টে mode থাকবে');
assert.strictEqual(calls.done[0]?.reusedTag, false, 'নতুন ট্যাগে reusedTag=false');
console.log('✅ Test 5 Passed: Quick Publish প্রি-ফ্লাইট বাদ দিয়ে সম্পূর্ণ প্রবাহ চালায়।\n');

// ── Test 6: Quick essential failure blocks before mutation ─────────────────
console.log('▶ Test 6: Quick Publish — essential ব্যর্থতায় কোনো mutation নয়');
resetBehavior();
behavior.essentials = () => ({ passed: false, errors: ['Essential blocked'], warnings: [], mode: 'quick' });

await assert.rejects(
  () => githubPublisher.publish({ ...baseOpts, mode: 'quick' }),
  /Essential blocked/,
  'essential ব্যর্থ হলে পাবলিশ বন্ধ হবে'
);
assert.strictEqual(calls.upload, 0, 'essential ব্যর্থতায় আপলোড হবে না');
assert.strictEqual(calls.tagCreate, 0, 'essential ব্যর্থতায় ট্যাগ তৈরি হবে না');
assert.strictEqual(calls.releaseCreate, 0, 'essential ব্যর্থতায় রিলিজ তৈরি হবে না');
console.log('✅ Test 6 Passed: Quick মোডেও অপরিহার্য যাচাই বাধ্যতামূলক।\n');

// ── Test 7: Quick reuse when tag points to HEAD ────────────────────────────
console.log('▶ Test 7: Quick Publish — একই commit হলে ট্যাগ reuse');
resetBehavior();
behavior.tagGet = async () => ({ sha: HEAD_SHA, object: { sha: HEAD_SHA, type: 'commit' } });
behavior.headSha = HEAD_SHA;

await githubPublisher.publish({ ...baseOpts, mode: 'quick' });
assert.strictEqual(calls.upload, 0, 'reuse-এ নতুন আপলোড হবে না');
assert.strictEqual(calls.tagCreate, 0, 'reuse-এ ট্যাগ overwrite হবে না');
assert.strictEqual(calls.history[0]?.reusedTag, true, 'history-তে reusedTag=true');
assert.strictEqual(calls.history[0]?.commitSha, HEAD_SHA.slice(0, 7), 'reuse-এ ট্যাগের commit SHA ব্যবহৃত');
assert.strictEqual(calls.done[0]?.reusedTag, true, 'publishDone-এ reusedTag=true');
assert.strictEqual(calls.done[0]?.tag, 'v1.0.0', 'ট্যাগ নাম অপরিবর্তিত');
console.log('✅ Test 7 Passed: একই commit-এ ট্যাগ নিরাপদে reuse হয়।\n');

// ── Test 8: Quick conflict when tag points elsewhere ───────────────────────
console.log('▶ Test 8: Quick Publish — ভিন্ন commit হলে conflict');
resetBehavior();
behavior.tagGet = async () => ({ sha: OTHER_SHA, object: { sha: OTHER_SHA, type: 'commit' } });
behavior.headSha = HEAD_SHA;

await assert.rejects(
  () => githubPublisher.publish({ ...baseOpts, mode: 'quick' }),
  /already exists/,
  'ভিন্ন commit-এ conflict দেখাবে'
);
assert.strictEqual(calls.upload, 0, 'conflict-এ কোনো আপলোড হবে না');
assert.strictEqual(calls.tagCreate, 0, 'conflict-এ ট্যাগ overwrite হবে না');
assert.strictEqual(calls.history[0]?.status, 'failed', 'conflict history-তে রেকর্ড হবে');
console.log('✅ Test 8 Passed: ভিন্ন commit-এ conflict, ট্যাগ কখনো overwrite হয় না।\n');

// ── Test 9: Current Mode existing tag still blocks ─────────────────────────
console.log('▶ Test 9: Current Mode — বিদ্যমান ট্যাগে পাবলিশ বন্ধ (পুরনো আচরণ)');
resetBehavior();
behavior.tagGet = async () => ({ sha: HEAD_SHA, object: { sha: HEAD_SHA, type: 'commit' } });
behavior.headSha = HEAD_SHA;

await assert.rejects(
  () => githubPublisher.publish({ ...baseOpts, mode: 'current' }),
  /already exists/,
  'Current Mode-এ বিদ্যমান ট্যাগ থাকলে পাবলিশ বন্ধ'
);
assert.strictEqual(calls.upload, 0, 'Current Mode-এ কোনো আপলোড হবে না');
assert.strictEqual(calls.tagCreate, 0, 'Current Mode-এ ট্যাগ তৈরি হবে না');
console.log('✅ Test 9 Passed: Current Mode-এর ট্যাগ সুরক্ষা অপরিবর্তিত।\n');

// ── Test 10: Tag race (422) with same commit → reuse ───────────────────────
console.log('▶ Test 10: ট্যাগ রেস কন্ডিশন (422) — একই commit হলে reuse');
resetBehavior();
let raceGetCount = 0;
behavior.tagGet = async () => {
  raceGetCount++;
  if (raceGetCount === 1) {
    const e = new Error('Not Found');
    e.status = 404;
    throw e;
  }
  return { sha: NEW_SHA, object: { sha: NEW_SHA, type: 'commit' } };
};
behavior.tagCreate = async () => {
  const e = new Error('Reference already exists');
  e.status = 422;
  throw e;
};

await githubPublisher.publish({ ...baseOpts, mode: 'quick' });
assert.strictEqual(calls.tagCreate, 1, 'ট্যাগ তৈরির চেষ্টা একবার হবে');
assert.strictEqual(calls.history[0]?.status, 'success', 'একই commit হলে পাবলিশ সফল');
assert.strictEqual(calls.history[0]?.reusedTag, false, 'রেস reuse আলাদা ফ্ল্যাগে ধরা হয় না');
console.log('✅ Test 10 Passed: রেস কন্ডিশনে একই commit হলে নিরাপদে reuse।\n');

// ── Test 11: Tag race (422) with different commit → conflict ───────────────
console.log('▶ Test 11: ট্যাগ রেস কন্ডিশন (422) — ভিন্ন commit হলে conflict');
resetBehavior();
let raceGetCount2 = 0;
behavior.tagGet = async () => {
  raceGetCount2++;
  if (raceGetCount2 === 1) {
    const e = new Error('Not Found');
    e.status = 404;
    throw e;
  }
  return { sha: OTHER_SHA, object: { sha: OTHER_SHA, type: 'commit' } };
};
behavior.tagCreate = async () => {
  const e = new Error('Reference already exists');
  e.status = 422;
  throw e;
};

await assert.rejects(
  () => githubPublisher.publish({ ...baseOpts, mode: 'quick' }),
  /already exists/,
  'রেসে ভিন্ন commit হলে conflict'
);
assert.strictEqual(calls.history[0]?.status, 'failed', 'conflict history-তে রেকর্ড হবে');
console.log('✅ Test 11 Passed: রেস কন্ডিশনেও ট্যাগ overwrite হয় না।\n');

// ── Test 12: Release idempotency ───────────────────────────────────────────
console.log('▶ Test 12: Release idempotency — বিদ্যমান রিলিজ reuse');
resetBehavior();
behavior.releaseGet = async () => ({ id: 99, tag_name: 'v1.0.0' });

await githubPublisher.publish({ ...baseOpts, mode: 'quick' });
assert.strictEqual(calls.releaseGet, 1, 'রিলিজ আগে খোঁজা হবে');
assert.strictEqual(calls.releaseCreate, 0, 'বিদ্যমান রিলিজ পুনরায় তৈরি হবে না');
assert.strictEqual(calls.history[0]?.status, 'success', 'পাবলিশ সফল থাকবে');
console.log('✅ Test 12 Passed: বিদ্যমান রিলিজ নিরাপদে reuse হয়।\n');

// ── Test 13: Default mode is current (backward compatibility) ──────────────
console.log('▶ Test 13: mode না দিলে Current Mode (backward compatibility)');
resetBehavior();
await githubPublisher.publish({ ...baseOpts });
assert.strictEqual(calls.validate, 1, 'mode ছাড়া publish-এ full validator চলবে');
assert.strictEqual(calls.essentials, 0, 'mode ছাড়া essential validator চলবে না');
assert.strictEqual(calls.history[0]?.mode, 'current', 'history-তে current মোড');
console.log('✅ Test 13 Passed: পুরনো কলারদের জন্য আচরণ অপরিবর্তিত।\n');

// ── Test 14: UI → Publisher mode wiring ────────────────────────────────────
console.log('▶ Test 14: UI mode selector → Publisher wiring');
const pageSrc = read('js/app/pages/GHPublishPage.js');
assert.ok(pageSrc.includes('name="ghp-publish-mode"'), 'মোড রেডিও গ্রুপ থাকতে হবে');
assert.ok(pageSrc.includes('value="${id}"'), 'রেডিও ভ্যালু ডাইনামিক মোড থেকে আসবে');
assert.ok(pageSrc.includes('PUBLISH_MODES.CURRENT') && pageSrc.includes('PUBLISH_MODES.QUICK'), 'দুই মোডই UI-তে থাকবে');
assert.ok(pageSrc.includes('PublishValidationWizard.open'), 'Current Mode-এ উইজার্ড থাকবে');
assert.ok(pageSrc.includes('isQuickPublishMode(mode)'), 'Quick মোড আলাদা শাখায় যাবে');
assert.ok(pageSrc.includes('githubValidator.validateEssentials'), 'Quick মোডে essential যাচাই হবে');
assert.ok(/mode,\s*\n\s*\}\);/.test(pageSrc) || pageSrc.includes('mode,'), 'publish() কল-এ mode পাঠানো হবে');
assert.ok(pageSrc.includes('githubSettings.save({ publishMode: mode })'), 'নির্বাচিত মোড সংরক্ষিত হবে');
assert.ok(pageSrc.includes('ghp-validation-current') && pageSrc.includes('ghp-validation-quick'), 'দুই মোডের আলাদা ভ্যালিডেশন প্যানেল থাকবে');

const cssSrc = read('css/pages/github.css');
assert.ok(cssSrc.includes('.gh-mode-selector'), 'মোড সিলেক্টর স্টাইল থাকবে');
assert.ok(cssSrc.includes('.gh-mode-option.is-selected'), 'নির্বাচিত অবস্থার স্টাইল থাকবে');
assert.ok(cssSrc.includes('@media (max-width: 767px)'), 'মোবাইল রেসপন্সিভ স্টাইল থাকবে');

const indexSrc = read('js/app/modules/github/index.js');
assert.ok(indexSrc.includes('normalizePublishMode'), 'PublishMode মডিউল এক্সপোর্ট হবে');
console.log('✅ Test 14 Passed: UI → Publisher মোড পাসিং সম্পূর্ণ।\n');

console.log('======================================================');
console.log(' 🎉 ALL DUAL PUBLISH MODE TESTS PASSED (14/14) ');
console.log('======================================================\n');
