/**
 * ARCHITECTURE: Type-safe dependency injection tokens
 * Pattern: Generic tokens that preserve type information at compile time
 * Rationale: Symbol tokens lose type info; these preserve it for DI resolution
 *
 * This file defines FRAMEWORK-LEVEL tokens only. Simulation-specific tokens
 * are defined in their respective modules (e.g., simulations/debate/tokens.ts).
 *
 * The interface layer (container-config.ts) is responsible for importing and
 * registering simulation-specific tokens - this keeps shared/ free of
 * simulation dependencies.
 *
 * Usage in registration:
 *   container.register(Tokens.Logger.symbol, { useClass: StructuredLogger });
 *
 * Usage in injection:
 *   @inject(Tokens.Logger.symbol) private logger: ILogger
 *
 * Usage in resolution:
 *   resolve(Tokens.Logger) // returns ILogger
 */

import type { CheckoutSimulationHandler } from '../application/handlers/CheckoutSimulationHandler';
// Application layer - buses
import type { ICommandBus } from '../application/handlers/CommandBus';
import type { CreateArgumentHandler } from '../application/handlers/CreateArgumentHandler';
import type { CreateCitationHandler } from '../application/handlers/CreateCitationHandler';
import type {
  CastApprovalVoteHandler,
  CreateDecisionHandler,
  FinalizeDecisionHandler,
  GetDecisionHandler,
  GetDecisionLogHandler,
  GetProposalEvaluationsHandler,
  GetVotingStatusHandler,
  ListProposalsHandler,
  RaiseObjectionHandler,
  ResolveObjectionHandler,
  SubmitEvaluationHandler,
  SubmitProposalHandler,
} from '../application/handlers/decision';
import type { GetArgumentChainHandler } from '../application/handlers/GetArgumentChainHandler';
import type { GetArgumentHandler } from '../application/handlers/GetArgumentHandler';
import type { GetCitationHandler } from '../application/handlers/GetCitationHandler';
import type { GetCitationStatsHandler } from '../application/handlers/GetCitationStatsHandler';
// Query handlers
import type { GetDebateHistoryHandler } from '../application/handlers/GetDebateHistoryHandler';
import type { InitializeDebateHandler } from '../application/handlers/InitializeDebateHandler';
// Command handlers
import type { InitializeRepositoryHandler } from '../application/handlers/InitializeRepositoryHandler';
import type { IQueryBus } from '../application/handlers/QueryBus';
import type { SubmitConcessionHandler } from '../application/handlers/SubmitConcessionHandler';
import type { SubmitRebuttalHandler } from '../application/handlers/SubmitRebuttalHandler';
import type { VoteToCloseHandler } from '../application/handlers/VoteToCloseHandler';
import type { IEventBus } from '../application/ports/IEventBus';
import type { ILogger } from '../application/ports/ILogger';
import type { IStorageInitializer } from '../application/ports/IStorageInitializer';
// Core interfaces (framework-level, no simulation dependencies)
import type { IAgentRepository } from '../core/repositories/IAgentRepository';
import type { ICitationRepository } from '../core/repositories/ICitationRepository';
import type { ISimulationCatalog } from '../core/repositories/ISimulationCatalog';
import type { ICryptoService } from '../core/services/ICryptoService';
import type { ITimestampService } from '../core/services/ITimestampService';
import type { SimulationTypeRegistry } from '../core/simulation/SimulationTypeRegistry';
import type { HashResolver } from '../infrastructure/storage/HashResolver';
// Infrastructure
import type { ObjectStorage } from '../infrastructure/storage/ObjectStorage';
import { createToken } from './injection';

/**
 * Framework-level typed injection tokens.
 * Does not include simulation-specific tokens (see DebateTokens).
 */
const FrameworkTokens = {
  // Core Repositories (shared across simulations)
  AgentRepository: createToken<IAgentRepository>('AgentRepository'),
  CitationRepository: createToken<ICitationRepository>('CitationRepository'),
  SimulationCatalog: createToken<ISimulationCatalog>('SimulationCatalog'),

  // Core Services
  CryptoService: createToken<ICryptoService>('CryptoService'),
  TimestampService: createToken<ITimestampService>('TimestampService'),
  SimulationTypeRegistry: createToken<SimulationTypeRegistry>(
    'SimulationTypeRegistry'
  ),

  // Infrastructure
  ObjectStorage: createToken<ObjectStorage>('ObjectStorage'),
  EventBus: createToken<IEventBus>('EventBus'),
  Logger: createToken<ILogger>('Logger'),
  HashResolver: createToken<HashResolver>('HashResolver'),
  StorageInitializer: createToken<IStorageInitializer>('StorageInitializer'),

  // Application Layer - Buses
  CommandBus: createToken<ICommandBus>('CommandBus'),
  QueryBus: createToken<IQueryBus>('QueryBus'),

  // Command Handlers
  InitializeRepositoryHandler: createToken<InitializeRepositoryHandler>(
    'InitializeRepositoryHandler'
  ),
  InitializeDebateHandler: createToken<InitializeDebateHandler>(
    'InitializeDebateHandler'
  ),
  CreateArgumentHandler: createToken<CreateArgumentHandler>(
    'CreateArgumentHandler'
  ),
  SubmitRebuttalHandler: createToken<SubmitRebuttalHandler>(
    'SubmitRebuttalHandler'
  ),
  SubmitConcessionHandler: createToken<SubmitConcessionHandler>(
    'SubmitConcessionHandler'
  ),
  VoteToCloseHandler: createToken<VoteToCloseHandler>('VoteToCloseHandler'),
  CheckoutSimulationHandler: createToken<CheckoutSimulationHandler>(
    'CheckoutSimulationHandler'
  ),
  CreateCitationHandler: createToken<CreateCitationHandler>(
    'CreateCitationHandler'
  ),
  DecisionCreateHandler: createToken<CreateDecisionHandler>(
    'DecisionCreateHandler'
  ),
  DecisionProposeHandler: createToken<SubmitProposalHandler>(
    'DecisionProposeHandler'
  ),
  DecisionEvaluateHandler: createToken<SubmitEvaluationHandler>(
    'DecisionEvaluateHandler'
  ),
  DecisionObjectHandler: createToken<RaiseObjectionHandler>(
    'DecisionObjectHandler'
  ),
  DecisionResolveHandler: createToken<ResolveObjectionHandler>(
    'DecisionResolveHandler'
  ),
  DecisionApproveHandler: createToken<CastApprovalVoteHandler>(
    'DecisionApproveHandler'
  ),
  DecisionDecideHandler: createToken<FinalizeDecisionHandler>(
    'DecisionDecideHandler'
  ),

  // Query Handlers
  GetDebateHistoryHandler: createToken<GetDebateHistoryHandler>(
    'GetDebateHistoryHandler'
  ),
  GetArgumentHandler: createToken<GetArgumentHandler>('GetArgumentHandler'),
  GetArgumentChainHandler: createToken<GetArgumentChainHandler>(
    'GetArgumentChainHandler'
  ),
  GetCitationHandler: createToken<GetCitationHandler>('GetCitationHandler'),
  GetCitationStatsHandler: createToken<GetCitationStatsHandler>(
    'GetCitationStatsHandler'
  ),
  DecisionGetHandler: createToken<GetDecisionHandler>('DecisionGetHandler'),
  DecisionGetLogHandler: createToken<GetDecisionLogHandler>(
    'DecisionGetLogHandler'
  ),
  DecisionListProposalsHandler: createToken<ListProposalsHandler>(
    'DecisionListProposalsHandler'
  ),
  DecisionGetProposalEvaluationsHandler:
    createToken<GetProposalEvaluationsHandler>(
      'DecisionGetProposalEvaluationsHandler'
    ),
  DecisionGetVotingStatusHandler: createToken<GetVotingStatusHandler>(
    'DecisionGetVotingStatusHandler'
  ),
} as const;

/**
 * Framework-level typed injection tokens.
 * Simulation-specific tokens should be imported directly from their modules.
 */
export const Tokens = FrameworkTokens;
