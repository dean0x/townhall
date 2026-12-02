/**
 * ARCHITECTURE: Interface layer - Argument command (refactored)
 * Pattern: Complex command adapter with Result-based error handling
 * Rationale: Handles different argument types with proper error propagation
 */

import { type Command, Option } from 'commander';
import type { CreateArgumentCommand } from '../../../application/commands/CreateArgumentCommand';
import type { ICommandBus } from '../../../application/handlers/CommandBus';
import type { CreateArgumentResult } from '../../../application/handlers/CreateArgumentHandler';
import { AgentIdGenerator } from '../../../core/value-objects/AgentId';
import { CitationId } from '../../../core/value-objects/CitationId';
import { type DomainError, ValidationError } from '../../../shared/errors';
import { err, ok, type Result } from '../../../shared/result';
import type {
  ArgumentContent,
  ArgumentType,
} from '../../../simulations/debate';
import { BaseCommand, type CommandContext } from '../base/BaseCommand';

interface ArgumentOptions {
  agent: string;
  type: ArgumentType;
  premise?: string[];
  conclusion?: string;
  observation?: string[];
  generalization?: string;
  confidence?: number;
  evidence?: string[];
  relevance?: string[];
  citation?: string[];
  claim?: string;
  methodology?: string;
  cites?: string[]; // Citation IDs to reference
}

interface ValidatedArgumentOptions {
  agentId: string;
  type: ArgumentType;
  content: ArgumentContent;
  citationIds?: CitationId[];
}

export class ArgumentCommand extends BaseCommand {
  constructor(
    private readonly commandBus: ICommandBus,
    context: CommandContext
  ) {
    super('argument', 'Submit a structured argument to the debate', context);
  }

  protected setupOptions(command: Command): void {
    command
      .requiredOption('--agent <uuid>', 'Agent UUID from MD file frontmatter')
      .addOption(
        new Option('--type <type>', 'Argument type')
          .choices(['deductive', 'inductive', 'empirical'])
          .makeOptionMandatory()
      )

      // Deductive options
      .option(
        '--premise <premise...>',
        'Premises for deductive arguments (minimum 2)'
      )
      .option('--conclusion <conclusion>', 'Conclusion for deductive arguments')

      // Inductive options
      .option(
        '--observation <observation...>',
        'Observations for inductive arguments (minimum 2)'
      )
      .option(
        '--generalization <generalization>',
        'Generalization for inductive arguments'
      )
      .option(
        '--confidence <number>',
        'Confidence level (0-1) for inductive arguments',
        parseFloat
      )

      // Empirical options
      .option(
        '--evidence <evidence...>',
        'Evidence sources for empirical arguments'
      )
      .option(
        '--relevance <relevance...>',
        'Relevance description for each evidence (required for empirical)'
      )
      .option('--citation <citation...>', 'Citations for evidence (optional)')
      .option('--claim <claim>', 'Claim for empirical arguments')
      .option('--methodology <methodology>', 'Research methodology (optional)')

      // Citation references (for all argument types)
      .option(
        '--cites <ids...>',
        'Citation IDs to reference (supports short IDs)'
      );
  }

  protected validateOptions(
    options: ArgumentOptions
  ): Result<ValidatedArgumentOptions, ValidationError> {
    // Validate agent ID format
    const agentIdResult = this.validateAgentId(options.agent);
    if (agentIdResult.isErr()) {
      return err(agentIdResult.error);
    }

    // Build and validate argument content based on type
    const contentResult = this.buildArgumentContent(options);
    if (contentResult.isErr()) {
      return err(contentResult.error);
    }

    const citationIds = options.cites?.map((id) => CitationId.fromString(id));
    return ok({
      agentId: agentIdResult.value,
      type: options.type,
      content: contentResult.value,
      ...(citationIds && { citationIds }),
    });
  }

  protected async execute(
    validatedOptions: ValidatedArgumentOptions
  ): Promise<Result<void, DomainError>> {
    this.context.logger.info('Creating argument', {
      agentId: validatedOptions.agentId,
      type: validatedOptions.type,
    });

    const agentIdResult = AgentIdGenerator.fromString(validatedOptions.agentId);
    if (agentIdResult.isErr()) {
      return err(agentIdResult.error);
    }

    const command: CreateArgumentCommand = {
      agentId: agentIdResult.value,
      type: validatedOptions.type,
      content: validatedOptions.content,
      ...(validatedOptions.citationIds && {
        citationIds: validatedOptions.citationIds,
      }),
    };

    const result = await this.commandBus.execute<
      CreateArgumentCommand,
      CreateArgumentResult
    >(command, 'CreateArgumentCommand');

    if (result.isErr()) {
      return err(result.error as DomainError);
    }

    const argument = result.value;
    this.displaySuccess('Argument created', {
      ID: `${argument.argumentId.slice(0, 12)}... (short: ${argument.shortHash})`,
      Agent: validatedOptions.agentId,
      Type: validatedOptions.type,
      Sequence: argument.sequenceNumber,
      Timestamp: new Date(argument.timestamp).toLocaleString(),
    });

    this.context.logger.info('Argument created successfully', {
      argumentId: argument.argumentId,
      sequenceNumber: argument.sequenceNumber,
    });

    return ok(undefined);
  }

  private validateAgentId(agentId: string): Result<string, ValidationError> {
    try {
      // Validate format
      AgentIdGenerator.fromString(agentId);
      return ok(agentId);
    } catch (error) {
      return err(
        new ValidationError(
          `Invalid agent ID format: ${agentId}. Must be a valid UUID`,
          'agent'
        )
      );
    }
  }

  private buildArgumentContent(
    options: ArgumentOptions
  ): Result<ArgumentContent, ValidationError> {
    switch (options.type) {
      case 'deductive':
        return this.buildDeductiveContent(options);
      case 'inductive':
        return this.buildInductiveContent(options);
      case 'empirical':
        return this.buildEmpiricalContent(options);
      default:
        return err(
          new ValidationError(
            `Unsupported argument type: ${options.type}`,
            'type'
          )
        );
    }
  }

  private buildDeductiveContent(
    options: ArgumentOptions
  ): Result<ArgumentContent, ValidationError> {
    if (!options.premise || options.premise.length < 2) {
      return err(
        new ValidationError(
          'Deductive arguments require at least 2 premises',
          'premise'
        )
      );
    }

    if (!options.conclusion) {
      return err(
        new ValidationError(
          'Deductive arguments require a conclusion',
          'conclusion'
        )
      );
    }

    return ok({
      text: options.conclusion,
      structure: {
        premises: options.premise,
        conclusion: options.conclusion,
      },
    });
  }

  private buildInductiveContent(
    options: ArgumentOptions
  ): Result<ArgumentContent, ValidationError> {
    if (!options.observation || options.observation.length < 2) {
      return err(
        new ValidationError(
          'Inductive arguments require at least 2 observations',
          'observation'
        )
      );
    }

    if (!options.generalization) {
      return err(
        new ValidationError(
          'Inductive arguments require a generalization',
          'generalization'
        )
      );
    }

    const confidence = options.confidence ?? 0.75;
    if (confidence < 0 || confidence > 1) {
      return err(
        new ValidationError('Confidence must be between 0 and 1', 'confidence')
      );
    }

    return ok({
      text: options.generalization,
      structure: {
        observations: options.observation,
        generalization: options.generalization,
        confidence,
      },
    });
  }

  private buildEmpiricalContent(
    options: ArgumentOptions
  ): Result<ArgumentContent, ValidationError> {
    if (!options.evidence || options.evidence.length === 0) {
      return err(
        new ValidationError(
          'Empirical arguments require at least one evidence source',
          'evidence'
        )
      );
    }

    if (!options.claim) {
      return err(
        new ValidationError('Empirical arguments require a claim', 'claim')
      );
    }

    const { evidence: sources, relevance } = options;
    const invalidRelevance = () =>
      err(
        new ValidationError(
          `Empirical arguments require --relevance for each evidence source (expected ${sources.length}, got ${relevance?.length || 0})`,
          'relevance'
        )
      );
    if (!relevance || relevance.length !== sources.length) {
      return invalidRelevance();
    }

    const evidence: { source: string; relevance: string; citation?: string }[] =
      [];
    for (const [index, source] of sources.entries()) {
      const relevanceForSource = relevance[index];
      if (relevanceForSource === undefined) {
        return invalidRelevance();
      }
      const citation = options.citation?.[index];
      evidence.push({
        source,
        relevance: relevanceForSource,
        ...(citation ? { citation } : {}),
      });
    }

    return ok({
      text: options.claim,
      structure: {
        claim: options.claim,
        evidence,
        methodology: options.methodology || 'Direct observation',
      },
    });
  }
}
