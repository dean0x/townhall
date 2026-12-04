import { describe, expect, it, vi } from 'vitest';
import { GetDecisionLogHandler } from '../../../../../src/application/handlers/decision/GetDecisionLogHandler';
import { TimestampGenerator } from '../../../../../src/core/value-objects/Timestamp';
import { StorageError } from '../../../../../src/shared/errors';
import { ok } from '../../../../../src/shared/result';
import {
  Evaluation,
  EvaluationSentiment,
  Objection,
  ObjectionSeverity,
} from '../../../../../src/simulations/decision';
import { createDecisionWriteHandlerFakes } from '../../../../helpers/decision-handler-fakes';
import { expectErr, expectOk } from '../../../../helpers/result-assertions';

function setup() {
  const { decision, proposal, decisionRepo, cryptoService } =
    createDecisionWriteHandlerFakes(1);
  const first = proposal('Plant trees');
  const unlisted = proposal('Add a pond');
  const fields = {
    simulationId: decision.id,
    agentId: first.agentId,
    targetProposalId: first.id,
  };
  const evaluation = expectOk(
    Evaluation.create(
      {
        ...fields,
        sentiment: EvaluationSentiment.SUPPORTIVE,
        textContent: 'Trees give shade.',
        timestamp: TimestampGenerator.fromDate(
          new Date('2026-12-04T11:30:00Z')
        ),
      },
      cryptoService
    )
  );
  const objection = expectOk(
    Objection.create(
      {
        ...fields,
        severity: ObjectionSeverity.BLOCKING,
        textContent: 'Check the cost.',
        timestamp: TimestampGenerator.fromDate(
          new Date('2026-12-04T11:00:00Z')
        ),
      },
      cryptoService
    )
  );
  const proposed = expectOk(decision.recordProposal(first));
  const evaluated = expectOk(proposed.recordEvaluation(evaluation));
  decisionRepo.findById.mockResolvedValue(
    ok(expectOk(evaluated.recordObjection(objection)))
  );
  const proposals = vi.fn(async () =>
    ok(
      new Map([
        [unlisted.id, unlisted],
        [first.id, first],
      ])
    )
  );
  const evaluations = vi.fn(async () =>
    ok(new Map([[evaluation.id, evaluation]]))
  );
  const objections = vi.fn(async () =>
    ok(new Map([[objection.id, objection]]))
  );
  const handler = new GetDecisionLogHandler(
    decisionRepo,
    { findByIds: proposals },
    { findByIds: evaluations },
    { findByIds: objections }
  );
  return {
    handler,
    query: { simulationId: decision.id },
    topic: decision.topic,
    first,
    evaluation,
    objection,
    batches: [
      { read: objections, id: objection.id },
      { read: proposals, id: first.id },
      { read: evaluations, id: evaluation.id },
    ],
    objections,
  };
}

describe('GetDecisionLogHandler', () => {
  it('merges only listed records in time order from one batch per type', async () => {
    const { handler, query, topic, first, evaluation, objection, batches } =
      setup();
    const log = expectOk(await handler.handle(query));

    expect(log).toEqual({
      topic,
      entries: [
        {
          id: objection.id,
          kind: 'objection',
          text: 'Check the cost.',
          timestamp: objection.timestamp,
        },
        {
          id: evaluation.id,
          kind: 'evaluation',
          text: 'Trees give shade.',
          timestamp: evaluation.timestamp,
        },
        {
          id: first.id,
          kind: 'proposal',
          text: 'Plant trees',
          timestamp: first.timestamp,
        },
      ],
    });
    for (const { read, id } of batches) {
      expect(read).toHaveBeenCalledExactlyOnceWith([id]);
    }
  });

  it('returns an error when a listed record is missing', async () => {
    const { handler, query, objections } = setup();
    objections.mockResolvedValueOnce(ok(new Map()));
    expect(expectErr(await handler.handle(query))).toBeInstanceOf(StorageError);
  });
});
