import { describe, expect, it } from 'vitest';
import { ListProposalsHandler } from '../../../../../src/application/handlers/decision/ListProposalsHandler';
import { SimulationIdGenerator } from '../../../../../src/core/value-objects/SimulationId';
import { StorageError } from '../../../../../src/shared/errors';
import { err, ok } from '../../../../../src/shared/result';
import type {
  Proposal,
  ProposalId,
} from '../../../../../src/simulations/decision';
import {
  createDecisionQueryFakes,
  createDecisionRecordRepositoryFake,
} from '../../../../helpers/decision-handler-fakes';
import { expectErr, expectOk } from '../../../../helpers/result-assertions';

function setup() {
  const fakes = createDecisionQueryFakes();
  const proposalRepo = createDecisionRecordRepositoryFake<
    ProposalId,
    Proposal
  >();
  const handler = new ListProposalsHandler(fakes.decisionRepo, proposalRepo);
  return { ...fakes, handler, proposalRepo };
}

describe('ListProposalsHandler', () => {
  it('returns only listed proposals in aggregate order from one batch', async () => {
    const { handler, proposalRepo, first, second, unlisted } = setup();
    proposalRepo.findByIds.mockResolvedValue(
      ok(
        new Map([
          [second.id, second],
          [unlisted.id, unlisted],
          [first.id, first],
        ])
      )
    );

    expect(expectOk(await handler.handle({}))).toEqual([first, second]);
    expect(proposalRepo.findByIds).toHaveBeenCalledExactlyOnceWith([
      first.id,
      second.id,
    ]);
    expect(proposalRepo.findById).not.toHaveBeenCalled();
  });

  it('returns an empty list for a decision with no proposals', async () => {
    const { handler, decisionRepo, decision, proposalRepo } = setup();
    decisionRepo.findById.mockResolvedValue(ok(decision));

    expect(
      expectOk(await handler.handle({ simulationId: decision.id }))
    ).toEqual([]);
    expect(proposalRepo.findByIds).not.toHaveBeenCalled();
  });

  it('returns an error when a listed proposal is absent', async () => {
    const { handler } = setup();

    expect(expectErr(await handler.handle({}))).toBeInstanceOf(StorageError);
  });

  it.each(['wrong record', 'wrong decision'])(
    'returns a storage error for a batch with the %s',
    async (kind) => {
      const { handler, proposalRepo, first, second } = setup();
      const simulationId = expectOk(
        SimulationIdGenerator.fromHash('a'.repeat(64))
      );
      const record =
        kind === 'wrong record' ? first : { ...second, simulationId };
      proposalRepo.findByIds.mockResolvedValue(
        ok(
          new Map([
            [first.id, first],
            [second.id, record],
          ])
        )
      );

      expect(expectErr(await handler.handle({}))).toBeInstanceOf(StorageError);
    }
  );

  it('does not read proposals if the decision lookup fails', async () => {
    const { handler, decisionRepo, proposalRepo } = setup();
    const failure = new StorageError('Cannot read decision', 'getActive');
    decisionRepo.getActive.mockResolvedValue(err(failure));

    expect(expectErr(await handler.handle({}))).toBe(failure);
    expect(proposalRepo.findByIds).not.toHaveBeenCalled();
  });
});
