/**
 * ValidatorService.js
 *
 * Runs comprehensive build validation checks for Android & Java library projects.
 */

import { projectService } from '../storage/ProjectService.js';
import { PreValidatorService } from './PreValidatorService.js';

export class ValidatorService {
  /**
   * Run validation on the currently active project.
   * @param {object} [project]
   * @returns {Promise<Array<{ label: string, status: 'pass'|'fail'|'warn', message: string }>>}
   */
  async validate(project = null) {
    const p = project || projectService.current;
    const results = [];

    if (!p) {
      results.push({
        label: 'Active Project',
        status: 'fail',
        message: 'No project is currently loaded in the workspace.'
      });
      return results;
    }

    const files = p.files || {};
    const fileKeys = Object.keys(files);

    // Check 1: Root / module build.gradle existence
    const buildGradle = fileKeys.find(k => k.endsWith('build.gradle') || k.endsWith('build.gradle.kts'));
    if (buildGradle) {
      const syntax = PreValidatorService.validateGradleSyntax(files[buildGradle], buildGradle);
      if (syntax.valid) {
        results.push({
          label: 'Gradle Build Script',
          status: 'pass',
          message: `${buildGradle} is present and passes syntax validation.`
        });
      } else {
        results.push({
          label: 'Gradle Build Script',
          status: 'fail',
          message: `${buildGradle} has syntax errors: ${syntax.errors[0] || 'Unmatched braces'}`
        });
      }
    } else {
      results.push({
        label: 'Gradle Build Script',
        status: 'fail',
        message: 'No build.gradle or build.gradle.kts file found.'
      });
    }

    // Check 2: AndroidManifest.xml (if Android project)
    const isJavaOnly = p.template === 'pure-java-library';
    const manifestFile = fileKeys.find(k => k.endsWith('AndroidManifest.xml'));
    if (manifestFile) {
      const isApp = manifestFile.includes('app/') || manifestFile.includes('sample/');
      const xmlCheck = PreValidatorService.validateManifestXml(files[manifestFile], manifestFile, isApp);
      if (xmlCheck.valid) {
        results.push({
          label: 'AndroidManifest.xml',
          status: 'pass',
          message: `${manifestFile} is valid and formatted properly.`
        });
      } else {
        results.push({
          label: 'AndroidManifest.xml',
          status: 'fail',
          message: `${manifestFile} errors: ${xmlCheck.errors[0] || 'Invalid XML'}`
        });
      }
    } else if (!isJavaOnly) {
      results.push({
        label: 'AndroidManifest.xml',
        status: 'warn',
        message: 'Missing AndroidManifest.xml for Android library/application.'
      });
    }

    // Check 3: settings.gradle
    const settingsGradle = fileKeys.find(k => k.endsWith('settings.gradle') || k.endsWith('settings.gradle.kts'));
    if (settingsGradle) {
      results.push({
        label: 'Settings Configuration',
        status: 'pass',
        message: `${settingsGradle} defines project module structure.`
      });
    } else {
      results.push({
        label: 'Settings Configuration',
        status: 'warn',
        message: 'Missing settings.gradle. Recommended for multi-module and JitPack builds.'
      });
    }

    // Check 4: Gradle Wrapper
    const wrapperProp = fileKeys.find(k => k.endsWith('gradle-wrapper.properties'));
    if (wrapperProp) {
      results.push({
        label: 'Gradle Wrapper',
        status: 'pass',
        message: 'gradle-wrapper.properties found for reproducible builds.'
      });
    } else {
      results.push({
        label: 'Gradle Wrapper',
        status: 'warn',
        message: 'Missing gradle-wrapper.properties. JitPack builds may fail without wrapper.'
      });
    }

    // Check 5: JitPack Configuration
    const jitpackYml = fileKeys.find(k => k === 'jitpack.yml');
    if (jitpackYml) {
      results.push({
        label: 'JitPack Configuration',
        status: 'pass',
        message: 'jitpack.yml configured with build instructions.'
      });
    } else {
      results.push({
        label: 'JitPack Configuration',
        status: 'warn',
        message: 'jitpack.yml not found. Recommended to specify JDK version for JitPack.'
      });
    }

    // Check 6: Source directory structure
    const hasSources = fileKeys.some(k => k.includes('src/main/java') || k.includes('src/main/kotlin'));
    if (hasSources) {
      results.push({
        label: 'Source Directory Layout',
        status: 'pass',
        message: 'Standard src/main/java or kotlin directory structure verified.'
      });
    } else {
      results.push({
        label: 'Source Directory Layout',
        status: 'warn',
        message: 'No source code files detected under src/main/java or src/main/kotlin.'
      });
    }

    return results;
  }
}

export const validatorService = new ValidatorService();
