// Copied from ucg-platform@e62f98a5 src/lib/session-assignments/index.ts — keep in sync by hand
// Public API of the session-assignments engine.
export * from './types';
export * from './defaults';
export * from './scoreflippers';
export { buildModel, detectVolunteer, gymForLevel, groupOfLevel, sessionTimeOfDay } from './lines';
export { createWork, emptyPlan, groupPatterns, groupedGymIndexes, isLegalAt, problemsAt, ruleBreaks, toPlan, type Work } from './rules';
export { assignAll, improve, localSearch, planValue, swapPass, mulberry32, type AssignOptions, type LocalSearchOptions, type LocalSearchResult } from './assign';
export { synchroPlan, synchroFromAssigned } from './synchro';
export { allStatuses, lineStatus, statusCounts } from './status';
export { priorKey, priorSessions, scenario, scenarioFromPrior, type SaPriorAssignments, type SaScenario } from './compare';
