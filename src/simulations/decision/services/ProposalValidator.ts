import type { IRelationship } from '../../../core/relationships';
import { ValidationError } from '../../../shared/errors';
import { err, ok, type Result } from '../../../shared/result';
import { INVISIBLE_FORMAT_CHARS } from '../../../shared/text';
import type { DecisionSimulation } from '../DecisionSimulation';
import type { DecisionSimulationConfig } from '../DecisionSimulationConfig';
import { normalizeDecisionText } from '../entities/actionFields';
import type { Proposal } from '../entities/Proposal';
import type { DecisionRelationshipType } from '../value-objects/DecisionRelationshipType';
import type { ProposalId } from '../value-objects/ProposalId';
import type { DecisionRelationshipBuilder } from './RelationshipBuilder';

type ProposalFields = Pick<Proposal, 'title' | 'textContent' | 'category'>;
type DecisionRelationship = IRelationship<DecisionRelationshipType>;

/**
 * Check new proposals and whether a recorded proposal can receive votes.
 * @example
 * const validator = new ProposalValidator(relationshipBuilder);
 * const result = validator.validateProposal(proposal, existingProposals, sim.config);
 */
export class ProposalValidator {
  constructor(
    private readonly relationships: Pick<
      DecisionRelationshipBuilder,
      'findTargeting'
    >
  ) {}

  /** Check the candidate against the decision config and its recorded titles. */
  public validateProposal(
    proposal: ProposalFields,
    existingProposals: readonly Pick<Proposal, 'title'>[],
    config: DecisionSimulationConfig
  ): Result<void, ValidationError> {
    const { maxProposals, maxTitleLength, maxContentLength } = config;
    for (const [field, limit] of Object.entries({
      maxProposals,
      maxTitleLength,
      maxContentLength,
    })) {
      if (!Number.isInteger(limit) || limit < 1) {
        return err(
          new ValidationError(`${field} must be a positive integer`, field)
        );
      }
    }

    if (!(existingProposals.length < maxProposals)) {
      return err(
        new ValidationError(
          `A decision allows at most ${maxProposals} proposals`,
          'maxProposals'
        )
      );
    }

    return normalizeDecisionText(proposal.title, 'title', maxTitleLength)
      .andThen((title) => {
        const normalized = normalizeTitle(title);
        return existingProposals.some(
          (existing) => normalizeTitle(existing.title) === normalized
        )
          ? err(
              new ValidationError(
                'A proposal with this title is already recorded',
                'title'
              )
            )
          : ok(undefined);
      })
      .andThen(() =>
        normalizeDecisionText(
          proposal.textContent,
          'textContent',
          maxContentLength
        )
      )
      .andThen(() =>
        proposal.category === undefined
          ? ok(undefined)
          : normalizeDecisionText(proposal.category, 'category').map(
              () => undefined
            )
      );
  }

  /** Check if the proposal is recorded, not superseded, and free of disallowed blockers. */
  public canVoteOnProposal(
    proposalId: ProposalId,
    simulation: DecisionSimulation,
    relationships: readonly DecisionRelationship[]
  ): Result<boolean, ValidationError> {
    if (!simulation.proposalIds.includes(proposalId)) return ok(false);

    return this.isSuperseded(proposalId, relationships).map(
      (superseded) =>
        !superseded &&
        (!simulation.config.requireNoBlockingObjections ||
          !simulation.hasOpenBlockingObjections(proposalId))
    );
  }

  /** Check for an incoming supersession edge in the decision graph. */
  public isSuperseded(
    proposalId: ProposalId,
    relationships: readonly DecisionRelationship[]
  ): Result<boolean, ValidationError> {
    return this.relationships
      .findTargeting(proposalId, relationships)
      .map((incoming) => incoming.some(({ type }) => type === 'supersedes'));
  }
}

/**
 * Make a title comparison key. Do not change the stored title.
 * Remove invisible format characters, trim, apply NFC, fold case (lowercase, uppercase, lowercase),
 * apply NFC again, and collapse whitespace.
 * The Turkish dotless "ı" (U+0131) folds to "i", so a title with "ı" can match one with "I" (a known limit).
 */
function normalizeTitle(title: string): string {
  return title
    .replace(INVISIBLE_FORMAT_CHARS, '')
    .trim()
    .normalize('NFC')
    .toLowerCase()
    .toUpperCase()
    .toLowerCase()
    .normalize('NFC')
    .replace(/\s+/gu, ' ');
}
