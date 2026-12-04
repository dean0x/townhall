/**
 * Shared error types for the application
 * All business logic errors must extend these base types
 */

import type { SimulationType } from '../core/simulation/SimulationType';

export abstract class DomainError extends Error {
  public override readonly name: string;
  public readonly code: string;

  constructor(message: string, code: string) {
    super(message);
    this.name = this.constructor.name;
    this.code = code;
    Error.captureStackTrace?.(this, this.constructor);
  }
}

export class ValidationError extends DomainError {
  constructor(
    message: string,
    public readonly field?: string
  ) {
    super(message, 'VALIDATION_ERROR');
  }
}

export class NotFoundError extends DomainError {
  constructor(resource: string, identifier: string) {
    super(`${resource} with identifier '${identifier}' not found`, 'NOT_FOUND');
  }
}

export class ConflictError extends DomainError {
  constructor(message: string) {
    super(message, 'CONFLICT');
  }
}

export class SimulationTypeMismatchError extends DomainError {
  constructor(
    public readonly expectedType: SimulationType,
    public readonly actualType: SimulationType
  ) {
    super(
      `Expected simulation type '${expectedType}'. Found '${actualType}'. Run checkout.`,
      'SIMULATION_TYPE_MISMATCH'
    );
  }
}

export class InternalError extends DomainError {
  constructor(
    message: string,
    public override readonly cause?: Error
  ) {
    super(message, 'INTERNAL_ERROR');
  }
}

export class PermissionError extends DomainError {
  constructor(message: string) {
    super(message, 'PERMISSION_DENIED');
  }
}

export class StorageError extends DomainError {
  constructor(
    message: string,
    public readonly operation: string
  ) {
    super(message, 'STORAGE_ERROR');
  }
}

export class BusinessRuleError extends DomainError {
  constructor(message: string) {
    super(message, 'BUSINESS_RULE_VIOLATION');
  }
}
