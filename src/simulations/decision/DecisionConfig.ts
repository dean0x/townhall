import {
  type ISimulationTypeConfig,
  SimulationTypeFactory,
  type SimulationTypeInfo,
} from '../../core/simulation';
import { TimestampGenerator } from '../../core/value-objects/Timestamp';
import { DecisionSimulation } from './DecisionSimulation';
import {
  type DecisionSimulationConfig,
  validateDecisionConfig,
} from './DecisionSimulationConfig';
import { EVALUATION_ACTION_TYPE } from './entities/Evaluation';
import { OBJECTION_ACTION_TYPE } from './entities/Objection';
import { PROPOSAL_ACTION_TYPE } from './entities/Proposal';
import type { DecisionStatus } from './value-objects/DecisionStatus';

export const DecisionTypeInfo: SimulationTypeInfo = Object.freeze({
  type: SimulationTypeFactory.DECISION,
  name: 'Decision',
  description: 'Proposal review with objections and approval votes',
  actionTypes: Object.freeze([
    PROPOSAL_ACTION_TYPE,
    EVALUATION_ACTION_TYPE,
    OBJECTION_ACTION_TYPE,
  ]),
});

export const DecisionSimulationTypeConfig: ISimulationTypeConfig<
  DecisionSimulation,
  DecisionSimulationConfig,
  DecisionStatus
> = {
  ...DecisionTypeInfo,

  create(params) {
    return TimestampGenerator.fromString(params.createdAt).andThen(
      (createdAt) => DecisionSimulation.create({ ...params, createdAt })
    );
  },

  validateConfig: validateDecisionConfig,
};
