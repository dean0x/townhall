/**
 * ARCHITECTURE: Dependency injection configuration for CLI
 * Pattern: Composition root pattern
 * Rationale: Wire up all dependencies at application startup
 *
 * This is the composition root where framework tokens and simulation-specific
 * tokens are merged. The interface layer is the appropriate place for this
 * cross-boundary import.
 */

import { container } from 'tsyringe';
import { resolve } from '../../shared/injection';
import { Tokens as FrameworkTokens } from '../../shared/tokens';
// Debate services
import {
  ArgumentValidator,
  RelationshipBuilder,
  VoteCalculator,
} from '../../simulations/debate';
import { registerDebateSimulationType } from '../../simulations/debate/register';
import { DebateTokens } from '../../simulations/debate/tokens';
import {
  DecisionRelationshipBuilder,
  DecisionRelationshipValidator,
  DecisionVoteCalculator,
  ProposalValidator,
} from '../../simulations/decision';
import { registerDecisionSimulationType } from '../../simulations/decision/register';
import { DecisionTokens } from '../../simulations/decision/tokens';

/**
 * Merged tokens for CLI use - combines framework and simulation tokens.
 * This is the single place where cross-boundary token merging happens.
 */
export const Tokens = {
  ...FrameworkTokens,
  ...DebateTokens,
  ...DecisionTokens,
} as const;

import { CheckoutSimulationHandler } from '../../application/handlers/CheckoutSimulationHandler';
// Application layer
import { CommandBus } from '../../application/handlers/CommandBus';
import { CreateArgumentHandler } from '../../application/handlers/CreateArgumentHandler';
import { CreateCitationHandler } from '../../application/handlers/CreateCitationHandler';
import {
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
} from '../../application/handlers/decision';
import { GetArgumentChainHandler } from '../../application/handlers/GetArgumentChainHandler';
import { GetArgumentHandler } from '../../application/handlers/GetArgumentHandler';
import { GetCitationHandler } from '../../application/handlers/GetCitationHandler';
import { GetCitationStatsHandler } from '../../application/handlers/GetCitationStatsHandler';
import { GetDebateHistoryHandler } from '../../application/handlers/GetDebateHistoryHandler';
import { InitializeDebateHandler } from '../../application/handlers/InitializeDebateHandler';
import { InitializeRepositoryHandler } from '../../application/handlers/InitializeRepositoryHandler';
import { QueryBus } from '../../application/handlers/QueryBus';
import { SubmitConcessionHandler } from '../../application/handlers/SubmitConcessionHandler';
import { SubmitRebuttalHandler } from '../../application/handlers/SubmitRebuttalHandler';
import { VoteToCloseHandler } from '../../application/handlers/VoteToCloseHandler';
import { RelationshipGraph } from '../../core/relationships';
import { createSimulationTypeRegistry } from '../../core/simulation';
import { GenericVoteCalculator } from '../../core/voting';
import { NodeCryptoService } from '../../infrastructure/crypto/NodeCryptoService';
import { InMemoryEventBus } from '../../infrastructure/events/InMemoryEventBus';
import { StructuredLogger } from '../../infrastructure/logging/StructuredLogger';
import { FileDecisionRecordRepository } from '../../infrastructure/storage/decision/FileDecisionRecordRepository';
import { FileDecisionRepository } from '../../infrastructure/storage/decision/FileDecisionRepository';
import {
  evaluationRecordCodec,
  objectionRecordCodec,
  proposalRecordCodec,
} from '../../infrastructure/storage/decision/schemas';
import { FileAgentRepository } from '../../infrastructure/storage/FileAgentRepository';
import { FileArgumentRepository } from '../../infrastructure/storage/FileArgumentRepository';
import { FileCitationRepository } from '../../infrastructure/storage/FileCitationRepository';
import { FileSimulationCatalog } from '../../infrastructure/storage/FileSimulationCatalog';
import { FileSimulationRepository } from '../../infrastructure/storage/FileSimulationRepository';
import { HashResolver } from '../../infrastructure/storage/HashResolver';
// Infrastructure
import { ObjectStorage } from '../../infrastructure/storage/ObjectStorage';
import { SystemTimestampService } from '../../infrastructure/time/SystemTimestampService';

export function configureContainer(
  options: { readonly debug?: boolean } = {}
): typeof container {
  container.register(Tokens.Logger.symbol, {
    useFactory: () =>
      new StructuredLogger(
        { component: 'townhall-cli' },
        options.debug ? 'debug' : 'warn'
      ),
  });

  const registry = createSimulationTypeRegistry();
  for (const register of [
    registerDebateSimulationType,
    registerDecisionSimulationType,
  ]) {
    const result = register(registry);
    if (result.isErr()) {
      resolve(Tokens.Logger).error(
        'Simulation type registration failed',
        result.error
      );
      throw result.error;
    }
  }
  container.register(Tokens.SimulationTypeRegistry.symbol, {
    useValue: registry,
  });

  // Core services (no dependencies)
  container.register(Tokens.ArgumentValidator.symbol, {
    useClass: ArgumentValidator,
  });
  container.register(Tokens.RelationshipBuilder.symbol, {
    useClass: RelationshipBuilder,
  });
  container.register(Tokens.VoteCalculator.symbol, {
    useClass: VoteCalculator,
  });

  // Infrastructure - Application ports
  container.register(Tokens.CryptoService.symbol, {
    useClass: NodeCryptoService,
  });
  container.register(Tokens.TimestampService.symbol, {
    useClass: SystemTimestampService,
  });

  const decisionRelationships = new DecisionRelationshipBuilder(
    new RelationshipGraph(),
    new DecisionRelationshipValidator()
  );
  container.register(Tokens.DecisionRelationshipBuilder.symbol, {
    useValue: decisionRelationships,
  });
  container.register(Tokens.DecisionProposalValidator.symbol, {
    useValue: new ProposalValidator(decisionRelationships),
  });
  container.register(Tokens.DecisionVoteCalculator.symbol, {
    useValue: new DecisionVoteCalculator(new GenericVoteCalculator()),
  });

  // Infrastructure - Storage and repositories
  const basePath = '.townhall';
  const objectStorage = new ObjectStorage(basePath);
  container.register(Tokens.ObjectStorage.symbol, {
    useValue: objectStorage,
  });
  // Register ObjectStorage as IStorageInitializer for application layer
  container.register(Tokens.StorageInitializer.symbol, {
    useValue: objectStorage,
  });
  container.register(Tokens.HashResolver.symbol, { useClass: HashResolver });
  container.register(Tokens.ArgumentRepository.symbol, {
    useClass: FileArgumentRepository,
  });
  container.register(Tokens.SimulationRepository.symbol, {
    useValue: new FileSimulationRepository(objectStorage, basePath),
  });
  container.register(Tokens.DecisionRepository.symbol, {
    useValue: new FileDecisionRepository(objectStorage, basePath),
  });
  container.register(Tokens.SimulationCatalog.symbol, {
    useValue: new FileSimulationCatalog(objectStorage, basePath),
  });
  const crypto = resolve(Tokens.CryptoService);
  container.register(Tokens.DecisionProposalRepository.symbol, {
    useValue: new FileDecisionRecordRepository(
      objectStorage,
      crypto,
      proposalRecordCodec
    ),
  });
  container.register(Tokens.DecisionEvaluationRepository.symbol, {
    useValue: new FileDecisionRecordRepository(
      objectStorage,
      crypto,
      evaluationRecordCodec
    ),
  });
  container.register(Tokens.DecisionObjectionRepository.symbol, {
    useValue: new FileDecisionRecordRepository(
      objectStorage,
      crypto,
      objectionRecordCodec
    ),
  });
  container.register(Tokens.AgentRepository.symbol, {
    useClass: FileAgentRepository,
  });
  container.register(Tokens.CitationRepository.symbol, {
    useClass: FileCitationRepository,
  });
  container.register(Tokens.EventBus.symbol, { useClass: InMemoryEventBus });

  // Application layer - handlers
  container.register(Tokens.InitializeRepositoryHandler.symbol, {
    useClass: InitializeRepositoryHandler,
  });
  container.register(Tokens.InitializeDebateHandler.symbol, {
    useClass: InitializeDebateHandler,
  });
  container.register(Tokens.CreateArgumentHandler.symbol, {
    useClass: CreateArgumentHandler,
  });
  container.register(Tokens.GetDebateHistoryHandler.symbol, {
    useClass: GetDebateHistoryHandler,
  });
  container.register(Tokens.SubmitRebuttalHandler.symbol, {
    useClass: SubmitRebuttalHandler,
  });
  container.register(Tokens.SubmitConcessionHandler.symbol, {
    useClass: SubmitConcessionHandler,
  });
  container.register(Tokens.VoteToCloseHandler.symbol, {
    useClass: VoteToCloseHandler,
  });
  container.register(Tokens.CheckoutSimulationHandler.symbol, {
    useClass: CheckoutSimulationHandler,
  });
  container.register(Tokens.GetArgumentHandler.symbol, {
    useClass: GetArgumentHandler,
  });
  container.register(Tokens.GetArgumentChainHandler.symbol, {
    useClass: GetArgumentChainHandler,
  });
  container.register(Tokens.CreateCitationHandler.symbol, {
    useClass: CreateCitationHandler,
  });
  container.register(Tokens.GetCitationHandler.symbol, {
    useClass: GetCitationHandler,
  });
  container.register(Tokens.GetCitationStatsHandler.symbol, {
    useClass: GetCitationStatsHandler,
  });

  container.register(Tokens.DecisionCreateHandler.symbol, {
    useClass: CreateDecisionHandler,
  });
  container.register(Tokens.DecisionProposeHandler.symbol, {
    useClass: SubmitProposalHandler,
  });
  container.register(Tokens.DecisionEvaluateHandler.symbol, {
    useClass: SubmitEvaluationHandler,
  });
  container.register(Tokens.DecisionObjectHandler.symbol, {
    useClass: RaiseObjectionHandler,
  });
  container.register(Tokens.DecisionResolveHandler.symbol, {
    useClass: ResolveObjectionHandler,
  });
  container.register(Tokens.DecisionApproveHandler.symbol, {
    useClass: CastApprovalVoteHandler,
  });
  container.register(Tokens.DecisionDecideHandler.symbol, {
    useClass: FinalizeDecisionHandler,
  });
  container.register(Tokens.DecisionGetHandler.symbol, {
    useClass: GetDecisionHandler,
  });
  container.register(Tokens.DecisionGetLogHandler.symbol, {
    useClass: GetDecisionLogHandler,
  });
  container.register(Tokens.DecisionListProposalsHandler.symbol, {
    useClass: ListProposalsHandler,
  });
  container.register(Tokens.DecisionGetProposalEvaluationsHandler.symbol, {
    useClass: GetProposalEvaluationsHandler,
  });
  container.register(Tokens.DecisionGetVotingStatusHandler.symbol, {
    useClass: GetVotingStatusHandler,
  });

  // Application layer - buses with handler registration
  container.register(Tokens.CommandBus.symbol, {
    useFactory: () => {
      const commandBus = new CommandBus();
      // Register command handlers (using typed resolve for type safety)
      commandBus.register(
        'InitializeRepositoryCommand',
        resolve(Tokens.InitializeRepositoryHandler)
      );
      commandBus.register(
        'InitializeDebateCommand',
        resolve(Tokens.InitializeDebateHandler)
      );
      commandBus.register(
        'CreateArgumentCommand',
        resolve(Tokens.CreateArgumentHandler)
      );
      commandBus.register(
        'SubmitRebuttalCommand',
        resolve(Tokens.SubmitRebuttalHandler)
      );
      commandBus.register(
        'SubmitConcessionCommand',
        resolve(Tokens.SubmitConcessionHandler)
      );
      commandBus.register(
        'VoteToCloseCommand',
        resolve(Tokens.VoteToCloseHandler)
      );
      commandBus.register(
        'CheckoutSimulationCommand',
        resolve(Tokens.CheckoutSimulationHandler)
      );
      commandBus.register(
        'CreateCitationCommand',
        resolve(Tokens.CreateCitationHandler)
      );
      commandBus.register(
        'CreateDecisionCommand',
        resolve(Tokens.DecisionCreateHandler)
      );
      commandBus.register(
        'SubmitProposalCommand',
        resolve(Tokens.DecisionProposeHandler)
      );
      commandBus.register(
        'SubmitEvaluationCommand',
        resolve(Tokens.DecisionEvaluateHandler)
      );
      commandBus.register(
        'RaiseObjectionCommand',
        resolve(Tokens.DecisionObjectHandler)
      );
      commandBus.register(
        'ResolveObjectionCommand',
        resolve(Tokens.DecisionResolveHandler)
      );
      commandBus.register(
        'CastApprovalVoteCommand',
        resolve(Tokens.DecisionApproveHandler)
      );
      commandBus.register(
        'FinalizeDecisionCommand',
        resolve(Tokens.DecisionDecideHandler)
      );
      return commandBus;
    },
  });

  container.register(Tokens.QueryBus.symbol, {
    useFactory: () => {
      const queryBus = new QueryBus();
      // Register query handlers (using typed resolve for type safety)
      queryBus.register(
        'GetDebateHistoryQuery',
        resolve(Tokens.GetDebateHistoryHandler)
      );
      queryBus.register('GetArgumentQuery', resolve(Tokens.GetArgumentHandler));
      queryBus.register(
        'GetArgumentChainQuery',
        resolve(Tokens.GetArgumentChainHandler)
      );
      queryBus.register('GetCitationQuery', resolve(Tokens.GetCitationHandler));
      queryBus.register(
        'GetCitationStatsQuery',
        resolve(Tokens.GetCitationStatsHandler)
      );
      queryBus.register('GetDecisionQuery', resolve(Tokens.DecisionGetHandler));
      queryBus.register(
        'GetDecisionLogQuery',
        resolve(Tokens.DecisionGetLogHandler)
      );
      queryBus.register(
        'ListProposalsQuery',
        resolve(Tokens.DecisionListProposalsHandler)
      );
      queryBus.register(
        'GetProposalEvaluationsQuery',
        resolve(Tokens.DecisionGetProposalEvaluationsHandler)
      );
      queryBus.register(
        'GetVotingStatusQuery',
        resolve(Tokens.DecisionGetVotingStatusHandler)
      );
      return queryBus;
    },
  });

  return container;
}
