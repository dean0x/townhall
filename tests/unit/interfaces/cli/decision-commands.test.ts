import 'reflect-metadata';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CommandBus } from '../../../../src/application/handlers/CommandBus';
import { AgentIdGenerator } from '../../../../src/core/value-objects/AgentId';
import {
  configureContainer,
  Tokens,
} from '../../../../src/interfaces/cli/container-config';
import { TownhallCLI } from '../../../../src/interfaces/cli/TownhallCLI';
import { BusinessRuleError } from '../../../../src/shared/errors';
import { err, ok } from '../../../../src/shared/result';
import type {
  Proposal,
  ProposalId,
} from '../../../../src/simulations/decision';
import {
  createDecisionHandlerFakes,
  createDecisionRecordRepositoryFake,
  createDecisionWriteHandlerFakes,
} from '../../../helpers/decision-handler-fakes';
import { expectOk } from '../../../helpers/result-assertions';

const agentId = 'abf26ec4-e1aa-4ce0-97b4-819fa76874cd';
const proposalRef = 'abcdef0';
const otherRef = 'f'.repeat(64);
const objectionRef = 'abcdef1';
const title = 'Plant trees';
const text = 'Use native trees.';
const note = 'Add a maintenance plan.';
const propose = [
  'propose',
  '--title',
  title,
  '--content',
  text,
  '--category',
  'Habitat',
];
const evaluate = [
  'evaluate',
  '--proposal',
  proposalRef,
  '--sentiment',
  'supportive',
  '--content',
  text,
];
const object = [
  'object',
  '--proposal',
  proposalRef,
  '--severity',
  'blocking',
  '--content',
  text,
];
const resolve = ['resolve', '--objection', objectionRef, '--note', note];
const approve = ['approve', '--proposal', proposalRef, '--proposal', otherRef];
const decide = ['decide'];

const routes = [
  {
    name: 'propose',
    args: propose,
    route: 'SubmitProposalCommand',
    fields: { title, textContent: text, category: 'Habitat' },
  },
  {
    name: 'evaluate',
    args: evaluate,
    route: 'SubmitEvaluationCommand',
    fields: { proposalRef, sentiment: 'supportive', textContent: text },
  },
  {
    name: 'object',
    args: object,
    route: 'RaiseObjectionCommand',
    fields: { proposalRef, severity: 'blocking', textContent: text },
  },
  {
    name: 'resolve',
    args: resolve,
    route: 'ResolveObjectionCommand',
    fields: { objectionRef, note },
  },
  {
    name: 'approve',
    args: approve,
    route: 'CastApprovalVoteCommand',
    fields: { proposalRefs: [proposalRef, otherRef] },
  },
  {
    name: 'decide',
    args: decide,
    route: 'FinalizeDecisionCommand',
    fields: {},
  },
];

function captureOutput() {
  return {
    log: vi.spyOn(console, 'log').mockImplementation(() => {}),
    error: vi.spyOn(console, 'error').mockImplementation(() => {}),
    warn: vi.spyOn(console, 'warn').mockImplementation(() => {}),
    stdout: vi.spyOn(process.stdout, 'write').mockReturnValue(true),
    stderr: vi.spyOn(process.stderr, 'write').mockReturnValue(true),
  };
}

function setup() {
  const bus = new CommandBus();
  const dispatch = vi
    .spyOn(bus, 'execute')
    .mockResolvedValue(err(new BusinessRuleError('Test result')));
  const { logger } = createDecisionHandlerFakes();
  const cli = configureContainer()
    .registerInstance(Tokens.CommandBus.symbol, bus)
    .registerInstance(Tokens.Logger.symbol, logger)
    .resolve(TownhallCLI);
  const output = captureOutput();
  const run = (args: string[], withExit = false) => {
    const argv = ['node', 'townhall', ...args];
    return withExit ? cli.run(argv) : cli.runWithoutExit(argv);
  };
  return { dispatch, output, run };
}

function captureExit() {
  return vi.spyOn(process, 'exit').mockImplementation(() => {
    throw new Error('CLI exit');
  });
}

const originalExitCode = process.exitCode;
afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = originalExitCode;
});

describe('decision write commands', () => {
  it.each(routes)(
    '$name requires --agent before dispatch',
    async ({ args }) => {
      const { run, dispatch, output } = setup();
      const exit = captureExit();
      await run(args);

      expect(output.stderr).toHaveBeenCalledWith(
        expect.stringContaining("required option '--agent <id>'")
      );
      expect(exit).toHaveBeenCalledWith(1);
      expect(dispatch).not.toHaveBeenCalled();
    }
  );

  it.each(routes)(
    '$name rejects a bad agent ID before dispatch',
    async ({ args }) => {
      const { run, dispatch, output } = setup();
      await run([...args, '--agent', 'not-a-uuid']);

      expect(output.error).toHaveBeenCalledWith(
        expect.stringContaining('Invalid UUID format for AgentId')
      );
      expect(dispatch).not.toHaveBeenCalled();
    }
  );

  it.each(routes)(
    '$name dispatches $route with the supplied fields',
    async ({ args, fields, route }) => {
      const { run, dispatch } = setup();
      await run([...args, '--agent', agentId]);

      expect(dispatch).toHaveBeenCalledExactlyOnceWith(
        { agentId, ...fields },
        route
      );
    }
  );

  it.each([
    { name: 'sentiment', args: [...evaluate, '--sentiment', 'positive'] },
    { name: 'severity', args: [...object, '--severity', 'minor'] },
    { name: 'proposal', args: ['approve'] },
  ])(
    'rejects invalid or missing $name before dispatch',
    async ({ name, args }) => {
      const { run, dispatch, output } = setup();
      await run([...args, '--agent', agentId]);

      expect(output.error).toHaveBeenCalledWith(
        expect.stringContaining(`Invalid input: 0.${name}:`)
      );
      expect(dispatch).not.toHaveBeenCalled();
    }
  );

  it('lists the six commands and distinguishes decide from decision', async () => {
    const { run, output } = setup();
    const exit = captureExit();
    await run(['--help']);

    const help = output.stdout.mock.calls.flat().join('');
    for (const { name } of routes) {
      expect(help).toContain(`\n  ${name} [options]`);
    }
    expect(help).toMatch(/decision .*Start a decision simulation/);
    expect(help).toMatch(/decide .*Close the vote and record the result/);
    expect(exit).toHaveBeenCalledWith(0);
  });

  it('prints the byte budget refusal on one line and sets exit code 1', async () => {
    const { run, dispatch, output } = setup();
    const message =
      'The decision is too large for more content. If ready, cast ballots and decide.';
    dispatch.mockResolvedValueOnce(err(new BusinessRuleError(message)));
    await run([...propose, '--agent', agentId], true);

    expect(output.error).toHaveBeenCalledExactlyOnceWith(
      `❌ Business rule violation: ${message}`
    );
    expect(process.exitCode).toBe(1);
  });

  it('prints No decision when no proposal wins', async () => {
    const { run, dispatch, output } = setup();
    dispatch.mockResolvedValueOnce(ok({ winningProposalId: null }));
    await run([...decide, '--agent', agentId]);

    expect(output.log).toHaveBeenCalledExactlyOnceWith('No decision');
  });

  it('prints a cleanup warning and exits zero after a saved decision', async () => {
    const { run, dispatch, output } = setup();
    const warning =
      'Decision saved, but the active reference could not be cleared';
    dispatch.mockResolvedValueOnce(ok({ winningProposalId: null, warning }));
    process.exitCode = 0;
    await run([...decide, '--agent', agentId], true);

    expect(output.warn).toHaveBeenCalledExactlyOnceWith(`Warning: ${warning}`);
    expect(output.log).toHaveBeenCalledExactlyOnceWith('No decision');
    expect(process.exitCode).toBe(0);
  });

  it.each([
    {
      args: propose,
      value: {
        title: 'Stored\u001b[31m title',
        proposalId: otherRef,
        status: 'evaluating',
      },
      line: '  Proposal: Stored\\u001b[31m title',
    },
    {
      args: approve,
      value: { proposalTitles: ['Stored\u001b[31m title'] },
      line: '  Proposals: Stored\\u001b[31m title',
    },
    {
      args: decide,
      value: {
        winningProposalId: otherRef,
        winnerTitle: 'Stored\u001b[31m title',
        approvalCount: 2,
        participantCount: 3,
      },
      line: 'Stored\\u001b[31m title (fffffff) — 2/3 approvals',
    },
  ])(
    '$args.0 escapes the stored title in its output',
    async ({ args, value, line }) => {
      const { run, dispatch, output } = setup();
      dispatch.mockResolvedValueOnce(ok(value));
      await run([...args, '--agent', agentId]);

      expect(output.log).toHaveBeenCalledWith(line);
      expect(output.log.mock.calls.flat().join('\n')).not.toContain('\u001b');
    }
  );

  it.each([false, true])(
    'reads stored titles before approval (missing record: %s)',
    async (missing) => {
      const fakes = createDecisionWriteHandlerFakes(1);
      const { agent, agentRepo, decisionRepo, logger } = fakes;
      const records = new Map<ProposalId, Proposal>();
      const proposalRepo = createDecisionRecordRepositoryFake<
        ProposalId,
        Proposal
      >();
      proposalRepo.save.mockImplementation(async (proposal) => {
        records.set(proposal.id, proposal);
        return ok(proposal.id);
      });
      proposalRepo.findByIds.mockImplementation(async () => ok(records));
      decisionRepo.save.mockImplementation(async (decision) => {
        decisionRepo.getActive.mockResolvedValue(ok(decision));
        return ok(decision.id);
      });
      const cli = configureContainer()
        .registerInstance(Tokens.AgentRepository.symbol, agentRepo)
        .registerInstance(Tokens.DecisionRepository.symbol, decisionRepo)
        .registerInstance(
          Tokens.DecisionProposalRepository.symbol,
          proposalRepo
        )
        .registerInstance(Tokens.Logger.symbol, logger)
        .resolve(TownhallCLI);
      const { log, error } = captureOutput();
      const run = (args: string[], id = agent.id) =>
        cli.runWithoutExit(['node', 'townhall', ...args, '--agent', id]);

      await run(['propose', '--title', `  ${title}  `, '--content', text]);
      expect(log).toHaveBeenCalledWith(`  Proposal: ${title}`);
      const [id] = expectOk(await decisionRepo.getActive()).proposalIds;
      expect(id).toBeDefined();
      const ref = id?.slice(0, 7) ?? '';
      await run(
        ['propose', '--title', 'Add a bench', '--content', text],
        AgentIdGenerator.generate(fakes.cryptoService)
      );
      if (missing) {
        records.clear();
        decisionRepo.save.mockClear();
      }
      await run(['approve', '--proposal', ref]);
      if (missing) {
        expect(error).toHaveBeenCalledWith(
          expect.stringContaining('Could not read all listed decision records')
        );
        expect(decisionRepo.save).not.toHaveBeenCalled();
        return;
      }
      expect(log).toHaveBeenCalledWith(`  Proposals: ${title}`);
      await run(['decide']);
      expect(log).toHaveBeenCalledWith(`${title} (${ref}) — 1/2 approvals`);
    }
  );
});
