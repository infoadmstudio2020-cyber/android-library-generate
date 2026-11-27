/**
 * GHPublishPage — one-click full publish workflow with live progress.
 *
 * দুইটি পাবলিশ মোড সমর্থিত:
 *
 *   Current Mode (ডিফল্ট)
 *     → ৭-ধাপের Pre-Publish Validation Wizard বাধ্যতামূলক।
 *
 *   Quick Publish
 *     → উইজার্ড বাদ; শুধু অপরিহার্য ইনপুট/টোকেন যাচাই করে সরাসরি পাবলিশ।
 *
 * নির্বাচিত মোড GitHubPublisher.publish({ mode }) পর্যন্ত পাঠানো হয়।
 */
import { githubAuth }        from '../modules/github/GitHubAuth.js';
import { githubRepository }  from '../modules/github/GitHubRepository.js';
import { githubSettings }    from '../modules/github/GitHubSettings.js';
import { githubPublisher }   from '../modules/github/GitHubPublisher.js';
import { githubValidator }   from '../modules/github/GitHubValidator.js';
import { projectService }    from '../modules/storage/ProjectService.js';
import { eventBus }          from '../core/EventBus.js';
import { GitHubUI }          from '../modules/github/GitHubUI.js';
import { toast }             from '../ui/ToastService.js';
import { consoleService }    from '../modules/storage/ConsoleService.js';
import { PublishValidationWizard } from '../modules/environment/PublishValidationWizard.js';
import {
  PUBLISH_MODES,
  normalizePublishMode,
  getPublishModeMeta,
  isQuickPublishMode,
} from '../modules/github/PublishMode.js';

const STEP_ORDER = ['validate', 'gen-files', 'repo', 'upload', 'tag', 'release', 'history'];

export class GHPublishPage {
  #container = null;
  #unsubscribers = [];
  #mode = PUBLISH_MODES.CURRENT;
  #stepStates = {};

  async init(container) {
    this.#container = container;
    await githubSettings.load();
    this.#mode = normalizePublishMode(githubSettings.get().publishMode);
    this.#render();
  }

  #render() {
    const container = this.#container;
    const proj   = projectService.current;
    const repo   = githubRepository.activeRepo;
    const s      = githubSettings.get();
    const owner  = s.defaultUsername || githubAuth.user?.login || '';
    const version = proj?.version || '1.0.0';
    const branch  = s.defaultBranch || 'main';
    const repoName = repo?.name || proj?.repoName || '';

    const quick = isQuickPublishMode(this.#mode);
    const modeMeta = getPublishModeMeta(this.#mode);
    const report = quick
      ? githubValidator.validateEssentials({ owner, repoName, version, branch })
      : githubValidator.validate();

    this.#stepStates = {};

    container.innerHTML = `
      <div class="page-container">
        <div class="page-header">
          <h1 class="page-title">
            <span class="material-symbols-outlined">rocket_launch</span>Publish to GitHub
          </h1>
          <p class="page-subtitle">One-click: validate → generate files → create repo → upload → commit → tag → release</p>
        </div>

        ${this.#renderModeSelector()}

        ${this.#renderValidationPanels()}

        <div class="gh-two-col gh-publish-config-row">

          <!-- Publish config -->
          ${GitHubUI.card('tune', 'Publish Configuration', `
            ${GitHubUI.field('ghp-owner','GitHub Owner','text',owner,'username','Your GitHub username or organization',true)}
            ${GitHubUI.field('ghp-repo','Repository Name','text',repoName,'my-library','Leave blank to use project setting',true)}
            ${GitHubUI.field('ghp-version','Version','text',version,'1.0.0','Semantic version for tag and release',true)}
            ${GitHubUI.field('ghp-branch','Default Branch','text',branch,'main','')}
            ${GitHubUI.field('ghp-commit-msg','Commit Message','text',`feat: initial release v${version}`,'','')}
            ${GitHubUI.textarea('ghp-release-notes','Release Notes','','Auto-generated from commits…',3)}
            <div class="gh-toggle-group">
              ${GitHubUI.toggle('ghp-generate-files','Generate GitHub files (README, LICENSE, workflows)', s.autoReadme !== false)}
              ${GitHubUI.toggle('ghp-create-release','Create GitHub Release after push', s.autoRelease !== false)}
              ${GitHubUI.toggle('ghp-use-existing','Use existing repository (skip creation)', !!repo)}
            </div>
          `)}

          <!-- Progress panel -->
          <div>
            ${GitHubUI.card('terminal', 'Publish Progress', `
              <div class="ghp-mode-line">
                <span class="gh-mode-badge" id="ghp-mode-badge">${modeMeta.badge}</span>
                <span class="ghp-mode-line-text" id="ghp-mode-line-text">${modeMeta.subtitle}</span>
              </div>
              <div class="progress-bar" id="ghp-progress-bar">
                <div class="progress-bar-fill" id="ghp-progress-fill" style="width:0%"></div>
              </div>
              <div id="ghp-status-text" class="ghp-status-text">
                ${quick ? 'কুইক পাবলিশ প্রস্তুত — প্রি-ফ্লাইট বাদ দেওয়া হবে' : 'Ready to publish'}
              </div>
              <div class="gh-progress-steps" id="ghp-steps">
                ${this.#renderSteps()}
              </div>
            `)}

            ${GitHubUI.card('check_circle', 'Result', `
              <div id="ghp-result">${GitHubUI.empty('rocket_launch','Publish result will appear here','')}</div>
            `)}
          </div>
        </div>

        <!-- Publish / Abort buttons -->
        <div class="gh-publish-actions">
          <button class="btn btn-primary btn-lg" id="ghp-publish-btn" ${!quick && !report.passed ? 'disabled' : ''}>
            <span class="material-symbols-outlined">${quick ? 'bolt' : 'rocket_launch'}</span>
            <span id="ghp-publish-btn-label">${quick ? 'Quick Publish to GitHub' : 'Publish to GitHub'}</span>
          </button>
          <button type="button" class="btn btn-danger" id="ghp-abort-btn" hidden>
            <span class="material-symbols-outlined">stop_circle</span>Abort
          </button>
          <button class="btn btn-ghost" id="ghp-validate-btn">
            <span class="material-symbols-outlined">fact_check</span>Re-validate
          </button>
        </div>
      </div>`;

    this.#bindEvents();
  }

  /** মোড নির্বাচক UI — দুইটি স্বাধীন অপশন কার্ড। */
  #renderModeSelector() {
    const options = [PUBLISH_MODES.CURRENT, PUBLISH_MODES.QUICK].map(id => {
      const meta = getPublishModeMeta(id);
      const checked = this.#mode === id;
      return `
        <label class="gh-mode-option${checked ? ' is-selected' : ''}" data-mode="${id}">
          <input type="radio" name="ghp-publish-mode" value="${id}"${checked ? ' checked' : ''} />
          <span class="gh-mode-option-icon material-symbols-outlined">${meta.icon}</span>
          <span class="gh-mode-option-body">
            <span class="gh-mode-option-title">${meta.title}</span>
            <span class="gh-mode-option-sub">${meta.subtitle}</span>
            <span class="gh-mode-option-desc">${meta.description}</span>
          </span>
          <span class="gh-mode-option-check material-symbols-outlined">check_circle</span>
        </label>`;
    }).join('');

    return `
      <div class="gh-mode-selector" id="ghp-mode-selector">
        <div class="gh-mode-selector-head">
          <span class="material-symbols-outlined">swap_horiz</span>
          <div class="gh-mode-selector-head-text">
            <div class="gh-mode-selector-title">পাবলিশ মোড</div>
            <div class="gh-mode-selector-sub">Publish Mode — কোন ওয়ার্কফ্লোতে পাবলিশ হবে তা নির্বাচন করুন</div>
          </div>
        </div>
        <div class="gh-mode-options" role="radiogroup" aria-label="Publish Mode">
          ${options}
        </div>
      </div>`;
  }

  /** দুই মোডের যাচাইকরণ প্যানেল — শুধু সক্রিয় মোডটি দৃশ্যমান। */
  #renderValidationPanels() {
    const quick = isQuickPublishMode(this.#mode);
    const proj = projectService.current;
    const s = githubSettings.get();
    const owner = s.defaultUsername || githubAuth.user?.login || '';
    const repoName = githubRepository.activeRepo?.name || proj?.repoName || '';
    const version = proj?.version || '1.0.0';
    const branch = s.defaultBranch || 'main';

    const full = githubValidator.validate();
    const essential = githubValidator.validateEssentials({ owner, repoName, version, branch });

    return `
      <div id="ghp-validation-current"${quick ? ' hidden' : ''}>
        ${full.errors.length ? full.errors.map(e => GitHubUI.alert('error', e)).join('') : ''}
        ${full.warnings.length ? `
          <div class="gh-warnings">
            ${full.warnings.map(w => GitHubUI.alert('warning', w)).join('')}
          </div>` : ''}
        ${full.passed ? GitHubUI.alert('success', 'Project is ready to publish!') : ''}
      </div>
      <div id="ghp-validation-quick"${quick ? '' : ' hidden'}>
        ${GitHubUI.alert('info', 'কুইক পাবলিশ মোড — ৭-ধাপের বাধ্যতামূলক প্রি-ফ্লাইট বাদ দেওয়া হবে। শুধু অপরিহার্য ইনপুট, টোকেন, SHA ও API রেসপন্স যাচাই করা হবে।')}
        ${essential.errors.length ? essential.errors.map(e => GitHubUI.alert('error', e)).join('') : ''}
        ${essential.passed ? GitHubUI.alert('success', 'অপরিহার্য যাচাইকরণ সফল — পাবলিশের জন্য প্রস্তুত।') : ''}
      </div>`;
  }

  #renderSteps() {
    const modeMeta = getPublishModeMeta(this.#mode);
    const stepDefs = [
      { id: 'validate',   icon: 'fact_check',    label: modeMeta.stepLabel },
      { id: 'gen-files',  icon: 'auto_fix', label: 'Generate GitHub files' },
      { id: 'repo',       icon: 'folder_special',label: 'Create / connect repository' },
      { id: 'upload',     icon: 'cloud_upload',  label: 'Upload files' },
      { id: 'tag',        icon: 'sell',          label: 'Create version tag' },
      { id: 'release',    icon: 'release_alert',  label: 'Create release' },
      { id: 'history',    icon: 'history',       label: 'Record history' },
    ];
    return stepDefs
      .map(s => GitHubUI.progressStep(s.icon, s.label, this.#stepStates[s.id] || 'pending'))
      .join('');
  }

  #bindEvents() {
    const c = this.#container;

    c.querySelector('#ghp-validate-btn')?.addEventListener('click', () => this.#render());

    c.querySelectorAll('input[name="ghp-publish-mode"]').forEach(input => {
      input.addEventListener('change', () => {
        if (input.checked) this.#applyMode(input.value);
      });
    });

    c.querySelector('#ghp-abort-btn')?.addEventListener('click', () => {
      githubPublisher.abort();
      toast.warn('Aborting…', 'Publish will stop at next checkpoint');
    });

    c.querySelector('#ghp-publish-btn')?.addEventListener('click', async () => {
      const owner  = c.querySelector('#ghp-owner')?.value?.trim();
      const repo   = c.querySelector('#ghp-repo')?.value?.trim();
      const ver    = c.querySelector('#ghp-version')?.value?.trim();
      const branch = c.querySelector('#ghp-branch')?.value?.trim() || 'main';
      const msg    = c.querySelector('#ghp-commit-msg')?.value?.trim();
      const notes  = c.querySelector('#ghp-release-notes')?.value?.trim();
      const genFiles    = c.querySelector('#ghp-generate-files')?.checked !== false;
      const createRel   = c.querySelector('#ghp-create-release')?.checked !== false;
      const useExisting = c.querySelector('#ghp-use-existing')?.checked || false;

      if (!owner || !repo || !ver) {
        toast.error('আবশ্যক তথ্য', 'Owner, repository এবং version আবশ্যক');
        return;
      }

      const mode = this.#mode;
      const payload = { owner, repo, ver, branch, msg, notes, genFiles, createRel, useExisting, mode };

      // ── Quick Publish: ৭-ধাপের উইজার্ড বাদ, শুধু অপরিহার্য যাচাই ──
      if (isQuickPublishMode(mode)) {
        const essential = githubValidator.validateEssentials({
          owner,
          repoName: repo,
          version: ver,
          branch,
        });

        if (!essential.passed) {
          toast.error('অপরিহার্য যাচাইকরণ ব্যর্থ', essential.errors[0]);
          return;
        }

        toast.info('কুইক পাবলিশ', 'প্রি-ফ্লাইট বাদ দিয়ে পাবলিশ শুরু হচ্ছে…');
        await this.#executePublish(payload);
        return;
      }

      // ── Current Mode: বাধ্যতামূলক ৭-ধাপ Pre-Publish Validation Wizard ──
      await PublishValidationWizard.open({
        onPublish: async () => {
          await this.#executePublish(payload);
        }
      });
    });
  }

  /**
   * মোড পরিবর্তন — UI, সেটিংস এবং পাবলিশ বাটন একসাথে হালনাগাদ করে।
   * পেজ পুনরায় রেন্ডার করা হয় না, তাই ব্যবহারকারীর ইনপুট অক্ষত থাকে।
   */
  async #applyMode(value) {
    const mode = normalizePublishMode(value);
    if (mode === this.#mode) return;

    this.#mode = mode;
    const meta = getPublishModeMeta(mode);
    const quick = isQuickPublishMode(mode);
    const c = this.#container;

    c.querySelectorAll('.gh-mode-option').forEach(el => {
      el.classList.toggle('is-selected', el.dataset.mode === mode);
    });

    const badge = c.querySelector('#ghp-mode-badge');
    if (badge) badge.textContent = meta.badge;

    const modeLine = c.querySelector('#ghp-mode-line-text');
    if (modeLine) modeLine.textContent = meta.subtitle;

    const currentPanel = c.querySelector('#ghp-validation-current');
    const quickPanel = c.querySelector('#ghp-validation-quick');
    if (currentPanel) currentPanel.hidden = quick;
    if (quickPanel) quickPanel.hidden = !quick;

    const btn = c.querySelector('#ghp-publish-btn');
    const label = c.querySelector('#ghp-publish-btn-label');
    const icon = btn?.querySelector('.material-symbols-outlined');
    if (label) label.textContent = quick ? 'Quick Publish to GitHub' : 'Publish to GitHub';
    if (icon) icon.textContent = quick ? 'bolt' : 'rocket_launch';
    if (btn) {
      btn.disabled = quick ? false : !githubValidator.validate().passed;
    }

    const firstStepLabel = c.querySelector('#ghp-steps .gh-progress-step:first-child .gh-progress-step-label');
    if (firstStepLabel) firstStepLabel.textContent = meta.stepLabel;

    const statusEl = c.querySelector('#ghp-status-text');
    if (statusEl) {
      statusEl.textContent = quick
        ? 'কুইক পাবলিশ প্রস্তুত — প্রি-ফ্লাইট বাদ দেওয়া হবে'
        : 'Ready to publish';
    }

    try {
      await githubSettings.save({ publishMode: mode });
    } catch (e) {
      consoleService.warn(`Publish mode persist failed: ${e.message}`);
    }

    toast.info('পাবলিশ মোড', `${meta.title} নির্বাচিত হয়েছে`);
  }

  async #executePublish({ owner, repo, ver, branch, msg, notes, genFiles, createRel, useExisting, mode }) {
    const c = this.#container;
    const publishBtn = c.querySelector('#ghp-publish-btn');
    const abortBtn   = c.querySelector('#ghp-abort-btn');
    const modeMeta   = getPublishModeMeta(mode);
    if (publishBtn) publishBtn.hidden = true;
    if (abortBtn) abortBtn.hidden   = false;
    this.#stepStates = {};
    this.#setStatus(`${modeMeta.badge} — starting publish…`, 0);

    // Subscribe to events
    this.#clearListeners();
    this.#unsubscribers.push(
      eventBus.on('github:publishStep', ({ step, detail }) => {
        this.#setStatus(`${step}${detail ? ': ' + detail : ''}`, null);
        this.#updateStepInProgress(step);
      }),
      eventBus.on('github:publishProgress', ({ pct }) => {
        this.#setStatus(null, pct);
      }),
      eventBus.on('github:publishDone', ({ repoUrl, version: v, tag, skippedWorkflows, mode: doneMode, reusedTag }) => {
        this.#clearListeners();
        publishBtn.hidden = false;
        abortBtn.hidden   = true;
        this.#completeSteps(true);
        this.#showResult(true, repoUrl, v, tag, skippedWorkflows, '', { mode: doneMode || mode, reusedTag });
        if (skippedWorkflows) {
          toast.warning('Published (Workflows Skipped)', 'Published successfully! Note: GitHub Actions workflows were skipped because your token lacks the "workflow" scope.');
        } else {
          toast.success('Published!', repoUrl);
        }
      }),
      eventBus.on('github:publishError', ({ error }) => {
        this.#clearListeners();
        publishBtn.hidden = false;
        abortBtn.hidden   = true;
        this.#completeSteps(false);
        this.#showResult(false, '', '', '', false, error, { mode });
        toast.error('Publish failed', error);
      }),
    );

    try {
      await githubPublisher.publish({
        owner, repoName: repo, version: ver, branch,
        commitMessage: msg, releaseNotes: notes,
        createRelease: createRel, generateFiles: genFiles,
        useExistingRepo: useExisting,
        description: projectService.current?.description || '',
        isPrivate: false,
        mode,
      });
    } catch (e) {
      // Error already handled via event
      consoleService.error(`Publish error: ${e.message}`);
    }
  }

  #setStatus(text, pct) {
    const statusEl = this.#container?.querySelector('#ghp-status-text');
    const fillEl   = this.#container?.querySelector('#ghp-progress-fill');
    if (text && statusEl) statusEl.textContent = text;
    if (pct !== null && fillEl) fillEl.style.width = `${pct}%`;
  }

  #updateStepInProgress(stepText) {
    const lower = String(stepText || '').toLowerCase();
    const stepMap = [
      ['essential validation', 'validate'],
      ['validat', 'validate'],
      ['generat', 'gen-files'],
      ['connecting', 'repo'],
      ['creating repository', 'repo'],
      ['uploading', 'upload'],
      ['reusing existing tag', 'tag'],
      ['creating tag', 'tag'],
      ['creating release', 'release'],
      ['finaliz', 'history'],
      ['completed', 'history'],
    ];

    const matchedId = stepMap.find(([k]) => lower.includes(k))?.[1];
    if (!matchedId) return;

    const idx = STEP_ORDER.indexOf(matchedId);
    STEP_ORDER.forEach((id, i) => {
      if (i < idx) this.#stepStates[id] = 'done';
      else if (i === idx) this.#stepStates[id] = 'running';
    });

    const stepsEl = this.#container?.querySelector('#ghp-steps');
    if (stepsEl) stepsEl.innerHTML = this.#renderSteps();
  }

  #completeSteps(success) {
    STEP_ORDER.forEach(id => {
      if (success) {
        this.#stepStates[id] = 'done';
      } else if (this.#stepStates[id] === 'running') {
        this.#stepStates[id] = 'error';
      }
    });
    const stepsEl = this.#container?.querySelector('#ghp-steps');
    if (stepsEl) stepsEl.innerHTML = this.#renderSteps();
  }

  #showResult(success, url, version, tag, skippedWorkflows = false, err = '', meta = {}) {
    const el = this.#container?.querySelector('#ghp-result');
    if (!el) return;
    const modeMeta = getPublishModeMeta(meta.mode || this.#mode);

    if (success) {
      const s = githubSettings.get();
      const owner = s.defaultUsername || githubAuth.user?.login || '';
      const repo = githubRepository.activeRepo?.name || projectService.current?.repoName || '';
      const jitpackUrl = `https://jitpack.io/#${encodeURIComponent(owner || 'user')}/${encodeURIComponent(repo || 'repo')}/${encodeURIComponent(tag)}`;

      el.innerHTML = `
        <div class="gh-publish-success">
          <span class="material-symbols-outlined ghp-success-icon">check_circle</span>
          <div class="gh-publish-success-text">Published successfully!</div>
          <div class="gh-publish-success-version">${version} — ${tag}</div>
          <div class="ghp-result-mode">
            <span class="gh-mode-badge">${modeMeta.badge}</span>
            ${meta.reusedTag ? '<span class="ghp-result-note">বিদ্যমান ট্যাগ নিরাপদে পুনরায় ব্যবহার করা হয়েছে</span>' : ''}
          </div>
          <div style="display:flex;gap:8px;justify-content:center;margin-top:12px;flex-wrap:wrap">
            <a href="${url}" target="_blank" rel="noopener" class="btn btn-secondary gh-publish-open-btn">
              <span class="material-symbols-outlined">open_in_new</span>Open Repository
            </a>
            <a href="${jitpackUrl}" target="_blank" rel="noopener" class="btn btn-secondary" title="View on JitPack">
              <span class="material-symbols-outlined">public</span>View on JitPack
            </a>
            <button type="button" class="btn btn-primary" id="ghp-inspect-jitpack-btn">
              <span class="material-symbols-outlined">monitoring</span>Inspect JitPack Build &amp; Logs
            </button>
          </div>
          <div class="gh-publish-url">${url}</div>
          ${skippedWorkflows ? `
            <div style="margin-top:10px;font-size:12px;color:var(--text-warning);background:rgba(234,179,8,0.1);padding:8px 12px;border-radius:6px;border:1px solid rgba(234,179,8,0.3);text-align:left">
              <strong>Note:</strong> GitHub Actions workflows (<code>.github/workflows/</code>) were omitted because your token lacks the <code>workflow</code> OAuth scope. All library source code, gradle files, and configurations were published successfully.
            </div>` : ''}
        </div>`;

      // Wire up direct navigation to JitPack Monitor
      el.querySelector('#ghp-inspect-jitpack-btn')?.addEventListener('click', () => {
        eventBus.emit('router:navigate', {
          pageId: 'jitpack',
          params: { activeTab: 'monitor', owner, repo, tag }
        });
      });
    } else {
      el.innerHTML = `
        <div class="ghp-result-mode">
          <span class="gh-mode-badge">${modeMeta.badge}</span>
        </div>
        ${GitHubUI.alert('error', `Publish failed: ${err}`)}`;
    }
  }

  #clearListeners() {
    this.#unsubscribers.forEach(fn => typeof fn === 'function' && fn());
    this.#unsubscribers = [];
  }
}
