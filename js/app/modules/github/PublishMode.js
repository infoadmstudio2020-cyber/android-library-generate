/**
 * PublishMode — GitHub পাবলিশিং মোডের একক উৎস (single source of truth)।
 *
 * দুইটি মোড সমর্থিত:
 *
 *   current — Current Mode (Full Validation)
 *             বিদ্যমান ৭-ধাপের Preflight / Diagnostic যাচাইকরণ সম্পূর্ণ করে পাবলিশ।
 *             এটি ডিফল্ট মোড এবং পুরনো আচরণ অপরিবর্তিত রাখে।
 *
 *   quick   — Quick Publish (Skip Mandatory Preflight)
 *             বাধ্যতামূলক ৭-ধাপের প্রি-ফ্লাইট বাদ দেয়, কিন্তু অপরিহার্য
 *             ইনপুট, টোকেন, SHA এবং API রেসপন্স যাচাই বজায় রাখে।
 *
 * এই মডিউলে কোনো পাবলিশিং লজিক নেই — শুধু মোড শনাক্তকরণ, নরমালাইজেশন
 * এবং UI লেবেল। প্রকৃত পাবলিশিং GitHubPublisher-এ হয়।
 */

/** সমর্থিত মোড আইডি। */
export const PUBLISH_MODES = Object.freeze({
  CURRENT: 'current',
  QUICK: 'quick',
});

/** কোনো মোড নির্বাচন না করলে এই মোড ব্যবহৃত হবে। */
export const DEFAULT_PUBLISH_MODE = PUBLISH_MODES.CURRENT;

/**
 * UI-তে প্রদর্শনের জন্য মোড মেটাডেটা।
 * `title` বাংলা, `subtitle` ব্যবহারকারীর নির্দিষ্ট ইংরেজি নাম।
 */
export const PUBLISH_MODE_META = Object.freeze({
  [PUBLISH_MODES.CURRENT]: Object.freeze({
    id: PUBLISH_MODES.CURRENT,
    icon: 'verified_user',
    title: 'কারেন্ট মোড — সম্পূর্ণ যাচাইকরণ',
    subtitle: 'Current Mode — Full Validation',
    description: '৭-ধাপের প্রি-ফ্লাইট ও ডায়াগনস্টিক যাচাইকরণ সম্পূর্ণ করে পাবলিশ করা হবে।',
    badge: 'Full Validation',
    stepLabel: 'Validate project',
  }),
  [PUBLISH_MODES.QUICK]: Object.freeze({
    id: PUBLISH_MODES.QUICK,
    icon: 'bolt',
    title: 'কুইক পাবলিশ — প্রি-ফ্লাইট বাদ',
    subtitle: 'Quick Publish — Skip Mandatory Preflight',
    description: '৭-ধাপের প্রি-ফ্লাইট বাদ দিয়ে শুধু অপরিহার্য ইনপুট, টোকেন ও API যাচাই করে পাবলিশ করা হবে।',
    badge: 'Quick Publish',
    stepLabel: 'Essential validation',
  }),
});

/**
 * যেকোনো ইনপুটকে বৈধ মোড আইডিতে রূপান্তর করে।
 * অজানা বা খালি মান হলে ডিফল্ট (current) ফেরত দেয়।
 *
 * @param {string} mode
 * @returns {'current'|'quick'}
 */
export function normalizePublishMode(mode) {
  const value = String(mode ?? '').trim().toLowerCase();

  if (
    value === PUBLISH_MODES.QUICK ||
    value === 'quick-publish' ||
    value === 'quickpublish' ||
    value === 'quick_publish'
  ) {
    return PUBLISH_MODES.QUICK;
  }

  return DEFAULT_PUBLISH_MODE;
}

/** মোডটি Quick Publish কি না। */
export function isQuickPublishMode(mode) {
  return normalizePublishMode(mode) === PUBLISH_MODES.QUICK;
}

/** মোডের UI মেটাডেটা ফেরত দেয় (কখনো null নয়)। */
export function getPublishModeMeta(mode) {
  return PUBLISH_MODE_META[normalizePublishMode(mode)];
}

/** সংক্ষিপ্ত পাঠযোগ্য বিবরণ — লগ ও টোস্টের জন্য। */
export function describePublishMode(mode) {
  const meta = getPublishModeMeta(mode);
  return `${meta.title} (${meta.subtitle})`;
}
