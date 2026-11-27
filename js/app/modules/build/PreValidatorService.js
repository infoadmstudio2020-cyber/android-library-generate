/**
 * PreValidatorService.js
 *
 * Pre-validation service for Gradle dependencies, Gradle script syntax,
 * AndroidManifest XML, and project metadata.
 */

import { GradleAstHelper } from '../generator/GradleAstHelper.js';
import { KNOWN_LIBRARIES } from '../analyzer/SourceDependencyAnalyzer.js';
import { DependencyGraphResolver } from '../conflict/DependencyGraphResolver.js';
import { KotlinRuntimeAlignmentService } from '../conflict/KotlinRuntimeAlignmentService.js';
import { D8PackagingGuard } from '../conflict/D8PackagingGuard.js';

export class PreValidatorService {
  /**
   * Validate and parse a Maven dependency coordinate or shorthand alias.
   * @param {string} rawInput - e.g. "com.github.infoadmstudio2020-cyber:native-logger-sdk:v1.0.1",
   *                            "native-logger-sdk", or "compileOnly 'group:name:version'"
   * @param {string} [defaultConfig='implementation']
   * @returns {{ valid: boolean, parsed?: object, error?: string }}
   */
  static validateDependency(rawInput, defaultConfig = 'implementation') {
    if (!rawInput || typeof rawInput !== 'string') {
      return { valid: false, error: 'Dependency string cannot be empty' };
    }

    let input = rawInput.trim();
    let config = defaultConfig;

    // Check if configuration scope is prepended, e.g. "api 'group:name:version'" or "implementation("...")"
    const scopeMatch = input.match(/^(implementation|api|compileOnly|runtimeOnly|testImplementation|androidTestImplementation|kapt|annotationProcessor)\s*[(]?\s*['"]?([^'"]+)['"]?\s*[)]?$/i);
    if (scopeMatch) {
      config = scopeMatch[1];
      input = scopeMatch[2].trim();
    }

    // Strip wrapping quotes
    input = input.replace(/^['"]|['"]$/g, '').trim();

    // Check if input is a shorthand / alias from KNOWN_LIBRARIES
    let matchedLib = KNOWN_LIBRARIES.find(lib =>
      lib.name.toLowerCase() === input.toLowerCase() ||
      lib.coordinate.toLowerCase() === input.toLowerCase()
    );

    let coordinate = matchedLib ? matchedLib.coordinate : input;

    // Split Maven coordinate: group:name:version
    const parts = coordinate.split(':');
    if (parts.length < 3) {
      return {
        valid: false,
        error: `Invalid Maven coordinate format: "${coordinate}". Expected "group:name:version".`
      };
    }

    const group = parts[0].trim();
    const name = parts[1].trim();
    const version = parts.slice(2).join(':').trim();

    if (!group || !name || !version) {
      return {
        valid: false,
        error: 'Group, artifact name, and version must all be non-empty.'
      };
    }

    const fullCoord = `${group}:${name}:${version}`;
    const gradleLine = `${config} '${fullCoord}'`;

    return {
      valid: true,
      parsed: {
        group,
        name,
        version,
        configuration: config,
        coordinate: fullCoord,
        gradleLine
      }
    };
  }

  /**
   * Validate Gradle script syntax, checking balanced braces, quotes, and structural integrity.
   * @param {string} content
   * @param {string} [filePath='build.gradle']
   * @returns {{ valid: boolean, errors: string[], warnings: string[] }}
   */
  static validateGradleSyntax(content, filePath = 'build.gradle') {
    const errors = [];
    const warnings = [];

    if (typeof content !== 'string') {
      return { valid: false, errors: ['File content is not a string'], warnings: [] };
    }

    // Check brace balance using GradleAstHelper
    const braceReport = GradleAstHelper.validateBraces(content);
    if (!braceReport.balanced) {
      errors.push(`Unmatched braces in ${filePath}: ${braceReport.openCount} opening vs ${braceReport.closeCount} closing braces.`);
      if (braceReport.errors && braceReport.errors.length > 0) {
        errors.push(...braceReport.errors);
      }
    }

    // Check for hardcoded local machine paths (e.g., C:\Users or /Users/username/...)
    const machinePathMatch = content.match(/(?:[A-Za-z]:\\[Users|Documents|Desktop]+|\/(?:Users|home)\/[a-zA-Z0-9_-]+)/);
    if (machinePathMatch) {
      warnings.push(`Hardcoded machine path detected: "${machinePathMatch[0]}". Use project-relative paths.`);
    }

    // Check for unclosed single or double quotes line-by-line (ignoring comments)
    const lines = content.split('\n');
    lines.forEach((line, idx) => {
      const stripped = line.replace(/\/\/.*$/, '').trim();
      const singleQuotes = (stripped.match(/'/g) || []).length;
      const doubleQuotes = (stripped.match(/"/g) || []).length;
      // In Groovy multiline strings ''' or """ are valid, check simple lines
      if (!stripped.includes("'''") && !stripped.includes('"""')) {
        if (singleQuotes % 2 !== 0 && !stripped.includes('\\\'')) {
          warnings.push(`Line ${idx + 1}: possible unclosed single quote in "${line.trim().slice(0, 40)}"`);
        }
        if (doubleQuotes % 2 !== 0 && !stripped.includes('\\\"')) {
          warnings.push(`Line ${idx + 1}: possible unclosed double quote in "${line.trim().slice(0, 40)}"`);
        }
      }
    });

    return {
      valid: errors.length === 0,
      errors,
      warnings
    };
  }

  /**
   * Validate AndroidManifest XML syntax and basic structure.
   * @param {string} content
   * @param {string} [filePath='AndroidManifest.xml']
   * @param {boolean} [isApp=false]
   * @returns {{ valid: boolean, errors: string[], warnings: string[] }}
   */
  static validateManifestXml(content, filePath = 'AndroidManifest.xml', isApp = false) {
    const errors = [];
    const warnings = [];

    if (!content || typeof content !== 'string') {
      return { valid: false, errors: ['Manifest XML content cannot be empty'], warnings: [] };
    }

    // Check for root manifest tag
    if (!/<manifest\b[^>]*>/i.test(content)) {
      errors.push('Missing root <manifest> tag in ' + filePath);
    }
    if (!/<\/manifest>/i.test(content)) {
      errors.push('Missing closing </manifest> tag in ' + filePath);
    }

    // Check xml header
    if (!content.trim().startsWith('<?xml')) {
      warnings.push('Missing XML declaration <?xml version="1.0" encoding="utf-8"?>');
    }

    // Check xmlns:android
    if (!/xmlns:android="http:\/\/schemas\.android\.com\/apk\/res\/android"/i.test(content)) {
      warnings.push('Missing Android XML namespace definition (xmlns:android)');
    }

    // Tag balance check for common tags
    const commonTags = ['application', 'activity', 'service', 'receiver', 'provider'];
    for (const tag of commonTags) {
      const openMatches = content.match(new RegExp(`<${tag}\\b[^>]*(?<!\\/)>`, 'gi')) || [];
      const closeMatches = content.match(new RegExp(`</${tag}>`, 'gi')) || [];
      if (openMatches.length !== closeMatches.length) {
        errors.push(`Mismatched <${tag}> tags: ${openMatches.length} opened vs ${closeMatches.length} closed.`);
      }
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings
    };
  }

  /**
   * Validate project metadata (name, packageName, version).
   * @param {object} meta
   * @returns {{ valid: boolean, errors: string[] }}
   */
  static validateProjectMetadata(meta) {
    const errors = [];

    if (!meta || typeof meta !== 'object') {
      return { valid: false, errors: ['Metadata must be an object'] };
    }

    const name = (meta.name || '').trim();
    if (!name) {
      errors.push('Project name is required.');
    } else if (!/^[A-Za-z][A-Za-z0-9_\s-]*$/.test(name)) {
      errors.push('Project name must start with a letter and contain only alphanumeric characters, underscores, hyphens, or spaces.');
    }

    const pkg = (meta.packageName || '').trim();
    if (!pkg) {
      errors.push('Package name is required.');
    } else {
      const pkgRegex = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/;
      if (!pkgRegex.test(pkg)) {
        errors.push(`Invalid package name: "${pkg}". Must be at least two segments (e.g. com.example.library) with valid Java identifiers.`);
      }
    }

    const version = (meta.version || '').trim();
    if (version && !/^[vV]?[0-9]+(\.[0-9]+)*(-[a-zA-Z0-9_.]+)?$/.test(version)) {
      errors.push(`Invalid version string: "${version}". Expected semantic version (e.g. 1.0.0 or v1.0.0).`);
    }

    return {
      valid: errors.length === 0,
      errors
    };
  }

  /**
   * Validate file path structure.
   * @param {string} filePath
   * @returns {{ valid: boolean, error?: string }}
   */
  static validateFilePath(filePath) {
    if (!filePath || typeof filePath !== 'string') {
      return { valid: false, error: 'File path cannot be empty' };
    }
    if (filePath.includes('..') || filePath.startsWith('/')) {
      return { valid: false, error: 'File path cannot contain parent traversal or leading slash' };
    }
    return { valid: true };
  }

  /**
   * Audit dependencies, Kotlin runtime alignment, and packaging safety in project files.
   * @param {Object} files - Map of filePath -> content
   * @returns {{ valid: boolean, errors: string[], warnings: string[], dependencyReport?: Object, kotlinReport?: Object }}
   */
  static validateDependenciesAndPackaging(files = {}) {
    const errors = [];
    const warnings = [];

    // Extract dependencies declared in all build.gradle / build.gradle.kts files
    const declaredDeps = [];
    for (const [path, content] of Object.entries(files)) {
      if (typeof content === 'string' && (path.endsWith('build.gradle') || path.endsWith('build.gradle.kts'))) {
        const lines = content.split('\n');
        for (const line of lines) {
          const match = line.match(/(?:implementation|api|compileOnly|runtimeOnly)\s*[\(\s]?['"]([^'"]+)['"]\)?/);
          if (match && match[1].includes(':')) {
            declaredDeps.push(line.trim());
          }
        }
      }
    }

    // 1. Dependency Graph Resolution Audit
    const depReport = DependencyGraphResolver.resolveDependencies(declaredDeps);
    if (depReport.conflictsCount > 0) {
      for (const conflict of depReport.conflicts) {
        warnings.push(`Dependency conflict detected on "${conflict.moduleKey}": multiple versions (${conflict.versionsFound.join(', ')}). Resolved to ${conflict.resolvedVersion}.`);
      }
    }

    // 2. Kotlin Runtime Alignment Audit
    const kotlinReport = KotlinRuntimeAlignmentService.auditKotlinRuntime(declaredDeps);
    if (kotlinReport.hasMergedCollisionRisk) {
      warnings.push(`Kotlin runtime alignment hazard: ${kotlinReport.collisionExplanation}`);
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings,
      dependencyReport: depReport,
      kotlinReport
    };
  }
}
