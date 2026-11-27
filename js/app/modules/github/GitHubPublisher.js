/**
 * GitHubPublisher — orchestrates the full publish workflow:
 *
 * Validate
 *   → Generate Files
 *   → Create/Get Repo
 *   → Ensure Initialized
 *   → Version/Tag Preflight
 *   → Upload
 *   → Commit
 *   → Tag
 *   → Release
 *   → Record History
 *
 * Production-safe behavior:
 * - Existing version tags are never overwritten.
 * - Existing version tags are checked BEFORE repository mutation.
 * - A conflicting existing tag stops the publish before upload.
 * - Same-version publishing is intentionally rejected when the tag
 *   already exists. Use a new semantic version instead.
 * - REAL mode never pretends that a publish succeeded.
 */
import { eventBus }            from '../../core/EventBus.js';
import { projectService }      from '../storage/ProjectService.js';
import { consoleService }      from '../storage/ConsoleService.js';
import { githubApi }            from './GitHubApi.js';
import { githubAuth }          from './GitHubAuth.js';
import { githubRepository }    from './GitHubRepository.js';
import { githubUploader }      from './GitHubUploader.js';
import { githubTag }           from './GitHubTag.js';
import { githubRelease }       from './GitHubRelease.js';
import { githubHistory }       from './GitHubHistory.js';
import { githubSettings }      from './GitHubSettings.js';
import { githubValidator }     from './GitHubValidator.js';
import { githubFileGenerator } from './GitHubFileGenerator.js';
import { JitPackAnalyzerEngine } from '../generator/JitPackAnalyzerEngine.js';
import {
  PUBLISH_MODES,
  normalizePublishMode,
  getPublishModeMeta,
} from './PublishMode.js';

export class GitHubPublisher {

  #running = false;
  #aborted = false;

  #checkAbort() {
    if (this.#aborted) {
      throw new Error('Publish aborted by user');
    }
  }

  get isRunning() {
    return this.#running;
  }

  abort() {
    this.#aborted = true;
  }

  /**
   * Run the full publish pipeline.
   *
   * @param {object} opts
   * @param {string} opts.owner
   * @param {string} opts.repoName
   * @param {string} opts.description
   * @param {boolean} opts.isPrivate
   * @param {string} opts.branch
   * @param {string} opts.version
   * @param {string} opts.commitMessage
   * @param {string} opts.releaseNotes
   * @param {boolean} opts.createRelease
   * @param {boolean} opts.generateFiles
   * @param {boolean} opts.useExistingRepo
   */
  async publish(opts) {

    if (this.#running) {
      throw new Error(
        'Publish already in progress'
      );
    }

    this.#running = true;
    this.#aborted = false;

    /*
     * পাবলিশিং মোড নির্ধারণ।
     *
     * mode না দিলে বা অজানা মান হলে ডিফল্ট 'current' (Full Validation)।
     * দুই মোডের আচরণ সম্পূর্ণ স্বাধীন — Quick মোড কখনো Current মোডের
     * ৭-ধাপের প্রি-ফ্লাইট চালায় না, এবং Current মোড কখনো তা বাদ দেয় না।
     */
    const mode =
      normalizePublishMode(
        opts?.mode
      );

    const quickMode =
      mode === PUBLISH_MODES.QUICK;

    const modeMeta =
      getPublishModeMeta(mode);

    const emit = (
      step,
      detail = ''
    ) => {

      consoleService.info(
        `GitHub: ${step}${
          detail
            ? ' — ' + detail
            : ''
        }`
      );

      eventBus.emit(
        'github:publishStep',
        {
          step,
          detail,
        }
      );
    };

    const progress = (pct) => {

      eventBus.emit(
        'github:publishProgress',
        {
          pct,
        }
      );
    };

    let repoUrl = '';
    let commitSha = '';

    try {

      // ─────────────────────────────────────────────────────────────
      // Step 1: Validate
      //
      // Current Mode  → সম্পূর্ণ ৭-ধাপ ভিত্তিক প্রজেক্ট যাচাইকরণ
      // Quick Publish → শুধু অপরিহার্য ইনপুট / টোকেন যাচাইকরণ
      // ─────────────────────────────────────────────────────────────

      emit(
        quickMode
          ? 'Running essential validation'
          : 'Validating project'
      );

      progress(5);

      const report =
        quickMode
          ? githubValidator.validateEssentials({
              owner:
                opts.owner,

              repoName:
                opts.repoName,

              version:
                opts.version,

              branch:
                opts.branch,
            })
          : githubValidator.validate();

      if (!report.passed) {

        throw new Error(
          report.errors[0]
        );
      }

      if (quickMode) {

        consoleService.info(
          `GitHub: Quick Publish — mandatory 7-step preflight skipped (${report.warnings.length} non-blocking warning(s))`
        );
      }

      this.#checkAbort();

      // ─────────────────────────────────────────────────────────────
      // Step 2: Generate GitHub files
      // ─────────────────────────────────────────────────────────────

      if (
        opts.generateFiles !== false
      ) {

        emit(
          'Generating GitHub files'
        );

        progress(15);

        const settings =
          githubSettings.get();

        const proj =
          projectService.current;

        const ghFiles =
          githubFileGenerator.generate(
            proj,
            opts.owner,
            settings
          );

        for (
          const [path, content]
          of Object.entries(ghFiles)
        ) {

          // Preserve existing customized files in project (e.g. template workflows, custom README)
          if (!projectService.getFile(path)) {
            await projectService.setFile(
              path,
              content
            );
          }
        }

        // Clean up legacy duplicate build.yml if ci.yml is present
        if (
          projectService.getFile('.github/workflows/ci.yml') &&
          projectService.getFile('.github/workflows/build.yml')
        ) {
          delete projectService.current.files['.github/workflows/build.yml'];
          await projectService.save();
        }

        this.#checkAbort();
      }

      // Hardening check: Ensure valid jitpack.yml always exists before uploading
      if (!projectService.getFile('jitpack.yml')) {
        const defaultJp = JitPackAnalyzerEngine.generateDefaultJitpackYmlForFiles(projectService.current?.files || {});
        await projectService.setFile('jitpack.yml', defaultJp);
      } else {
        // Upgrade safe.directory to wildcard if present with narrow path
        let currentJp = projectService.getFile('jitpack.yml');
        if (typeof currentJp === 'string' && currentJp.includes('safe.directory /build') && !currentJp.includes("safe.directory '*'")) {
          currentJp = currentJp.replace("safe.directory /build", "safe.directory '*'");
          await projectService.setFile('jitpack.yml', currentJp);
        }
      }

      // ─────────────────────────────────────────────────────────────
      // Step 3: Create or get repository
      // ─────────────────────────────────────────────────────────────

      emit(
        'Connecting to GitHub'
      );

      progress(25);

      let repo;
      const targetOwner = opts.owner;
      const targetRepoName = opts.repoName;

      if (
        opts.useExistingRepo
      ) {

        repo =
          await githubRepository.get(
            targetOwner,
            targetRepoName
          );

      } else {

        emit(
          'Creating repository',
          targetRepoName
        );

        try {
          repo =
            await githubRepository.create({
              name:
                targetRepoName,

              description:
                opts.description ||
                projectService.current?.description ||
                '',

              private:
                opts.isPrivate || false,
            });
        } catch (createErr) {
          const errMsg = (createErr?.message || '') + ' ' + JSON.stringify(createErr?.errors || createErr?.data || '');
          if (createErr?.status === 422 && (errMsg.includes('already exists') || errMsg.includes('name already exists'))) {
            consoleService.warn(
              `GitHub: Repository "${targetOwner}/${targetRepoName}" already exists on account. Using existing repository...`
            );
            repo = await githubRepository.get(targetOwner, targetRepoName);
          } else {
            throw createErr;
          }
        }

        /*
         * Requirement 6: If the repository was just created,
         * wait/verify repository availability through GET repository
         * before continuing to ensure replication propagation.
         */
        consoleService.info(
          `GitHub: Verifying newly created repository availability — ${repo.owner?.login || targetOwner}/${repo.name}...`
        );

        let verifiedRepo = null;
        for (let attempt = 1; attempt <= 10; attempt++) {
          try {
            verifiedRepo = await githubApi.getRepo(
              repo.owner?.login || targetOwner,
              repo.name
            );
            if (verifiedRepo && verifiedRepo.id) {
              repo = verifiedRepo;
              break;
            }
          } catch {
            consoleService.info(
              `GitHub: Waiting for repository propagation (attempt ${attempt}/10)...`
            );
          }
          await new Promise(r => setTimeout(r, 1000 * Math.min(attempt, 3)));
        }
      }

      /*
       * Requirement 10: Ensure the code uses the newly created/resolved
       * repository owner/name, not an old or stale repository context.
       */
      const owner = repo.owner?.login || opts.owner;
      const repoName = repo.name || opts.repoName;

      await githubRepository.saveActive(repo);

      repoUrl =
        repo.html_url;

      consoleService.info(
        `GitHub: Repository obtained & verified — ${
          owner
        }/${
          repoName
        } (${
          repo.html_url
        })`
      );

      this.#checkAbort();

      // ─────────────────────────────────────────────────────────────
      // Step 3b: Resolve branch & version
      // ─────────────────────────────────────────────────────────────

      const branch =
        opts.branch ||
        repo.default_branch ||
        'main';

      // ─────────────────────────────────────────────────────────────
      // Step 3c: Resolve version
      // ─────────────────────────────────────────────────────────────

      const version =
        String(
          opts.version ||
          projectService.current?.version ||
          '1.0.0'
        )
          .trim()
          .replace(/^v/, '');

      const tagName =
        `v${version}`;

      emit(
        'Checking version tag',
        tagName
      );

      progress(31);

      const tagState =
        await this.#preflightVersionTag(
          owner,
          repoName,
          version,
          {
            mode,
            branch,
          }
        );

      this.#checkAbort();

      let tag = tagName;
      let reusedTag = false;
      let skippedWorkflows = false;
      let skippedWorkflowFiles = [];

      if (tagState.reuse) {

        /*
         * Quick Publish: ট্যাগ ইতিমধ্যে বর্তমান branch HEAD-কেই নির্দেশ করছে।
         * অর্থাৎ এই ভার্সনটি ইতিমধ্যে ওই commit-এ প্রকাশিত। ট্যাগ কখনো
         * overwrite না করে নিরাপদে পুনরায় ব্যবহার করা হয় এবং অপ্রয়োজনীয়
         * নতুন commit তৈরি করা হয় না।
         */
        emit(
          'Reusing existing tag',
          `${tagName} @ ${String(tagState.sha).slice(0, 7)}`
        );

        progress(80);

        commitSha = tagState.sha;
        reusedTag = true;

        consoleService.success(
          `GitHub: Tag "${tagName}" already points to the current HEAD (${String(tagState.sha).slice(0, 7)}) — reused without overwriting`
        );

        this.#checkAbort();

      } else {

        // ─────────────────────────────────────────────────────────────
        // Step 4: Upload files
        // ─────────────────────────────────────────────────────────────

        emit(
          'Uploading files'
        );

        progress(35);

        const files =
          projectService.current?.files ||
          {};

        const message =
          opts.commitMessage ||
          `feat: initial release ${
            version
          }`;

        /*
         * Expected Flow:
         * Validate authentication
         * → Resolve target repository
         * → Verify repository exists/access
         * → Resolve branch
         * → Resolve current commit/tree
         * → Create blobs
         * → Create tree
         * → Create commit
         * → Update branch/ref
         *
         * Notice: Pass null for parentSha so uploadAll dynamically and authoritatively
         * resolves HEAD and base tree for (owner, repoName, branch).
         * NEVER reuse a tree SHA from another repository (e.g. joni-app), previous publish session,
         * or cached state.
         */
        const result =
          await githubUploader.uploadAll(
            owner,
            repoName,
            branch,
            files,
            message,
            null,
            (
              current,
              total,
              path
            ) => {

              const pct =
                35 +
                Math.round(
                  (current / total) * 40
                );

              progress(pct);

              emit(
                `Uploading ${current}/${total}`,
                path
                  .split('/')
                  .pop()
              );
            }
          );

        commitSha =
          result.commitSha;

        skippedWorkflows = !!result.skippedWorkflows;
        skippedWorkflowFiles = result.skippedWorkflowFiles || [];

        this.#checkAbort();

        // ─────────────────────────────────────────────────────────────
        // Step 5: Create tag
        // ─────────────────────────────────────────────────────────────

        emit(
          'Creating tag',
          tagName
        );

        progress(80);

        tag =
          await this.#createTag(
            owner,
            repoName,
            version,
            commitSha,
            `Release ${tagName}`,
            {
              mode,
              existingTagSha:
                tagState.sha,
            }
          );

        this.#checkAbort();

      }

      // ─────────────────────────────────────────────────────────────
      // Step 6: Create release
      // ─────────────────────────────────────────────────────────────

      if (
        opts.createRelease !== false
      ) {

        emit(
          'Creating release',
          tag
        );

        progress(90);

        let notes =
          opts.releaseNotes || '';

        if (!notes) {

          try {

            await githubRepository.get(
              owner,
              repoName
            );

            notes =
              `## ${tag}\n\n` +
              `Initial release of ${
                projectService.current?.name ||
                repoName
              }.`;

          } catch {

            notes =
              `## ${tag}\n\n` +
              `Release ${tag}`;
          }
        }

        const existingRelease =
          await this.#findRelease(
            owner,
            repoName,
            tag
          );

        if (existingRelease) {

          /*
           * Quick Publish পুনরায় চালালে একই ট্যাগের রিলিজ আগেই থাকতে পারে।
           * GitHub 422 ফেরত দিয়ে পাবলিশ ব্যর্থ করবে — তাই আগেই শনাক্ত করে
           * বিদ্যমান রিলিজটিকেই নিরাপদে ব্যবহার করা হয়।
           */
          consoleService.info(
            `GitHub: Release for ${tag} already exists — reused without modification`
          );

        } else {

          await githubRelease.create(
            owner,
            repoName,
            {
              tag_name:
                tag,

              name:
                `${repoName} ${tag}`,

              body:
                notes,

              draft:
                false,

              prerelease:
                false,

              target_commitish:
                branch,
            }
          );
        }
      }

      // ─────────────────────────────────────────────────────────────
      // Step 7: Record history
      // ─────────────────────────────────────────────────────────────

      emit(
        'Finalizing'
      );

      progress(97);

      await githubHistory.add({
        owner:
          owner,

        repo:
          repoName,

        version:
          tag,

        commitSha:
          commitSha ? String(commitSha).slice(0, 7) : '—',

        repoUrl:
          repoUrl,

        status:
          'success',

        mode,

        modeLabel:
          modeMeta.badge,

        reusedTag,
      });

      progress(100);

      emit(
        'Completed successfully',
        repoUrl
      );

      eventBus.emit(
        'github:publishDone',
        {
          repoUrl,
          commitSha,
          version: tag,
          tag,
          skippedWorkflows,
          skippedWorkflowFiles,
          mode,
          modeLabel: modeMeta.badge,
          reusedTag,
        }
      );

      consoleService.success(
        `Published to GitHub: ${repoUrl}`
      );

    } catch (err) {

      consoleService.error(
        `GitHub publish failed: ${
          err?.message ||
          'Unknown error'
        }`
      );

      await githubHistory.add({
        owner:
          opts.owner,

        repo:
          opts.repoName,

        version:
          opts.version
            ? `v${String(
                opts.version
              ).replace(/^v/, '')}`
            : '—',

        commitSha:
          commitSha ? String(commitSha).slice(0, 7) : '—',

        repoUrl:
          repoUrl ||
          '—',

        status:
          'failed',

        mode,

        modeLabel:
          modeMeta.badge,

        error:
          err?.message ||
          'Unknown error',
      });

      eventBus.emit(
        'github:publishError',
        {
          error:
            err?.message ||
            'Unknown error',
        }
      );

      throw err;

    } finally {

      this.#running = false;
    }
  }

  /**
   * Version tag preflight.
   *
   * IMPORTANT:
   *
   * This executes BEFORE upload/commit.
   *
   * Current Mode:
   *   ট্যাগ আগে থেকেই থাকলে পাবলিশ নিরাপদে বন্ধ হয়। ট্যাগ কখনো overwrite হয় না।
   *
   * Quick Publish:
   *   ট্যাগ আগে থেকেই থাকলে তার commit SHA এবং branch HEAD তুলনা করা হয়।
   *     - একই commit  → নিরাপদে reuse (নতুন commit/ট্যাগ তৈরি হয় না)
   *     - ভিন্ন commit → conflict, ট্যাগ overwrite না করে পাবলিশ বন্ধ
   *
   * @returns {Promise<{exists:boolean, sha:string, reuse:boolean, tag:string}>}
   */
  async #preflightVersionTag(
    owner,
    repo,
    version,
    options = {}
  ) {

    const tagName =
      `v${version}`;

    const quickMode =
      normalizePublishMode(
        options.mode
      ) === PUBLISH_MODES.QUICK;

    try {

      const existing =
        await githubTag.get(
          owner,
          repo,
          version
        );

      const existingSha =
        this.#extractTagCommitSha(
          existing
        );

      if (!existingSha) {

        throw new Error(
          `Version ${tagName} already exists, but its target could not be verified. ` +
          `The existing tag was not overwritten.`
        );
      }

      if (!quickMode) {

        consoleService.error(
          `GitHub: Version tag "${tagName}" already exists on commit ${existingSha}`
        );

        throw new Error(
          `Version ${tagName} already exists and points to commit ${existingSha}. ` +
          `The existing tag was not overwritten. ` +
          `Use a new version such as ${this.#suggestNextVersion(version)}.`
        );
      }

      /*
       * Quick Publish — একই commit হলে reuse, ভিন্ন commit হলে conflict।
       */
      const headSha =
        await this.#resolveBranchHead(
          owner,
          repo,
          options.branch
        );

      if (headSha && headSha === existingSha) {

        consoleService.success(
          `GitHub: Tag "${tagName}" already points to the current HEAD (${existingSha.slice(0, 7)}) — safe reuse`
        );

        return {
          exists: true,
          sha: existingSha,
          reuse: true,
          tag: tagName,
        };
      }

      consoleService.error(
        `GitHub: Tag "${tagName}" points to ${existingSha.slice(0, 7)} but branch "${options.branch || 'main'}" is at ${headSha ? headSha.slice(0, 7) : 'unknown'}`
      );

      throw new Error(
        `Tag ${tagName} already exists on commit ${existingSha.slice(0, 7)} but branch "${options.branch || 'main'}" is at ${headSha ? headSha.slice(0, 7) : 'an unknown commit'}. ` +
        `The existing tag was not overwritten. ` +
        `Use a new version such as ${this.#suggestNextVersion(version)}.`
      );

    } catch (err) {

      /*
       * 404 means the tag does not exist.
       *
       * That is the expected successful preflight result.
       */
      const status =
        Number(
          err?.status ||
          err?.statusCode ||
          err?.response?.status ||
          0
        );

      if (
        status === 404
      ) {

        consoleService.success(
          `GitHub: Version tag "${tagName}" is available`
        );

        return {
          exists: false,
          sha: '',
          reuse: false,
          tag: tagName,
        };
      }

      /*
       * Do not swallow any other error.
       *
       * In particular:
       * - 401
       * - 403
       * - 429
       * - 500+
       * - invalid tag response
       * - permission problems
       *
       * must stop the publish.
       */
      throw err;
    }
  }

  /**
   * Create the tag after the upload/commit has succeeded.
   *
   * The preflight already guaranteed that the version tag
   * did not exist at the beginning of this publish operation.
   *
   * If another process creates the same tag between preflight
   * and this call, GitHub will return 422 and the publish fails.
   *
   * We never overwrite that tag.
   */
  async #createTag(
    owner,
    repo,
    version,
    commitSha,
    message,
    options = {}
  ) {

    const tagName =
      `v${version}`;

    const quickMode =
      normalizePublishMode(
        options.mode
      ) === PUBLISH_MODES.QUICK;

    try {

      const created =
        await githubTag.create(
          owner,
          repo,
          version,
          commitSha,
          message
        );

      consoleService.success(
        `GitHub: Tag created — ${tagName}`
      );

      return created;

    } catch (err) {

      const status =
        Number(
          err?.status ||
          err?.statusCode ||
          err?.response?.status ||
          0
        );

      const errorMessage =
        String(
          err?.message ||
          ''
        );

      if (
        status === 422 &&
        /reference already exists/i.test(
          errorMessage
        )
      ) {

        /*
         * Quick Publish: প্রি-ফ্লাইটের পর অন্য কোনো প্রসেস একই ট্যাগ
         * তৈরি করে থাকতে পারে। তখন ট্যাগটি যে commit-এ নির্দেশ করছে তা
         * যাচাই করা হয় — একই commit হলে reuse, ভিন্ন হলে conflict।
         */
        if (quickMode) {

          const existing =
            await githubTag
              .get(
                owner,
                repo,
                version
              )
              .catch(
                () => null
              );

          const existingSha =
            this.#extractTagCommitSha(
              existing
            );

          if (
            existingSha &&
            existingSha === commitSha
          ) {

            consoleService.warn(
              `GitHub: Tag ${tagName} already points to ${String(commitSha).slice(0, 7)} — reusing existing tag`
            );

            return tagName;
          }

          throw new Error(
            `Tag ${tagName} already exists on commit ${existingSha ? existingSha.slice(0, 7) : 'unknown'} — ` +
            `the existing tag was not overwritten. Use a new version.`
          );
        }

        throw new Error(
          `Version ${tagName} was created by another process while publishing. ` +
          `The existing tag was not overwritten. ` +
          `Please use a new version.`
        );
      }

      throw err;
    }
  }

  /**
   * বর্তমান branch-এর HEAD commit SHA নির্ধারণ করে।
   * Branch না থাকলে (খালি রিপোজিটরি) খালি স্ট্রিং ফেরত দেয়।
   *
   * @private
   */
  async #resolveBranchHead(
    owner,
    repo,
    branch
  ) {

    const targetBranch =
      String(
        branch || 'main'
      ).trim() || 'main';

    try {

      const ref =
        await githubApi.getRef(
          owner,
          repo,
          targetBranch
        );

      const sha =
        ref?.object?.sha;

      return this.#isSha(sha)
        ? String(sha).trim()
        : '';

    } catch (err) {

      const status =
        Number(
          err?.status ||
          err?.statusCode ||
          err?.response?.status ||
          0
        );

      if (status === 404) {
        return '';
      }

      throw err;
    }
  }

  /**
   * নির্দিষ্ট ট্যাগের বিদ্যমান রিলিজ খুঁজে বের করে।
   * না থাকলে null ফেরত দেয় (404 কে ব্যর্থতা হিসেবে ধরা হয় না)।
   *
   * @private
   */
  async #findRelease(
    owner,
    repo,
    tag
  ) {

    try {

      return await githubRelease.getByTag(
        owner,
        repo,
        tag
      );

    } catch (err) {

      const status =
        Number(
          err?.status ||
          err?.statusCode ||
          err?.response?.status ||
          0
        );

      if (status === 404) {
        return null;
      }

      throw err;
    }
  }

  /**
   * Suggest the next patch version.
   *
   * @private
   */
  #suggestNextVersion(
    version
  ) {

    try {

      return githubTag.increment(
        version,
        'patch'
      );

    } catch {

      return 'next version';
    }
  }

  /**
   * Extract commit SHA from possible GitHub tag responses.
   *
   * @private
   */
  #extractTagCommitSha(
    tag
  ) {

    if (!tag) {
      return '';
    }

    if (
      typeof tag === 'string'
    ) {

      return this.#isSha(tag)
        ? tag.trim()
        : '';
    }

    const candidates = [
      tag.sha,
      tag.object?.sha,
      tag.commit?.sha,
      tag.target?.sha,
      tag.tag?.object?.sha,
      tag.ref?.object?.sha,
    ];

    for (
      const value
      of candidates
    ) {

      if (
        typeof value === 'string' &&
        this.#isSha(value)
      ) {

        return value.trim();
      }
    }

    return '';
  }

  /**
   * Validate a full Git SHA-1.
   *
   * @private
   */
  #isSha(
    value
  ) {

    return (
      typeof value === 'string' &&
      /^[a-f0-9]{40}$/i.test(
        value.trim()
      )
    );
  }
}

export const githubPublisher =
  new GitHubPublisher();