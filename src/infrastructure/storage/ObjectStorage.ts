/**
 * ARCHITECTURE: Infrastructure layer - content-addressed storage
 * Pattern: Git-like object storage with SHA-256 addressing
 * Rationale: Immutable, content-addressed storage for debate data
 */

import { createHash } from 'node:crypto';
import { promises as fs, constants as fsConstants } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { injectable } from 'tsyringe';
import { StorageError } from '../../shared/errors';
import { err, ok, type Result } from '../../shared/result';
import { hasErrorCode } from './NodeSystemError';

export interface StoreOptions {
  /**
   * If true, fail if the object already exists (TOCTOU-safe)
   * Uses atomic O_CREAT | O_EXCL file flags
   *
   * When exclusive=true:
   * - Returns StorageError with operation='conflict' if the object already exists
   * - Uses atomic O_CREAT | O_EXCL flags to prevent TOCTOU race conditions
   * - Ensures exactly one writer succeeds in concurrent scenarios
   */
  exclusive?: boolean;
}

export interface StorageObject {
  readonly id: string;
  readonly type: string;
  readonly data: Record<string, unknown>;
  readonly timestamp: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStorageObject(value: unknown): value is StorageObject {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.type === 'string' &&
    typeof value.timestamp === 'string' &&
    isRecord(value.data)
  );
}

@injectable()
export class ObjectStorage {
  private readonly basePath: string;
  private readonly MAX_JSON_DEPTH = 50;
  private readonly MAX_FILE_SIZE = 10_000_000; // 10MB
  private readonly FORBIDDEN_KEYS = new Set([
    '__proto__',
    'constructor',
    'prototype',
  ]);

  constructor(basePath: string = '.townhall') {
    this.basePath = resolve(basePath);
  }

  /**
   * Validates that a type parameter is safe (no path traversal)
   * SECURITY: Explicit empty string check + length validation for defense-in-depth
   */
  private validateType(type: string): Result<void, StorageError> {
    // Explicit checks for empty/whitespace strings
    if (!type || type.length === 0 || type.trim().length === 0) {
      return err(
        new StorageError('Invalid storage type: cannot be empty', 'validation')
      );
    }

    if (type.length > 256) {
      return err(
        new StorageError(
          'Invalid storage type: exceeds maximum length',
          'validation'
        )
      );
    }

    // Pattern validation (lowercase alphanumeric with hyphens)
    if (!/^[a-z0-9-]+$/.test(type)) {
      return err(
        new StorageError(
          'Invalid storage type: must be lowercase alphanumeric with hyphens',
          'validation'
        )
      );
    }

    return ok(undefined);
  }

  /**
   * Validates that an ID parameter is safe (no path traversal)
   * SECURITY: Explicit empty string check + length validation for defense-in-depth
   */
  private validateId(id: string): Result<void, StorageError> {
    // Explicit checks for empty/whitespace strings
    if (!id || id.length === 0 || id.trim().length === 0) {
      return err(
        new StorageError('Invalid ID format: cannot be empty', 'validation')
      );
    }

    if (id.length > 256) {
      return err(
        new StorageError(
          'Invalid ID format: exceeds maximum length',
          'validation'
        )
      );
    }

    // Pattern validation (lowercase hexadecimal with hyphens)
    if (!/^[a-f0-9-]+$/.test(id)) {
      return err(
        new StorageError(
          'Invalid ID format: must be lowercase hexadecimal with hyphens',
          'validation'
        )
      );
    }

    return ok(undefined);
  }

  /**
   * Ensures a resolved file path is within the base storage directory
   * SECURITY: Uses path.relative() to prevent case-insensitive filesystem bypasses
   */
  private validatePath(filePath: string): Result<void, StorageError> {
    const resolvedPath = resolve(filePath);
    const resolvedBase = resolve(this.basePath);

    // Use relative() to get the path from base to target
    // If the target is outside base, relative() will return a path starting with '..'
    const relativePath = relative(resolvedBase, resolvedPath);

    // Check if the relative path escapes the base directory
    // Note: Check for '../' or '..\' to ensure it's a path component, not just a filename starting with dots
    if (
      relativePath.startsWith('../') ||
      relativePath.startsWith('..\\') ||
      relativePath === '..' ||
      resolve(resolvedBase, relativePath) !== resolvedPath
    ) {
      return err(
        new StorageError(
          'Path traversal detected: attempted access outside storage directory',
          'security'
        )
      );
    }

    return ok(undefined);
  }

  private validateObjectDepth(
    obj: unknown,
    depth: number = 0
  ): Result<void, StorageError> {
    if (depth > this.MAX_JSON_DEPTH) {
      return err(
        new StorageError(
          'Data structure exceeds complexity limit',
          'validation'
        )
      );
    }

    if (typeof obj !== 'object' || obj === null) {
      return ok(undefined);
    }

    for (const value of Object.values(obj)) {
      const result = this.validateObjectDepth(value, depth + 1);
      if (result.isErr()) {
        return result;
      }
    }

    return ok(undefined);
  }

  private checkPrototypePollution(obj: unknown): Result<void, StorageError> {
    if (typeof obj !== 'object' || obj === null) {
      return ok(undefined);
    }

    for (const key of Object.keys(obj)) {
      if (this.FORBIDDEN_KEYS.has(key)) {
        return err(new StorageError('Invalid data structure', 'validation'));
      }

      const result = this.checkPrototypePollution(
        (obj as Record<string, unknown>)[key]
      );
      if (result.isErr()) {
        return result;
      }
    }

    return ok(undefined);
  }

  public async store(
    type: string,
    data: Record<string, unknown>,
    options?: StoreOptions
  ): Promise<Result<string, StorageError>> {
    try {
      // SECURITY: Validate type parameter to prevent path traversal
      const typeValidation = this.validateType(type);
      if (typeValidation.isErr()) {
        return err(typeValidation.error);
      }

      // SECURITY: Validate data structure before processing
      const depthCheck = this.validateObjectDepth(data);
      if (depthCheck.isErr()) {
        return err(depthCheck.error);
      }

      const pollutionCheck = this.checkPrototypePollution(data);
      if (pollutionCheck.isErr()) {
        return err(pollutionCheck.error);
      }

      // SECURITY: If data.id is provided (even if empty), validate it first
      // Don't use falsy check || because empty string is falsy
      let id: string;
      if ('id' in data && data.id !== undefined && data.id !== null) {
        // ID was explicitly provided - validate it
        id = data.id as string;
        const idValidation = this.validateId(id);
        if (idValidation.isErr()) {
          return err(idValidation.error);
        }
      } else {
        // No ID provided - generate hash (validate size before stringify)
        const serialized = JSON.stringify(data);
        if (serialized.length > this.MAX_FILE_SIZE) {
          return err(new StorageError('Data exceeds size limit', 'validation'));
        }
        id = createHash('sha256').update(serialized, 'utf8').digest('hex');
      }

      const timestamp = new Date().toISOString();
      const obj: StorageObject = {
        id,
        type,
        data,
        timestamp,
      };

      // SECURITY: Validate final object size before writing
      const finalContent = JSON.stringify(obj, null, 2);
      if (finalContent.length > this.MAX_FILE_SIZE) {
        return err(new StorageError('Object exceeds size limit', 'validation'));
      }

      // Ensure directory exists
      const objectDir = join(this.basePath, 'objects', type);
      await fs.mkdir(objectDir, { recursive: true, mode: 0o700 });

      // Write file using the data's id
      const filePath = join(objectDir, `${id}.json`);

      // SECURITY: Final path validation to ensure it's within basePath
      const pathValidation = this.validatePath(filePath);
      if (pathValidation.isErr()) {
        return err(pathValidation.error);
      }

      // SECURITY: Use atomic file operations when exclusive mode requested
      // O_CREAT | O_EXCL ensures atomic create-if-not-exists (prevents TOCTOU)
      if (options?.exclusive) {
        try {
          const fileHandle = await fs.open(
            filePath,
            fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL,
            0o600
          );
          try {
            await fileHandle.writeFile(finalContent, { encoding: 'utf8' });
          } finally {
            await fileHandle.close();
          }
        } catch (error) {
          if (hasErrorCode(error, 'EEXIST')) {
            return err(new StorageError('Object already exists', 'conflict'));
          }
          throw error;
        }
      } else {
        // Default: overwrite existing (safe for content-addressed storage)
        // Rationale: Filename is derived from content hash, so identical content = identical file (idempotent)
        await fs.writeFile(filePath, finalContent, {
          encoding: 'utf8',
          mode: 0o600,
        });
      }

      return ok(id);
    } catch (error) {
      return err(
        new StorageError(
          `Failed to store object: ${error instanceof Error ? error.message : 'Unknown error'}`,
          'write'
        )
      );
    }
  }

  public async retrieve(
    type: string,
    id: string
  ): Promise<Result<StorageObject, StorageError>> {
    try {
      // SECURITY: Validate parameters
      const typeValidation = this.validateType(type);
      if (typeValidation.isErr()) {
        return err(typeValidation.error);
      }

      const idValidation = this.validateId(id);
      if (idValidation.isErr()) {
        return err(idValidation.error);
      }

      const filePath = join(this.basePath, 'objects', type, `${id}.json`);

      // SECURITY: Validate path
      const pathValidation = this.validatePath(filePath);
      if (pathValidation.isErr()) {
        return err(pathValidation.error);
      }

      // PERFORMANCE: Check file size before reading to avoid loading large files into memory
      const stats = await fs.stat(filePath);
      if (stats.size > this.MAX_FILE_SIZE) {
        return err(new StorageError('File size exceeds limit', 'validation'));
      }

      const content = await fs.readFile(filePath, 'utf8');

      // SECURITY: Handle JSON.parse errors explicitly to detect corrupted/tampered files
      let obj: unknown;
      try {
        obj = JSON.parse(content);
      } catch (parseError) {
        return err(
          new StorageError(
            `Failed to parse object data: ${parseError instanceof Error ? parseError.message : 'Invalid JSON'}`,
            'validation'
          )
        );
      }

      if (!isStorageObject(obj) || obj.type !== type || obj.id !== id) {
        return err(new StorageError('Invalid stored object', 'validation'));
      }

      const depthCheck = this.validateObjectDepth(obj);
      if (depthCheck.isErr()) {
        return err(depthCheck.error);
      }

      const pollutionCheck = this.checkPrototypePollution(obj);
      if (pollutionCheck.isErr()) {
        return err(pollutionCheck.error);
      }

      return ok(obj);
    } catch (error) {
      if (hasErrorCode(error, 'ENOENT')) {
        return err(
          new StorageError(`Object not found: ${type}/${id}`, 'not_found')
        );
      }
      return err(
        new StorageError(
          `Failed to retrieve object: ${error instanceof Error ? error.message : 'Unknown error'}`,
          'read'
        )
      );
    }
  }

  public async exists(
    type: string,
    id: string
  ): Promise<Result<boolean, StorageError>> {
    try {
      // SECURITY: Validate parameters
      const typeValidation = this.validateType(type);
      if (typeValidation.isErr()) {
        return err(typeValidation.error);
      }

      const idValidation = this.validateId(id);
      if (idValidation.isErr()) {
        return err(idValidation.error);
      }

      const filePath = join(this.basePath, 'objects', type, `${id}.json`);

      // SECURITY: Validate path
      const pathValidation = this.validatePath(filePath);
      if (pathValidation.isErr()) {
        return err(pathValidation.error);
      }

      await fs.access(filePath);
      return ok(true);
    } catch (error) {
      if (hasErrorCode(error, 'ENOENT')) {
        return ok(false);
      }
      return err(
        new StorageError(
          `Failed to check existence: ${error instanceof Error ? error.message : 'Unknown error'}`,
          'read'
        )
      );
    }
  }

  public async list(type: string): Promise<Result<string[], StorageError>> {
    try {
      // SECURITY: Validate type parameter
      const typeValidation = this.validateType(type);
      if (typeValidation.isErr()) {
        return err(typeValidation.error);
      }

      const objectDir = join(this.basePath, 'objects', type);

      // SECURITY: Validate path
      const pathValidation = this.validatePath(objectDir);
      if (pathValidation.isErr()) {
        return err(pathValidation.error);
      }

      try {
        const files = await fs.readdir(objectDir);
        const ids = files
          .filter((file) => file.endsWith('.json'))
          .map((file) => file.slice(0, -5)); // Remove .json extension

        return ok(ids);
      } catch (error) {
        if (hasErrorCode(error, 'ENOENT')) {
          return ok([]); // Directory doesn't exist, return empty list
        }
        throw error;
      }
    } catch (error) {
      return err(
        new StorageError(
          `Failed to list objects: ${error instanceof Error ? error.message : 'Unknown error'}`,
          'read'
        )
      );
    }
  }

  public async delete(
    type: string,
    id: string
  ): Promise<Result<void, StorageError>> {
    try {
      // SECURITY: Validate parameters
      const typeValidation = this.validateType(type);
      if (typeValidation.isErr()) {
        return err(typeValidation.error);
      }

      const idValidation = this.validateId(id);
      if (idValidation.isErr()) {
        return err(idValidation.error);
      }

      const filePath = join(this.basePath, 'objects', type, `${id}.json`);

      // SECURITY: Validate path
      const pathValidation = this.validatePath(filePath);
      if (pathValidation.isErr()) {
        return err(pathValidation.error);
      }

      await fs.unlink(filePath);
      return ok(undefined);
    } catch (error) {
      if (hasErrorCode(error, 'ENOENT')) {
        return ok(undefined); // Already deleted
      }
      return err(
        new StorageError(
          `Failed to delete object: ${error instanceof Error ? error.message : 'Unknown error'}`,
          'delete'
        )
      );
    }
  }

  public async initialize(): Promise<Result<void, StorageError>> {
    try {
      // Create base directory structure
      const dirs = [
        this.basePath,
        join(this.basePath, 'objects'),
        join(this.basePath, 'objects', 'arguments'),
        join(this.basePath, 'objects', 'simulations'),
        join(this.basePath, 'objects', 'agents'),
        join(this.basePath, 'refs'),
        join(this.basePath, 'refs', 'simulations'),
        join(this.basePath, 'index'),
        join(this.basePath, 'index', 'by-agent'),
        join(this.basePath, 'index', 'by-type'),
        join(this.basePath, 'index', 'by-simulation'),
        join(this.basePath, 'agents'),
      ];

      for (const dir of dirs) {
        await fs.mkdir(dir, { recursive: true });
      }

      return ok(undefined);
    } catch (error) {
      return err(
        new StorageError(
          `Failed to initialize storage: ${error instanceof Error ? error.message : 'Unknown error'}`,
          'write'
        )
      );
    }
  }
}
