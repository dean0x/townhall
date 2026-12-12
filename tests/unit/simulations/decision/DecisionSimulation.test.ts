import { describe, expect, it } from 'vitest';
import { AgentIdGenerator } from '../../../../src/core/value-objects/AgentId';
import { TimestampGenerator } from '../../../../src/core/value-objects/Timestamp';
import {
  BusinessRuleError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../../../src/shared/errors';
import { ApprovalBallot } from '../../../../src/simulations/decision/ApprovalBallot';
import { phaseOf } from '../../../../src/simulations/decision/DecisionPhase';
import { DecisionSimulation } from '../../../../src/simulations/decision/DecisionSimulation';
import {
  DEFAULT_DECISION_CONFIG,
  MAX_DECISION_EVALUATIONS,
  MAX_DECISION_OBJECTIONS,
  MAX_DECISION_PARTICIPANTS,
  MAX_DECISION_PROPOSALS,
} from '../../../../src/simulations/decision/DecisionSimulationConfig';
import {
  Evaluation,
  EvaluationSentiment,
} from '../../../../src/simulations/decision/entities/Evaluation';
import {
  Objection,
  ObjectionSeverity,
} from '../../../../src/simulations/decision/entities/Objection';
import { Proposal } from '../../../../src/simulations/decision/entities/Proposal';
import { DecisionStatus } from '../../../../src/simulations/decision/value-objects/DecisionStatus';
import { EvaluationIdGenerator } from '../../../../src/simulations/decision/value-objects/EvaluationId';
import { ObjectionIdGenerator } from '../../../../src/simulations/decision/value-objects/ObjectionId';
import { ProposalIdGenerator } from '../../../../src/simulations/decision/value-objects/ProposalId';
import { MockCryptoService } from '../../../helpers/MockCryptoService';
import { expectErr, expectOk } from '../../../helpers/result-assertions';

const topic = 'Olympic park';
const createdAt = expectOk(
  TimestampGenerator.fromString('2026-12-03T18:29:00.000Z')
);
const cryptoService = new MockCryptoService();

function agent(index: number) {
  return expectOk(
    AgentIdGenerator.fromString(
      `00000000-0000-4000-8000-${index.toString(16).padStart(12, '0')}`
    )
  );
}

const author = agent(0);
const reviewer = agent(1);

function proposal(sim: DecisionSimulation, index = 1, agentId = author) {
  return expectOk(
    Proposal.create(
      {
        simulationId: sim.id,
        timestamp: createdAt,
        agentId,
        title: `Proposal ${index}`,
        textContent: 'Start with one site.',
      },
      cryptoService
    )
  );
}

function evaluation(target: Proposal, index = 1, agentId = reviewer) {
  return expectOk(
    Evaluation.create(
      {
        simulationId: target.simulationId,
        timestamp: createdAt,
        agentId,
        targetProposalId: target.id,
        textContent: `Assessment ${index}`,
        sentiment: EvaluationSentiment.CRITICAL,
      },
      cryptoService
    )
  );
}

function objection(
  target: Proposal,
  index = 1,
  severity = ObjectionSeverity.BLOCKING
) {
  return expectOk(
    Objection.create(
      {
        simulationId: target.simulationId,
        timestamp: createdAt,
        agentId: reviewer,
        targetProposalId: target.id,
        textContent: `Concern ${index}`,
        severity,
      },
      cryptoService
    )
  );
}

function withProposals(count: number, sim = create()) {
  for (let index = 0; index < count; index++) {
    sim = expectOk(sim.recordProposal(proposal(sim, index)));
  }
  return sim;
}

function create(config?: unknown) {
  return expectOk(
    DecisionSimulation.create({ topic, createdAt, cryptoService, config })
  );
}

function recordApproval(
  sim: DecisionSimulation,
  proposalId: Proposal['id'],
  agentId = author
) {
  return expectOk(
    sim.recordBallot({
      agentId,
      proposalIds: [proposalId],
      timestamp: createdAt,
    })
  );
}

describe('DecisionSimulation.create', () => {
  it('returns a frozen decision with a typed ID based on the trimmed topic', () => {
    const result = DecisionSimulation.create({
      topic: ` ${topic} `,
      createdAt,
      cryptoService,
    });

    expect(result.isOk()).toBe(true);
    const sim = expectOk(result);
    expect(sim).toMatchObject({
      id: '9cd775b25d68c54d597c97434f5389439e6dc3b00f32c6a2cf01c1a793c31811',
      type: 'decision',
      topic,
      createdAt,
      status: DecisionStatus.GATHERING_PROPOSALS,
      config: DEFAULT_DECISION_CONFIG,
      ballots: [],
      winningProposalId: null,
      decidedBy: null,
    });
    expect(Object.isFrozen(sim)).toBe(true);
  });

  it.each(['a', '😀'.repeat(500)])(
    'accepts topic length boundaries',
    (topic) => {
      const result = DecisionSimulation.create({
        topic,
        createdAt,
        cryptoService,
      });

      expect(expectOk(result).topic).toBe(topic);
    }
  );

  it.each([
    { label: 'zero characters', topic: '' },
    { label: 'only spaces', topic: '  ' },
    { label: '501 characters', topic: 'x'.repeat(501) },
    { label: 'NUL U+0000', topic: 'a\u0000b' },
    { label: 'DEL U+007F', topic: 'a\u007fb' },
    { label: 'C1 U+0085', topic: 'a\u0085b' },
    { label: 'a leading line feed', topic: '\nPark' },
  ])('rejects a topic with $label', ({ topic }) => {
    const result = DecisionSimulation.create({
      topic,
      createdAt,
      cryptoService,
    });

    expect(expectErr(result)).toMatchObject({ field: 'topic' });
  });

  it('returns a validation error for an incomplete config', () => {
    const result = DecisionSimulation.create({
      topic,
      createdAt,
      cryptoService,
      config: { minProposalsBeforeVoting: 1 },
    });

    expect(expectErr(result)).toBeInstanceOf(ValidationError);
  });

  it('copies a supplied config and freezes the copy', () => {
    const config = { ...DEFAULT_DECISION_CONFIG, minProposalsBeforeVoting: 1 };
    const sim = create(config);
    config.minProposalsBeforeVoting = 2;

    expect(sim.config.minProposalsBeforeVoting).toBe(1);
    expect(Object.isFrozen(sim.config)).toBe(true);
  });
});

describe('DecisionSimulation.reconstitute', () => {
  const voting = () => expectOk(withProposals(2).transitionToVoting());
  const entries = <T>(size: number, make: (index: number) => T) =>
    Array.from({ length: size }, (_, index) => make(index));
  const hash = (index: number) => index.toString(16).padStart(64, '0');
  const ballot = (proposalId: Proposal['id'], agentId = author) =>
    expectOk(
      ApprovalBallot.create({
        agentId,
        proposalIds: [proposalId],
        timestamp: createdAt,
      })
    );

  const target = proposal(voting(), 0);
  const ids = <T>(
    count: number,
    parse: (
      hash: string
    ) => import('../../../../src/shared/result').Result<T, ValidationError>
  ) => entries(count, (index) => expectOk(parse(hash(index))));

  it.each([
    ['proposals', MAX_DECISION_PROPOSALS],
    ['evaluations', MAX_DECISION_EVALUATIONS],
    ['objections', MAX_DECISION_OBJECTIONS],
    ['resolutions', 1],
    ['participants', MAX_DECISION_PARTICIPANTS],
    ['ballots', 2],
  ])('M3: accepts %s at the cap and rejects one more', (field, cap) => {
    const sim = voting();
    const objections = (n: number) =>
      ids(n, ObjectionIdGenerator.fromHash).map((objectionId) => ({
        objectionId,
        proposalId: target.id,
        agentId: author,
        severity: ObjectionSeverity.CONCERN,
      }));
    const load = (n: number) => {
      const lists = {
        proposals: () => ({
          proposalIds: ids(n, ProposalIdGenerator.fromHash),
        }),
        evaluations: () => ({
          evaluationIds: ids(n, EvaluationIdGenerator.fromHash),
        }),
        objections: () => ({ objections: objections(n) }),
        resolutions: () => ({
          objections: objections(1),
          resolutions: ids(n, ObjectionIdGenerator.fromHash).map(
            (objectionId) => ({
              objectionId,
              agentId: author,
              note: 'Resolved',
            })
          ),
        }),
        participants: () => ({ participantIds: entries(n, agent) }),
        ballots: () => ({
          participantIds: [author, reviewer],
          ballots: entries(n, (i) => ballot(target.id, agent(i))),
        }),
      };
      return DecisionSimulation.reconstitute({ ...sim, ...lists[field]() });
    };
    expectOk(load(cap));
    expect(expectErr(load(cap + 1))).toMatchObject({
      field,
      message: `Decision can have at most ${cap} ${field}`,
    });
  });

  it.each([
    ['duplicate ballot agents', [author, author], false],
    ['a ballot from a non-participant', [agent(2)], false],
    ['a ballot for an unlisted proposal', [author], true],
  ])('M4: rejects %s', (description, voters, unlisted) => {
    const sim = voting();
    const target = proposal(sim, unlisted ? 3 : 0);
    const result = DecisionSimulation.reconstitute({
      ...sim,
      participantIds: [author, reviewer],
      ballots: voters.map((voter) => ballot(target.id, voter)),
    });
    expect(expectErr(result), description).toBeInstanceOf(ValidationError);
  });

  it('rejects invalid topic, config, phase, winner and decider fields', () => {
    const sim = voting();
    const voted = { ...sim, ballots: [ballot(target.id)] };
    const decided = {
      ...voted,
      status: DecisionStatus.DECIDED,
      decidedBy: author,
    };
    const invalid = [
      { ...sim, topic: 'Bad\u0000topic' },
      { ...sim, config: { ...DEFAULT_DECISION_CONFIG, maxProposals: 0 } },
      { ...sim, proposalIds: [] },
      { ...sim, status: DecisionStatus.GATHERING_PROPOSALS },
      { ...voted, status: DecisionStatus.EVALUATING },
      { ...sim, decidedBy: author },
      { ...sim, winningProposalId: target.id },
      { ...decided, decidedBy: null },
      { ...decided, decidedBy: reviewer },
      { ...decided, ballots: [] },
      { ...decided, winningProposalId: proposal(sim, 3).id },
    ];
    for (const input of invalid) {
      expect(expectErr(DecisionSimulation.reconstitute(input))).toBeInstanceOf(
        ValidationError
      );
    }
  });

  it('rejects a stored ballot with repeated proposal IDs', () => {
    const entry = { ...ballot(target.id), proposalIds: [target.id, target.id] };
    expect(
      expectErr(
        DecisionSimulation.reconstitute({ ...voting(), ballots: [entry] })
      )
    ).toBeInstanceOf(ValidationError);
  });

  it('restores a decision with no winner and makes copies of its lists', () => {
    const proposalIds = [target.id];
    const ballots = [{ agentId: author, timestamp: createdAt, proposalIds }];
    const stored = {
      ...voting(),
      status: DecisionStatus.DECIDED,
      decidedBy: author,
      ballots,
    };
    const loaded = expectOk(DecisionSimulation.reconstitute(stored));
    ballots.pop();
    proposalIds.pop();
    expect(loaded.winningProposalId).toBeNull();
    expect(loaded.ballots).toEqual([ballot(target.id)]);
  });
});

describe('decision actions', () => {
  it('enters evaluation at the minimum and still accepts more proposals', () => {
    const start = create();
    const first = proposal(start);
    const one = expectOk(start.recordProposal(first));
    const two = expectOk(one.recordProposal(proposal(one, 2)));
    const three = expectOk(two.recordProposal(proposal(two, 3)));

    expect(start.proposalIds).toEqual([]);
    expect(one.proposalIds).toEqual([first.id]);
    expect(one.status).toBe(DecisionStatus.GATHERING_PROPOSALS);
    expect(two.status).toBe(DecisionStatus.EVALUATING);
    expect(three.status).toBe(DecisionStatus.EVALUATING);
    expect(three.proposalIds).toHaveLength(3);
    expect(three).not.toBe(two);
    expect(Object.isFrozen(three)).toBe(true);
    expect(Object.isFrozen(three.proposalIds)).toBe(true);
  });

  it('keeps one participant per agent and accepts evaluation and objection as first actions', () => {
    const start = create();
    const target = proposal(start);
    const sim = expectOk(start.recordProposal(target));
    const assessment = evaluation(target);
    const evaluated = expectOk(sim.recordEvaluation(assessment));
    const repeat = expectOk(evaluated.recordEvaluation(evaluation(target, 2)));
    const concern = objection(target);
    const objected = expectOk(sim.recordObjection(concern));

    expect(sim.participantIds).toEqual([author]);
    expect(repeat.participantIds).toEqual([author, reviewer]);
    expect(evaluated.evaluationIds).toEqual([assessment.id]);
    expect(evaluated).not.toBe(sim);
    expect(Object.isFrozen(evaluated)).toBe(true);
    expect(Object.isFrozen(evaluated.evaluationIds)).toBe(true);
    expect(objected).not.toBe(sim);
    expect(Object.isFrozen(objected)).toBe(true);
    expect(objected.participantIds).toEqual([author, reviewer]);
    expect(objected.objections).toEqual([
      {
        objectionId: concern.id,
        proposalId: target.id,
        agentId: reviewer,
        severity: concern.severity,
      },
    ]);
    expect(Object.isFrozen(objected.objections)).toBe(true);
    expect(Object.isFrozen(objected.objections[0])).toBe(true);
  });

  it('rejects repeated evaluations and objections without a second record', () => {
    const start = withProposals(1);
    const target = proposal(start, 0);
    const assessment = evaluation(target);
    const concern = objection(target);
    const evaluated = expectOk(start.recordEvaluation(assessment));
    const objected = expectOk(evaluated.recordObjection(concern));

    expect(expectErr(objected.recordEvaluation(assessment))).toBeInstanceOf(
      BusinessRuleError
    );
    expect(expectErr(objected.recordObjection(concern))).toBeInstanceOf(
      BusinessRuleError
    );
    expect(objected.evaluationIds).toEqual([assessment.id]);
    expect(objected.objections.map(({ objectionId }) => objectionId)).toEqual([
      concern.id,
    ]);
  });

  it('can remove a participant before the vote without removing records', () => {
    const sim = withProposals(2);
    const next = expectOk(sim.removeParticipant(author));

    expect(sim.participantIds).toEqual([author]);
    expect(next.participantIds).toEqual([]);
    expect(next.proposalIds).toEqual(sim.proposalIds);
    expect(next).not.toBe(sim);
    expect(Object.isFrozen(next)).toBe(true);
    expect(Object.isFrozen(next.participantIds)).toBe(true);
  });

  it('rejects duplicate and foreign proposals and actions with an absent target', () => {
    const start = create();
    const target = proposal(start);
    const sim = expectOk(start.recordProposal(target));
    const absent = proposal(sim, 2);
    const other = expectOk(
      DecisionSimulation.create({
        topic: 'Other park',
        createdAt,
        cryptoService,
      })
    );

    for (const result of [
      sim.recordProposal(target),
      sim.recordProposal(proposal(other)),
      sim.recordEvaluation(evaluation(absent)),
      sim.recordObjection(objection(absent)),
    ]) {
      expect(expectErr(result)).toBeInstanceOf(BusinessRuleError);
    }
    expect(sim.participantIds).toEqual([author]);
  });
});

describe('decision transitions', () => {
  it.each([0, 1])(
    'rejects voting below the minimum with %i proposals',
    (count) => {
      const sim = withProposals(count);

      expect(expectErr(sim.transitionToVoting())).toBeInstanceOf(
        BusinessRuleError
      );
      expect(sim.status).toBe(DecisionStatus.GATHERING_PROPOSALS);
    }
  );

  it('freezes the participant set and rejects further edits when voting starts', () => {
    const evaluated = withProposals(2);
    const target = proposal(evaluated, 0);
    const concern = objection(target, 1, ObjectionSeverity.CONCERN);
    const objected = expectOk(evaluated.recordObjection(concern));
    const voting = expectOk(objected.transitionToVoting());

    expect(voting.status).toBe(DecisionStatus.VOTING);
    expect(voting).not.toBe(objected);
    expect(Object.isFrozen(voting)).toBe(true);
    expect(evaluated.status).toBe(DecisionStatus.EVALUATING);
    expect(voting.participantIds).toEqual([author, reviewer]);
    expect(Object.isFrozen(voting.participantIds)).toBe(true);
    for (const result of [
      voting.recordProposal(proposal(voting, 2)),
      voting.recordEvaluation(evaluation(target)),
      voting.recordObjection(objection(target, 2)),
      voting.resolveObjection(concern.id, reviewer, 'Note', createdAt),
      voting.removeParticipant(author),
      voting.transitionToVoting(),
    ]) {
      expect(expectErr(result)).toBeInstanceOf(BusinessRuleError);
    }
  });

  it.each([true, false])(
    'applies the blocking flag %s to open objections',
    (requireNoBlockingObjections) => {
      const config = {
        ...DEFAULT_DECISION_CONFIG,
        requireNoBlockingObjections,
      };
      const sim = withProposals(2, create(config));
      const concern = objection(proposal(sim, 0));
      const objected = expectOk(sim.recordObjection(concern));
      const result = objected.transitionToVoting();

      if (requireNoBlockingObjections) {
        expect(expectErr(result)).toBeInstanceOf(BusinessRuleError);
      } else {
        expect(expectOk(result).status).toBe(DecisionStatus.VOTING);
      }
      expect(objected.status).toBe(DecisionStatus.EVALUATING);
    }
  );

  it('keeps the objection phase until the author resolves the last blocker', () => {
    const sim = withProposals(2);
    const target = proposal(sim, 0);
    const first = objection(target, 1);
    const second = objection(target, 2);
    const one = expectOk(sim.recordObjection(first));
    const two = expectOk(one.recordObjection(second));
    const partial = expectOk(
      two.resolveObjection(first.id, reviewer, 'Confirmed.', createdAt)
    );

    expect(phaseOf(partial)).toBe('objection_resolution');
    expect(expectErr(partial.transitionToVoting())).toBeInstanceOf(
      BusinessRuleError
    );
    const resolved = expectOk(
      partial.resolveObjection(second.id, reviewer, 'Confirmed.', createdAt)
    );
    expect(phaseOf(resolved)).toBe('evaluation_period');
    expect(expectOk(resolved.transitionToVoting()).status).toBe(
      DecisionStatus.VOTING
    );
  });

  it('can enter voting with an open objection of concern severity', () => {
    const sim = withProposals(2);
    const concern = objection(proposal(sim, 0), 1, ObjectionSeverity.CONCERN);
    const objected = expectOk(sim.recordObjection(concern));

    expect(expectOk(objected.transitionToVoting()).status).toBe(
      DecisionStatus.VOTING
    );
  });

  it('can abandon each open status but cannot abandon twice', () => {
    const gathering = create();
    const evaluating = withProposals(2);
    const voting = expectOk(evaluating.transitionToVoting());

    for (const sim of [gathering, evaluating, voting]) {
      const abandoned = expectOk(sim.abandon());
      expect(abandoned.status).toBe(DecisionStatus.ABANDONED);
      expect(abandoned).not.toBe(sim);
      expect(Object.isFrozen(abandoned)).toBe(true);
      expect(expectErr(abandoned.abandon())).toBeInstanceOf(BusinessRuleError);
      expect(expectErr(abandoned.removeParticipant(author))).toBeInstanceOf(
        BusinessRuleError
      );
    }
  });

  it('rejects abandon from decided and keeps the decision unchanged', () => {
    const voting = expectOk(withProposals(2).transitionToVoting());
    const winner = proposal(voting, 0).id;
    const recorded = recordApproval(voting, winner);
    const decided = expectOk(
      recorded.decide({ winningProposalId: winner, decidedBy: author })
    );

    expect(expectErr(decided.abandon())).toBeInstanceOf(BusinessRuleError);
    expect(decided).toMatchObject({
      status: DecisionStatus.DECIDED,
      winningProposalId: winner,
      decidedBy: author,
    });
  });
});

describe('recordBallot', () => {
  it('rejects a second ballot from the same agent and keeps the first ballot', () => {
    const voting = expectOk(withProposals(2).transitionToVoting());
    const first = {
      agentId: author,
      proposalIds: [proposal(voting, 0).id],
      timestamp: createdAt,
    };
    const recorded = expectOk(voting.recordBallot(first));
    const second = { ...first, proposalIds: [proposal(voting, 1).id] };

    const error = expectErr(recorded.recordBallot(second));

    expect(error).toBeInstanceOf(BusinessRuleError);
    expect(error.message).toBe('Agent has already voted');
    expect(recorded.ballots).toEqual([first]);
    expect(voting.ballots).toEqual([]);
  });

  it('rejects ballots outside voting and leaves the state unchanged', () => {
    const evaluating = withProposals(2);
    const voting = expectOk(evaluating.transitionToVoting());
    const input = {
      agentId: author,
      proposalIds: [proposal(voting, 0).id],
      timestamp: createdAt,
    };
    const recorded = expectOk(voting.recordBallot(input));
    const decided = expectOk(
      recorded.decide({ winningProposalId: null, decidedBy: author })
    );
    const abandoned = expectOk(voting.abandon());

    for (const sim of [create(), evaluating, decided, abandoned]) {
      const state = { ...sim };
      const error = expectErr(sim.recordBallot(input));
      expect(error).toBeInstanceOf(BusinessRuleError);
      expect(error.message).toBe('Ballots are allowed only in voting');
      expect({ ...sim }).toEqual(state);
    }
  });

  it('keeps each participant ballot after a decision or abandon', () => {
    const first = withProposals(1);
    const other = proposal(first, 1, reviewer);
    const evaluating = expectOk(first.recordProposal(other));
    const voting = expectOk(evaluating.transitionToVoting());
    const approvals = [proposal(voting, 0).id, other.id];
    const one = expectOk(
      voting.recordBallot({
        agentId: author,
        proposalIds: approvals,
        timestamp: createdAt,
      })
    );
    const two = expectOk(
      one.recordBallot({
        agentId: reviewer,
        proposalIds: [other.id],
        timestamp: createdAt,
      })
    );
    const decided = expectOk(
      two.decide({ winningProposalId: other.id, decidedBy: reviewer })
    );
    const abandoned = expectOk(two.abandon());

    expect(two.ballots).toHaveLength(two.participantIds.length);
    expect(two.ballots.map(({ agentId }) => agentId)).toEqual([
      author,
      reviewer,
    ]);
    expect(Object.isFrozen(two.ballots)).toBe(true);
    expect(decided.ballots).toEqual(two.ballots);
    expect(abandoned.ballots).toEqual(two.ballots);
  });
});

describe('decide', () => {
  function startVote(
    participantCount: number,
    minimumParticipation: number,
    allowAbstention = true
  ) {
    const config = {
      ...DEFAULT_DECISION_CONFIG,
      votingRules: {
        ...DEFAULT_DECISION_CONFIG.votingRules,
        minimumParticipation,
        allowAbstention,
      },
    };
    let sim = withProposals(2, create(config));
    for (let index = 1; index < participantCount; index++) {
      sim = expectOk(
        sim.recordProposal(proposal(sim, index + 1, agent(index)))
      );
    }
    return expectOk(sim.transitionToVoting());
  }

  it.each([true, false])('closes voting with a winner: %s', (hasWinner) => {
    const voting = expectOk(withProposals(2).transitionToVoting());
    const approvedProposalId = proposal(voting, 0).id;
    const recorded = recordApproval(voting, approvedProposalId);
    const winningProposalId = hasWinner ? approvedProposalId : null;

    const decided = expectOk(
      recorded.decide({ winningProposalId, decidedBy: author })
    );

    expect(decided).toMatchObject({
      status: DecisionStatus.DECIDED,
      winningProposalId,
      decidedBy: author,
    });
    expect(Object.isFrozen(decided)).toBe(true);
    expect(recorded).toMatchObject({
      status: DecisionStatus.VOTING,
      ballots: [{ agentId: author, proposalIds: [approvedProposalId] }],
      winningProposalId: null,
      decidedBy: null,
    });
  });

  it('rejects a close with no ballots even if minimum participation is zero', () => {
    const voting = startVote(1, 0);

    const result = voting.decide({
      winningProposalId: null,
      decidedBy: author,
    });

    expect(result.isErr()).toBe(true);
    expect(expectErr(result)).toBeInstanceOf(BusinessRuleError);
    expect(voting.status).toBe(DecisionStatus.VOTING);
  });

  it('rejects a close with one ballot from three participants at a minimum of 0.5', () => {
    const voting = startVote(3, 0.5);
    const winner = proposal(voting, 0).id;
    const recorded = recordApproval(voting, winner);

    const result = recorded.decide({
      winningProposalId: winner,
      decidedBy: author,
    });

    expect(result.isErr()).toBe(true);
    expect(expectErr(result)).toBeInstanceOf(BusinessRuleError);
    expect(recorded.status).toBe(DecisionStatus.VOTING);
  });

  it('closes with two ballots from four participants at a minimum of 0.5', () => {
    const voting = startVote(4, 0.5);
    const winner = proposal(voting, 0).id;
    const recorded = recordApproval(
      recordApproval(voting, winner),
      winner,
      reviewer
    );

    const result = recorded.decide({
      winningProposalId: winner,
      decidedBy: author,
    });

    expect(expectOk(result).status).toBe(DecisionStatus.DECIDED);
  });

  it('requires every ballot when abstention is not allowed', () => {
    const voting = startVote(2, 0.5, false);
    const winner = proposal(voting, 0).id;
    const oneBallot = recordApproval(voting, winner);
    const bothBallots = recordApproval(oneBallot, winner, reviewer);
    const input = { winningProposalId: winner, decidedBy: author };

    expect(oneBallot.decide(input).isErr()).toBe(true);
    expect(expectOk(bothBallots.decide(input)).status).toBe(
      DecisionStatus.DECIDED
    );
  });

  it('rejects a decision outside voting', () => {
    const evaluating = withProposals(2);
    const abandoned = expectOk(evaluating.abandon());
    const voting = expectOk(evaluating.transitionToVoting());
    const recorded = recordApproval(voting, proposal(voting, 0).id);
    const input = { winningProposalId: null, decidedBy: author };
    const decided = expectOk(recorded.decide(input));

    for (const sim of [create(), evaluating, abandoned, decided]) {
      const error = expectErr(sim.decide(input));
      expect(error).toBeInstanceOf(BusinessRuleError);
      expect(error.message).toBe('Only a decision in voting can close');
    }
  });

  it('rejects a decision from a non-participant', () => {
    const voting = expectOk(withProposals(2).transitionToVoting());

    const result = voting.decide({
      winningProposalId: null,
      decidedBy: reviewer,
    });

    const error = expectErr(result);
    expect(error).toBeInstanceOf(BusinessRuleError);
    expect(error.message).toBe('Only a participant can decide');
  });

  it('rejects a winner that is not a proposal of the decision', () => {
    const voting = expectOk(withProposals(2).transitionToVoting());
    const recorded = recordApproval(voting, proposal(voting, 0).id);
    const winningProposalId = proposal(voting, 3).id;

    const result = recorded.decide({ winningProposalId, decidedBy: author });

    expect(expectErr(result)).toBeInstanceOf(ValidationError);
  });
});

describe('objection resolution', () => {
  it.each([1, 2])(
    'lets only the author resolve once with %i proposals',
    (count) => {
      const sim = withProposals(count);
      const concern = objection(proposal(sim, 0));
      const objected = expectOk(sim.recordObjection(concern));
      const note = 'Costs confirmed.\n\tApproved.';

      expect(
        expectErr(
          objected.resolveObjection(concern.id, author, note, createdAt)
        )
      ).toBeInstanceOf(BusinessRuleError);
      const resolved = expectOk(
        objected.resolveObjection(concern.id, reviewer, note, createdAt)
      );
      expect(objected.resolutions).toEqual([]);
      expect(resolved.resolutions).toEqual([
        {
          objectionId: concern.id,
          agentId: reviewer,
          note,
          timestamp: createdAt,
        },
      ]);
      expect(resolved).not.toBe(objected);
      expect(Object.isFrozen(resolved)).toBe(true);
      expect(Object.isFrozen(resolved.resolutions)).toBe(true);
      expect(Object.isFrozen(resolved.resolutions[0])).toBe(true);
      expect(
        expectErr(
          resolved.resolveObjection(concern.id, reviewer, note, createdAt)
        )
      ).toBeInstanceOf(BusinessRuleError);
      if (count === 2) {
        expect(expectOk(resolved.transitionToVoting()).status).toBe(
          DecisionStatus.VOTING
        );
      }
    }
  );

  const maxNote = 'x'.repeat(1000);
  const maxEmojiNote = '😀'.repeat(1000);
  const noteWithInnerWhitespace = 'a\nb\tc';

  it.each([
    { label: '1000 ASCII characters', note: maxNote, stored: maxNote },
    { label: '1000 emoji', note: maxEmojiNote, stored: maxEmojiNote },
    { label: 'outer spaces', note: `  ${maxNote}  `, stored: maxNote },
    {
      label: 'a newline and tab inside the note',
      note: noteWithInnerWhitespace,
      stored: noteWithInnerWhitespace,
    },
  ])('stores the expected note with $label', ({ note, stored }) => {
    const sim = withProposals(1);
    const concern = objection(proposal(sim, 0));
    const objected = expectOk(sim.recordObjection(concern));

    const resolved = expectOk(
      objected.resolveObjection(concern.id, reviewer, note, createdAt)
    );

    expect(resolved.resolutions[0]?.note).toBe(stored);
  });

  it.each([
    { label: 'zero characters', note: '' },
    { label: 'only spaces', note: '   ' },
    { label: 'only a line feed and tab', note: '\n\t' },
    { label: '1001 characters', note: 'x'.repeat(1001) },
    { label: 'a trailing carriage return', note: 'a\r' },
    { label: 'DEL U+007F', note: 'a\u007fb' },
    { label: 'C1 U+009F', note: 'a\u009fb' },
  ])('rejects a note with $label', ({ note }) => {
    const sim = withProposals(1);
    const concern = objection(proposal(sim, 0));
    const objected = expectOk(sim.recordObjection(concern));

    const result = objected.resolveObjection(
      concern.id,
      reviewer,
      note,
      createdAt
    );

    expect(expectErr(result)).toBeInstanceOf(ValidationError);
    expect(objected.resolutions).toEqual([]);
  });

  it('rejects an unrecorded objection ID', () => {
    const sim = withProposals(1);
    const concern = objection(proposal(sim, 0));

    const result = sim.resolveObjection(
      concern.id,
      reviewer,
      'Note',
      createdAt
    );

    expect(expectErr(result)).toBeInstanceOf(BusinessRuleError);
  });
});

describe('decision record limits', () => {
  it('rejects proposals above the configured maximum', () => {
    const sim = withProposals(
      2,
      create({ ...DEFAULT_DECISION_CONFIG, maxProposals: 2 })
    );
    const result = sim.recordProposal(proposal(sim, 3, reviewer));

    expect(expectErr(result)).toBeInstanceOf(ValidationError);
    expect(sim.proposalIds).toHaveLength(2);
    expect(sim.participantIds).toEqual([author]);
  });

  it('rejects evaluation 5001', () => {
    let sim = withProposals(1);
    const target = proposal(sim, 0);
    for (let index = 0; index < 5000; index++) {
      sim = expectOk(sim.recordEvaluation(evaluation(target, index)));
    }

    const result = sim.recordEvaluation(evaluation(target, 5000, agent(2)));

    expect(expectErr(result)).toBeInstanceOf(ValidationError);
    expect(sim.evaluationIds).toHaveLength(5000);
    expect(sim.participantIds).toEqual([author, reviewer]);
  });

  it('rejects objection 5001', () => {
    const start = withProposals(1);
    const target = proposal(start, 0);
    const sim = expectOk(
      DecisionSimulation.reconstitute({
        ...start,
        participantIds: [author, reviewer],
        objections: Array.from({ length: 4999 }, (_, index) => ({
          objectionId: objection(target, index, ObjectionSeverity.CONCERN).id,
          proposalId: target.id,
          agentId: reviewer,
          severity: ObjectionSeverity.CONCERN,
        })),
      })
    );

    const atCapacity = expectOk(
      sim.recordObjection(objection(target, 4999, ObjectionSeverity.CONCERN))
    );
    const result = atCapacity.recordObjection(
      objection(target, 5000, ObjectionSeverity.CONCERN)
    );

    expect(expectErr(result)).toMatchObject({
      field: 'objections',
      message: 'Decision can have at most 5000 objections',
    });
    expect(atCapacity.objections).toHaveLength(5000);
  });

  it('rejects a new participant at capacity but still accepts an existing participant', () => {
    let sim = withProposals(1);
    const target = proposal(sim, 0);
    for (let index = 1; index < 500; index++) {
      sim = expectOk(
        sim.recordEvaluation(evaluation(target, index, agent(index)))
      );
    }

    const over = sim.recordEvaluation(evaluation(target, 500, agent(500)));
    const existing = sim.recordEvaluation(evaluation(target, 500, author));

    expect(expectErr(over)).toBeInstanceOf(ValidationError);
    expect(sim.participantIds).toHaveLength(500);
    expect(sim.evaluationIds).toHaveLength(499);
    expect(expectOk(existing).evaluationIds).toHaveLength(500);
  });
});

describe('decision references', () => {
  it('finds only proposals and objections in this decision', () => {
    const sim = withProposals(1);
    const target = proposal(sim, 0);
    const concern = objection(target);
    const objected = expectOk(sim.recordObjection(concern));

    expect(expectOk(sim.resolveProposalRef(target.id.slice(0, 7)))).toBe(
      target.id
    );
    expect(expectOk(objected.resolveObjectionRef(concern.id.slice(0, 7)))).toBe(
      concern.id
    );
    expect(expectErr(create().resolveProposalRef(target.id))).toBeInstanceOf(
      NotFoundError
    );
    expect(expectErr(sim.resolveObjectionRef(concern.id))).toBeInstanceOf(
      NotFoundError
    );
    expect(expectErr(sim.resolveProposalRef('abc'))).toBeInstanceOf(
      ValidationError
    );
  });

  it('rejects an ambiguous proposal reference', () => {
    let sim = create();
    for (const suffix of ['a', 'b']) {
      const target = expectOk(
        Proposal.create(
          {
            ...proposal(sim),
            title: `Proposal ${suffix}`,
          },
          { hash: () => `abc1234${suffix.repeat(57)}` }
        )
      );
      sim = expectOk(sim.recordProposal(target));
    }

    expect(expectErr(sim.resolveProposalRef('abc1234'))).toBeInstanceOf(
      ConflictError
    );
  });
});
